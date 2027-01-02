import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { freePort } from '../app.ts';
import { request, submit } from '../http.ts';
import { LOCALES, travel } from '../journey.ts';
import { CORNERS, demanding, readCorners, turned, upload } from '../pictures.ts';
import { docker, waitFor } from './docker.ts';

const root = path.resolve(import.meta.dirname, '../..');
const id = `vitein-test-${randomBytes(4).toString('hex')}`;
const db = `${id}-db`;
const NODE = '/nodejs/bin/node';

interface Instance {
  container: string;
  port: number;
  origin: string;
}
/** Both containers have their own settings, but the same image. */
const RETENTION_DAYS = { a: 30, b: 45 };
const instances: Instance[] = [];
let context: string;
let browser: Browser;

const inspect = (name: string, format: string) => docker(['inspect', '--format', format, name]);
const health = async (port: number) => {
  const { status, body } = await request(port, { path: '/healthz' });
  return { status, body };
};

async function start(
  name: string,
  retentionDays: number,
  options: string[] = []
): Promise<Instance> {
  const port = await freePort();
  const container = `${id}-${name}`;
  const origin = `http://${name}.localhost:${port}`;
  await docker([
    ...['run', '--detach', '--name', container, '--network', id],
    // The same limits as in compose.yaml.
    ...['--volume', '/data'],
    ...['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true'],
    ...['--publish', `127.0.0.1:${port}:3000`],
    ...['--volume', `${path.join(import.meta.dirname, 'trace-connections.mts')}:/trace.mts:ro`],
    ...['--env', 'NODE_OPTIONS=--import=/trace.mts'],
    ...['--env', `ORIGIN=${origin}`, '--env', `RETENTION_DAYS=${retentionDays}`],
    ...['--env', `DATABASE_URL=postgres://postgres:test@db:5432/${name}`],
    ...options,
    id
  ]);
  return { container, port, origin };
}

beforeAll(async () => {
  // The image is built from a copy of the app with a few more pages.
  // Dockerfile, .dockerignore and everything else are the real ones.
  context = mkdtempSync(path.join(tmpdir(), 'vitein-image-'));
  for (const name of [
    '.dockerignore',
    '.npmrc',
    'Dockerfile',
    'drizzle',
    'messages',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'project.inlang',
    'src',
    'tsconfig.json',
    'vite.config.ts'
  ]) {
    cpSync(path.join(root, name), path.join(context, name), { recursive: true });
  }
  // Without the plus sign, the tools do not mistake these files for pages of the app.
  for (const [from, to] of [
    ['page.server.ts', '+page.server.ts'],
    ['page.svelte', '+page.svelte'],
    ['slow.ts', 'slow/+server.ts'],
    ['broken.ts', 'broken/+server.ts'],
    ['invitation.server.ts', '../e/[public_id]/probe/+page.server.ts'],
    ['invitation.svelte', '../e/[public_id]/probe/+page.svelte']
  ] as const) {
    cpSync(
      path.join(import.meta.dirname, 'probe', from),
      path.join(context, 'src/routes/probe', to)
    );
  }

  // One of them receives as much as the page for pictures.
  cpSync(
    path.join(import.meta.dirname, 'probe/body-limits.ts'),
    path.join(context, 'src/lib/server/body-limits.ts')
  );

  await docker(['network', 'create', id]);
  await Promise.all([
    docker(['build', '--tag', id, context]),
    (async () => {
      await docker([
        ...['run', '--detach', '--name', db, '--network', id, '--network-alias', 'db'],
        ...['--env', 'POSTGRES_PASSWORD=test', 'postgres:19-alpine']
      ]);
      const psql = ['exec', db, 'psql', '--host=127.0.0.1', '--username=postgres', '--command'];
      await waitFor('Postgres starts', async () => Boolean(await docker([...psql, 'select 1'])));
      for (const name of ['a', 'b', 'c']) await docker([...psql, `create database ${name}`]);
    })(),
    (async () => {
      browser = await chromium.launch();
    })()
  ]);
  instances.push(
    ...(await Promise.all([start('a', RETENTION_DAYS.a), start('b', RETENTION_DAYS.b)]))
  );
  await Promise.all(
    instances.map(({ container, port }) =>
      waitFor(`${container} starts`, async () => (await health(port)).status === 200)
    )
  );
}, 600_000);

afterAll(async () => {
  await browser?.close();
  rmSync(context, { recursive: true, force: true });
  await docker(['rm', '--force', '--volumes', db, `${id}-a`, `${id}-b`, `${id}-c`]).catch(() => {});
  await docker(['network', 'rm', id]).catch(() => {});
  await docker(['image', 'rm', '--force', id]).catch(() => {});
}, 60_000);

const instance = (index: number) => {
  const found = instances[index];
  if (!found) throw new Error('The instance is not running');
  return found;
};

describe('one image on two domains', () => {
  test('both containers run the same image', async () => {
    const [a, b] = await Promise.all(
      [0, 1].map((index) => inspect(instance(index).container, '{{.Image}}'))
    );
    expect(a).toMatch(/^sha256:/);
    expect(a).toBe(b);
  });

  test.each([
    ['a', 0, true],
    ['a', 0, false],
    ['b', 1, true],
    ['b', 1, false]
  ])(
    'form and link work on %s (%i) with JavaScript: %s, and nothing else is loaded',
    async (_, index, javaScriptEnabled) => {
      const { origin } = instance(index);
      const page = await browser.newPage({ javaScriptEnabled });
      const contacted = new Set<string>();
      page.on('request', (outgoing) => contacted.add(new URL(outgoing.url()).origin));
      try {
        for (const address of ['/', '/probe']) {
          await page.goto(origin + address, { waitUntil: 'networkidle' });
        }
        expect(await page.getByTestId('link').textContent()).toBe(`${origin}/e/example`);
        await page.getByLabel('name').fill('Ada');
        await page.getByRole('button', { name: 'send' }).click();
        await page.getByText('3', { exact: true }).waitFor();
        expect([...contacted]).toEqual([origin]);
      } finally {
        await page.close();
      }
    }
  );

  test.each(LOCALES)(
    'the way from the invitation to the deletion works on both without JavaScript, in %s',
    async (locale) => {
      const titles = { a: `Gartenfest ${locale}`, b: `Waldfest ${locale}` };
      const [a, b] = await Promise.all(
        (['a', 'b'] as const).map((name, index) =>
          travel(browser, {
            ...{ origin: instance(index).origin, locale },
            ...{ retentionDays: RETENTION_DAYS[name], title: titles[name] }
          })
        )
      );
      expect(a).toHaveLength(5);
      expect(b).toHaveLength(5);
      // Neither the database nor the log keeps anything of it.
      for (const [index, name] of (['a', 'b'] as const).entries()) {
        const content = await docker([
          ...['exec', db, 'pg_dump', '--host=127.0.0.1', '--username=postgres', '--data-only'],
          name
        ]);
        const log = await docker(['logs', instance(index).container]);
        expect(content).toContain('delete-expired-events');
        expect(content + log).not.toMatch(/fest (de|en)|Lena Muster|(Mia|Noah) Beispiel/);
      }
    }
  );

  test('a form with a foreign origin is rejected, also one from the other instance', async () => {
    const [a, b] = [instance(0), instance(1)];
    const send = async (origin: string) =>
      (await submit(a.port, '/probe', { name: 'Ada' }, { origin, accept: 'text/html' })).status;
    expect(await send(a.origin)).toBe(200);
    expect(await send(b.origin)).toBe(403);
    expect(await send('https://evil.example')).toBe(403);
  });

  test.each<Record<string, string>>([
    { host: 'evil.example' },
    { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', 'x-forwarded-port': '1' },
    { forwarded: 'host=evil.example;proto=https' }
  ])('forged headers change no link: %j', async (headers) => {
    const { port, origin } = instance(0);
    const { status, body } = await request(port, { path: '/probe', headers });
    expect(status).toBe(200);
    expect(body).toContain(`>${origin}/e/example<`);
    expect(body).not.toContain('evil.example');
  });

  test('a page for files may receive more than the 512 KB of the adapter, but not than 12 MB', async () => {
    const { port, origin } = instance(0);
    const send = (size: number) =>
      submit(port, '/probe', { name: 'x'.repeat(size) }, { origin, accept: 'text/html' });
    const accepted = await send(11 * 1024 * 1024);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toContain(String(11 * 1024 * 1024));
    expect((await send(12 * 1024 * 1024)).status).toBe(413);
  });
});

/** Creates an event with the form of the app. */
const createDraft = async ({ port, origin }: Instance, title = 'Party') => {
  const token = randomBytes(32).toString('base64url');
  const event = await submit(
    port,
    '/new',
    {
      ...{ token, title, host_name: 'Ada', time_zone: 'Europe/Zurich', locale: 'en-GB' },
      ...{ start_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) },
      ...{ start_time: '18:00', max_companions: '2' }
    },
    { origin, accept: 'text/html' }
  );
  const address = (event.headers.location ?? '').replace('/host/preview', '');
  return { address, cookie: `host_token=${token}` };
};

describe('a picture', () => {
  test('is processed, shown, kept over a restart and deleted, with a file system to read only', async () => {
    const { container, port, origin } = instance(0);
    expect(await inspect(container, '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}}')).toBe(
      'true 65532:65532'
    );
    // The volume of `/data` belongs to the container, as the one of compose.yaml.
    expect(await inspect(container, '{{range .Mounts}}{{.Destination}} {{end}}')).toContain(
      '/data'
    );
    const files = async () =>
      JSON.parse(
        await docker([
          ...['exec', '--env', 'NODE_OPTIONS=', container, NODE, '--print'],
          "JSON.stringify(fs.readdirSync('/data'))"
        ])
      ) as string[];
    const { address, cookie } = await createDraft(instance(0));
    const get = (path: string) => request(port, { path, headers: { cookie } });

    const sent = await upload(port, address, { cookie, origin, picture: await turned(6) });
    expect(sent.status).toBe(303);
    expect(await files()).toHaveLength(2);
    // Chats show the picture as well, from its own file.
    const [, preview = ''] = await publish(instance(0), { address, cookie });
    expect(await files()).toHaveLength(3);
    const { body } = await get(`${address}/host/image`);
    const source = `${address}/image/${body.split(`${address}/image/`)[1]?.slice(0, 36)}`;
    const show = async () => {
      for (const width of [1600, 800]) {
        const { status, headers, bytes } = await get(`${source}/${width}`);
        expect([status, headers['content-type']]).toEqual([200, 'image/webp']);
        expect(await readCorners(bytes)).toEqual(Object.keys(CORNERS));
      }
      const { status, headers } = await request(port, { path: preview });
      expect([status, headers['content-type']]).toEqual([200, 'image/jpeg']);
    };
    await show();

    await docker(['restart', container]);
    await waitFor('the app starts again', async () => (await health(port)).status === 200);
    await show();

    const deleted = await submit(
      port,
      `${address}/host/delete`,
      {},
      { origin, cookie, accept: 'text/html' }
    );
    expect(deleted.status).toBe(303);
    await waitFor('the files are deleted', async () => (await files()).length === 0);
    expect((await get(`${source}/800`)).status).toBe(404);
  });
});

/** Publishes a draft. Returns what the page says about the picture for chats: its origin and path. */
const publish = async (
  { port, origin }: Instance,
  { address, cookie }: { address: string; cookie: string }
) => {
  const headers = { origin, cookie, accept: 'text/html' };
  expect((await submit(port, `${address}/host/preview`, {}, headers)).status).toBe(303);
  const { body } = await request(port, { path: address });
  const [, image = ''] = /property="og:image" content="([^"]+)"/.exec(body) ?? [];
  const url = new URL(image);
  return [url.origin, url.pathname] as const;
};

// The last test of the container looks at all its connections, so also at those of these titles.
test.each([
  ['emojis', 'Party \u{1F389}\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', true],
  ['Cyrillic letters', 'Летний праздник', false],
  ['Arabic letters', 'حفلة صيفية', false]
])('a title with %s is published with a picture for chats', async (_, title, isDrawn) => {
  const { port, origin } = instance(0);
  const draft = await createDraft(instance(0), title);
  const [at, path] = await publish(instance(0), draft);
  expect(at).toBe(origin);
  // The fonts lack some letters. Then the picture of the template without text applies.
  expect(path.startsWith(`${draft.address}/preview/`)).toBe(isDrawn);
  const { status, headers, bytes } = await request(port, { path });
  expect([status, headers['content-type']]).toEqual([200, 'image/jpeg']);
  const { width, height } = await sharp(bytes).metadata();
  expect([width, height]).toEqual([1200, 630]);
  expect(bytes.length).toBeLessThan(300_000);
});

test('when memory is short, a picture fails and the app stays', async () => {
  // Enough for the app, but not for the picture.
  const memory = ['--memory', '400m', '--memory-swap', '400m'];
  const small = await start('c', 30, memory);
  const { container, port, origin } = small;
  await waitFor('the app starts', async () => (await health(port)).status === 200);
  const startedAt = await inspect(container, '{{.State.StartedAt}}');
  const { address, cookie } = await createDraft(small);
  const send = (picture: Buffer) => upload(port, address, { cookie, origin, picture });

  const large = await demanding.png();
  // Meanwhile, the app needs memory itself. Without room for it, Linux might end the app.
  let isBusy = true;
  const visit = async () => {
    while (isBusy) {
      await request(port, { path: `${address}/host/image`, headers: { cookie } });
    }
  };
  const visits = Promise.all(Array.from({ length: 10 }, visit));
  const [answer] = await Promise.all([send(large).finally(() => (isBusy = false)), visits]);
  expect(answer.status).toBe(503);
  expect(answer.body).toContain('Pictures cannot be stored at the moment');
  expect(await docker(['logs', container])).toContain(
    'A picture could not be processed (signal SIGKILL)'
  );
  // It has ended by itself. Linux did not have to choose one, which could have been the app.
  const events = ['exec', '--env', 'NODE_OPTIONS=', container, NODE, '--print'];
  expect(
    await docker([...events, "fs.readFileSync('/sys/fs/cgroup/memory.events', 'utf8')"])
  ).toMatch(/^oom_kill 0$/m);
  expect((await send(await turned(1))).status).toBe(303);
  expect(await inspect(container, '{{.State.StartedAt}} {{.State.Running}}')).toBe(
    `${startedAt} true`
  );
}, 120_000);

describe('the language of an invitation', () => {
  const EVENTS = { german: 'de', english: 'en', french: 'fr' };

  beforeAll(async () => {
    const values = Object.entries(EVENTS).map(
      ([id, locale]) =>
        `('${id}', 'Party', 'plain', '${locale}', '2027-03-27T17:00:00Z', 'Europe/Zurich', 'Ada', 'published', '2099-01-01T00:00:00Z')`
    );
    await docker([
      ...['exec', db, 'psql', '--host=127.0.0.1', '--username=postgres', '--dbname=a', '--command'],
      `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ${values.join()}`
    ]);
  });

  const german = { lang: 'de-CH', text: 'Samstag, 27. März 2027 18:00 1 Gast 2 Gäste' };
  const english = { lang: 'en-GB', text: 'Saturday, 27 March 2027 18:00 1 guest 2 guests' };

  describe.each([true, false])('with JavaScript: %s', (javaScriptEnabled) => {
    /** Opens a browser with its own cookies. */
    const visit = async (locale: string, run: (page: Page) => Promise<void>) => {
      const context = await browser.newContext({
        baseURL: instance(0).origin,
        javaScriptEnabled,
        locale
      });
      try {
        await run(await context.newPage());
      } finally {
        await context.close();
      }
    };
    const shows = async (page: Page, { lang, text }: typeof german) => {
      await expect.poll(() => page.locator('html').getAttribute('lang')).toBe(lang);
      await expect
        .poll(async () => (await page.getByTestId('frame').innerText()).replace(/\s+/g, ' '))
        .toBe(text);
    };
    const choose = (page: Page, name: string) => page.getByRole('button', { name }).click();

    test('an English browser shows a German event in German first', async () => {
      expect.hasAssertions();
      await visit('en-US', async (page) => {
        await page.goto('/e/german/probe');
        await shows(page, german);
      });
    });

    test('a guest switches one invitation, also for the next visit', async () => {
      expect.hasAssertions();
      await visit('en-US', async (page) => {
        await page.goto('/e/german/probe?a=b');
        await choose(page, 'English');
        await shows(page, english);
        expect(page.url()).toBe(`${instance(0).origin}/e/german/probe?a=b`);

        const next = await page.context().newPage();
        await next.goto('/e/german/probe');
        await shows(next, english);
        expect(await next.getByRole('heading').innerText()).toBe('Party');
        await next.goto('/probe');
        await choose(next, 'Deutsch');
        await next.goto('/e/english/probe');
        await shows(next, english);
      });
    });

    test('an event in a language without translation follows the browser', async () => {
      expect.hasAssertions();
      await visit('de-AT', async (page) => {
        await page.goto('/e/french/probe');
        await shows(page, german);
      });
    });

    // Without JavaScript, every link simply loads the next page.
    if (!javaScriptEnabled) return;
    test('a link to an event in another language changes all texts', async () => {
      expect.hasAssertions();
      await visit('de-DE', async (page) => {
        await page.goto('/e/english/probe', { waitUntil: 'networkidle' });
        await shows(page, english);
        // No page of the app contains such a link yet.
        await page.evaluate(() => {
          const link = document.createElement('a');
          link.href = '/e/german/probe';
          link.textContent = 'next';
          document.body.append(link);
          Object.assign(window, { samePage: true });
        });
        await page.getByRole('link').click();
        await page.waitForURL('**/e/german/probe');
        await shows(page, german);
        await expect.poll(() => page.getByRole('form').getAttribute('aria-label')).toBe('Sprache');
        expect(await page.evaluate(() => 'samePage' in window)).toBe(true);
      });
    });
  });
});

test('a database error reaches neither the visitor nor the log with its data', async () => {
  const { container, port } = instance(0);
  const { status, headers, body } = await request(port, {
    path: '/probe/broken',
    headers: { accept: 'text/html' }
  });
  expect(status).toBe(500);
  // The last resort of SvelteKit, which appears when no page can. It loads nothing.
  expect(headers['content-type']).toMatch(/^text\/html/);
  expect(headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
  const log = await docker(['logs', container]);
  expect(log).toContain('Unexpected error in /probe/broken');
  expect(log).toContain('code 23514, table event, constraint event_max_companions_check');
  expect(body + log).not.toMatch(/Secret (title|host|address)|Failing row/);
});

describe('the container', () => {
  const evaluate = (code: string) =>
    docker(['exec', '--env', 'NODE_OPTIONS=', instance(0).container, NODE, '--print', code]);

  test('does not run as root and can only write to /data', async () => {
    const status = await evaluate("fs.readFileSync('/proc/1/status', 'utf8')");
    expect(status).toMatch(/^Uid:\t65532\t65532\t65532\t65532$/m);
    expect(await inspect(id, '{{.Config.User}}')).toBe('65532:65532');
    // Without --read-only, so that only the rights of the files decide.
    const write = (file: string) =>
      docker([
        ...['run', '--rm', id, '--eval'],
        `try { fs.writeFileSync('${file}', ''); console.log('written') } catch (e) { console.log(e.code) }`
      ]);
    expect(await write('/data/file')).toBe('written');
    expect(await write('/app/build/index.js')).toBe('EACCES');
    expect(await write('/app/file')).toBe('EACCES');
  });

  test('contains no development tools', async () => {
    const found = await evaluate(
      `JSON.stringify([
        '/bin/sh', '/usr/bin/apt', '/nodejs/bin/npm', '/app/src', '/app/node_modules/vite',
        '/app/node_modules/typescript', '/app/node_modules/ical.js', '/app/node_modules/pg'
      ].filter((file) => fs.existsSync(file)))`
    );
    expect(JSON.parse(found)).toEqual(['/app/node_modules/pg']);
  });

  /** The files of the build that contain a text. Compressed copies are left out. */
  const filesWith = async (text: string) =>
    JSON.parse(
      await evaluate(
        `JSON.stringify(fs.readdirSync('/app/build', { recursive: true })
          .filter((file) => /\\.(js|css|json|html)$/.test(file))
          .filter((file) => fs.readFileSync('/app/build/' + file, 'utf8').includes('${text}')))`
      )
    ) as string[];

  test('has no sample page, neither as an address nor as a file', async () => {
    const { port } = instance(0);
    for (const address of ['/dev/ui', '/dev/ui/confirm', '/dev/ui/invitation?theme=plakat']) {
      expect((await request(port, { path: address })).status, address).toBe(404);
    }
    // Proves that the search works: the values of the templates are part of the app.
    expect(await filesWith('briefkarte')).not.toEqual([]);
    for (const text of ['dev/ui', 'Musterseite', 'Sample page', 'Donaudampf', 'Amir Had']) {
      expect(await filesWith(text), text).toEqual([]);
    }
  });

  const licenses = async () =>
    JSON.parse(
      await evaluate(
        `JSON.stringify(fs.readdirSync('/app/licenses')
          .map((file) => [file, fs.readFileSync('/app/licenses/' + file, 'utf8')]))`
      )
    ) as [string, string][];
  /** The libraries that draw and process pictures. All others are fonts. */
  const LIBRARIES = {
    'sharp.txt': 'Apache License',
    'libvips.txt': 'LGPLv3',
    'LGPL-3.txt': 'GNU LESSER GENERAL PUBLIC LICENSE',
    'GPL-3.txt': 'GNU GENERAL PUBLIC LICENSE',
    'harfbuzz.txt': 'HarfBuzz is licensed under',
    'emscripten.txt': 'Emscripten is available under 2 licenses',
    'musl.txt': 'musl as a whole is licensed under the following standard MIT license',
    'compiler-rt.txt': 'Apache License v2.0 with LLVM Exceptions',
    'harfbuzzjs.txt': 'Permission is hereby granted, free of charge',
    'uqr.txt': 'Permission is hereby granted, free of charge'
  };

  test('contains the licenses of the libraries for pictures', async () => {
    const texts = new Map(await licenses());
    for (const [file, text] of Object.entries(LIBRARIES)) {
      expect(texts.get(file), file).toContain(text);
    }
  });

  test('contains the license of every font', async () => {
    const fonts = JSON.parse(
      await evaluate(
        `JSON.stringify(fs.readdirSync('/app/build/client', { recursive: true })
          .filter((file) => file.endsWith('.woff2')).map((file) => path.basename(file)))`
      )
    ) as string[];
    const texts = (await licenses()).filter(([file]) => !(file in LIBRARIES));
    const names = texts.map(([file]) => file.replace(/\.txt$/, ''));
    expect(names.sort()).toEqual([
      'archivo',
      'bodoni-moda',
      'bricolage-grotesque',
      'instrument-sans'
    ]);
    for (const [file, text] of texts) {
      expect(text, file).toMatch(/^Copyright \d{4} The /);
      expect(text, file).toContain('SIL OPEN FONT LICENSE Version 1.1');
    }
    expect(fonts.length).toBeGreaterThanOrEqual(names.length);
    expect(fonts.filter((font) => !names.some((name) => font.startsWith(`${name}-`)))).toEqual([]);
    for (const name of names) expect(fonts.some((font) => font.startsWith(name))).toBe(true);
  });

  test('only ever connects to its database', async () => {
    const { container } = instance(0);
    const address = await inspect(db, `{{(index .NetworkSettings.Networks "${id}").IPAddress}}`);
    const lines = (await docker(['logs', container])).match(/^\[(lookup|connect) .*\]$/gm);
    expect(new Set(lines)).toEqual(new Set(['[lookup db]', `[connect ${address}]`]));
  });
});

// These come last, because they stop what the tests above need.
describe('when something stops', () => {
  test('/healthz reports 503 while Postgres hangs or is stopped, and 200 afterwards', async () => {
    const { container, port } = instance(0);
    const ok = { status: 200, body: 'ok' };
    const unavailable = { status: 503, body: 'unavailable' };
    const startedAt = await inspect(container, '{{.State.StartedAt}}');
    const recovers = () =>
      waitFor('the app reconnects', async () => (await health(port)).status === 200);
    expect(await health(port)).toEqual(ok);

    await docker(['pause', db]);
    expect(await health(port)).toEqual(unavailable);
    await docker(['unpause', db]);
    await recovers();

    await docker(['stop', db]);
    expect(await health(port)).toEqual(unavailable);
    await docker(['start', db]);
    await recovers();

    expect(await health(port)).toEqual(ok);
    expect(await inspect(container, '{{.State.StartedAt}}')).toBe(startedAt);
  }, 90_000);

  test('an unexpected error outside of a request ends the app and is logged without data', async () => {
    const { container, port } = instance(0);
    // The answer may get lost, because the app ends at the same time.
    await request(port, { path: '/probe/broken?unawaited' }).catch(() => {});
    await waitFor(
      'the app ends',
      async () => (await inspect(container, '{{.State.Status}}')) === 'exited',
      30
    );
    expect(await inspect(container, '{{.State.ExitCode}}')).toBe('1');
    const log = await docker(['logs', container]);
    expect(log).toMatch(/^Unexpected error, the app stops: /m);
    expect(log.split('Unexpected error, the app stops: ')[1]).toContain(
      'code 23514, table event, constraint event_max_companions_check'
    );
    expect(log).not.toMatch(/Secret (title|host|address)|Failing row/);
  });

  test('SIGTERM lets a running request finish, then the app ends without an error', async () => {
    const { container, port } = instance(1);
    const slow = request(port, { path: '/probe/slow' });
    await waitFor('the request arrives', async () =>
      (await docker(['logs', container])).includes('slow request started')
    );
    const stopped = docker(['stop', '--timeout', '20', container]);
    expect(await slow).toMatchObject({ status: 200, body: 'finished' });
    await stopped;
    // 137 would mean that Docker had to kill it.
    expect(await inspect(container, '{{.State.ExitCode}}')).toBe('0');
  }, 60_000);
});
