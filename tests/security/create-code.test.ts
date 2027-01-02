import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { openAccessCode } from '#lib/server/access-code.ts';
import { CREATE_COOKIE, CREATE_PURPOSE } from '#lib/server/create-access.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp, type Settings } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';

// An assertion that fails prints its values. So none of them contains a token or a code.

const ORIGIN = 'https://party.example';
/** Both only exist in this test. */
const CODE = 'Invented & <b>code</b> "ü" 1';
const OTHER_CODE = 'another invented code';
const WRONG = 'Mistyped & <i>text</i> "ä" 2';
const DAY = 24 * 60 * 60 * 1000;
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

const postgres = usePostgres(19);
let database: string;
let pool: Pool;
type App = ReturnType<typeof startApp> & { port: number };
const apps: App[] = [];
let app: App;

async function start(settings: Settings = { CREATE_CODE: CODE }): Promise<App> {
  const port = await freePort();
  const probe = new URL('./clock-probe.ts', import.meta.url);
  const started = {
    ...startApp({ ORIGIN, PORT: String(port), DATABASE_URL: database, ...settings }, probe),
    port
  };
  apps.push(started);
  await started.listening;
  return started;
}

beforeAll(async () => {
  database = await postgres.createDatabase();
  pool = new Pool({ connectionString: database });
  app = await start();
}, 180_000);

afterAll(async () => {
  await pool.end();
  await Promise.all(apps.map((one) => one.stop()));
});

type Answer = Awaited<ReturnType<typeof request>>;
type Fields = Record<string, string>;
/** Everything that any answer has said, for the last test. */
const said: string[] = [];
const remember = (answer: Answer) => {
  said.push(JSON.stringify(answer.headers), answer.body);
  return answer;
};

const get = async (path: string, cookie = '', { port } = app) =>
  remember(
    await request(port, { path, headers: { 'accept-language': 'en', ...(cookie && { cookie }) } })
  );
const post = async (
  path: string,
  fields: Fields,
  cookie = '',
  {
    port = app.port,
    origin = ORIGIN,
    accept = 'text/html'
  }: { port?: number; origin?: string; accept?: string } = {}
) =>
  remember(
    await submit(port, path, fields, {
      ...{ origin, accept, 'accept-language': 'en' },
      ...(accept === 'application/json' && { 'x-sveltekit-action': 'true' }),
      ...(cookie && { cookie })
    })
  );

/** The form for an event as somebody sends it who has never seen a page of this app. */
const form = (title: string, more: Fields = {}): Fields => ({
  ...{ token: newToken(), title, host_name: 'Lena', location: 'Garden house' },
  ...{ start_date: dateIn(7), start_time: '18:00', time_zone: 'Europe/Zurich', locale: 'en-GB' },
  ...{ max_companions: '3', ...more }
});
const count = async (title: string) => {
  const { rows } = await pool.query<{ count: number }>(
    'select count(*)::int as count from event where title = $1',
    [title]
  );
  return rows[0]?.count;
};
/** The cookies of an answer the way a browser sends them back. */
const cookiesOf = ({ headers }: Answer) =>
  (headers['set-cookie'] ?? []).map((line) => line.split(';')[0]).join('; ');
const proofOf = (answer: Answer) =>
  cookiesOf(answer)
    .split('; ')
    .find((cookie) => cookie.startsWith(`${CREATE_COOKIE}=`)) ?? '';
/** Enters the code the way the page does it. */
const enter = (code: string, cookie = '', { port } = app) =>
  post('/new', { code }, cookie, { port });
const proof = async (from = app) => proofOf(await enter(CODE, '', from));

test('the page asks for the code first, and never shows it again', async () => {
  const address = `/new?form=${randomUUID()}`;
  const closed = await get(address);
  expect(closed.status).toBe(200);
  expect(closed.body).toContain('name="code"');
  expect(closed.body).not.toMatch(/name="(title|token|host_name)"/);

  for (const [code, message] of [
    [WRONG, 'This is not the access code'],
    ['', 'Enter the access code.']
  ] as const) {
    const wrong = await post(address, { code });
    expect(wrong.status).toBe(400);
    expect(wrong.headers['set-cookie']).toBeUndefined();
    expect(wrong.body).toContain(message);
    expect(wrong.body).toContain('aria-invalid="true"');
    expect(wrong.body).not.toContain('name="title"');
  }

  const right = await post(address, { code: ` ${CODE} ` });
  expect(right.status).toBe(303);
  // The address is the one of the form, and says nothing about the code.
  expect(right.headers.location).toBe(address);
  const open = await get(address, proofOf(right));
  expect(open.body).toContain('name="title"');
  expect(open.body).not.toContain('name="code"');
});

test('the cookie is protected, lasts for 30 days and is not renewed', async () => {
  const [line = '', ...others] = (await enter(CODE)).headers['set-cookie'] ?? [];
  expect(others).toEqual([]);
  const [pair = '', ...rules] = line.split('; ');
  expect(pair).toMatch(new RegExp(`^${CREATE_COOKIE}=\\d{10}\\.[\\w-]{43}$`));
  expect(rules.sort()).toEqual([
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
    'Path=/',
    'SameSite=Lax',
    'Secure'
  ]);
  for (const answer of [
    await get('/new?form=x', pair),
    await get(`/new?form=${randomUUID()}`, pair),
    await post('/new', form('Not renewed'), pair)
  ]) {
    expect(proofOf(answer)).toBe('');
  }
});

describe('without a valid code', () => {
  test('no form creates an event, however it is sent', async () => {
    const [end = '', signature = ''] = (await proof()).split('=')[1]?.split('.') ?? [];
    const another = await openAccessCode({
      ...{ purpose: 'operate', code: CODE },
      lifetime: 30 * DAY
    });
    const cookies = {
      none: '',
      empty: `${CREATE_COOKIE}=`,
      'the code itself': `${CREATE_COOKIE}=${encodeURIComponent(CODE)}`,
      'a later end': `${CREATE_COOKIE}=${Number(end) + 1}.${signature}`,
      'no signature': `${CREATE_COOKIE}=${end}`,
      'another signature': `${CREATE_COOKIE}=${end}.${signature.split('').reverse().join('')}`,
      'another purpose': `${CREATE_COOKIE}=${another.prove().value}`,
      'other cookies': `host_token=${newToken()}; draft_form=${randomUUID()}.${newToken()}`
    };
    for (const [name, cookie] of Object.entries(cookies)) {
      for (const accept of ['text/html', 'application/json']) {
        const { status } = await post('/new', form('Uninvited'), cookie, { accept });
        expect({ name, status }).toEqual({ name, status: 400 });
      }
      expect((await get('/new?form=x', cookie)).status).toBe(303);
    }
    for (const more of [{ code: WRONG }, { code: '' }, { code: ' ' }]) {
      expect((await post('/new', form('Uninvited', more))).status).toBe(400);
    }
    // The code belongs into the body.
    const inAddress = `/new?code=${encodeURIComponent(CODE)}&form=${randomUUID()}`;
    const { status } = await request(app.port, {
      ...{ method: 'POST', path: inAddress },
      headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form('Uninvited')).toString()
    });
    expect(status).toBe(400);
    expect(await count('Uninvited')).toBe(0);
  });

  test('a form comes back with everything but the code, and creates the draft with it', async () => {
    const fields = form('Kept', { address: 'Street 1', description: 'Cake "&" <b>tea</b>' });
    for (const sent of [fields, { ...fields, code: WRONG }]) {
      const back = await post('/new', sent);
      expect(back.status).toBe(400);
      expect(back.body).toContain('name="code"');
      expect(back.body).toContain('value="Kept"');
      expect(back.body).toContain('Street 1</textarea>');
      expect(back.body).toContain('Cake "&amp;" &lt;b>tea&lt;/b></textarea>');
      expect(back.body.includes(`name="token" value="${fields.token}"`)).toBe(true);
      expect(back.body.match(/ autofocus/g)).toHaveLength(1);
    }
    expect(await count('Kept')).toBe(0);

    // With a mistake somewhere else, the code still counts, and nobody enters it twice.
    const incomplete = await post('/new', { ...fields, host_name: '', code: CODE });
    expect(incomplete.status).toBe(400);
    expect(incomplete.body).not.toContain('name="code"');
    expect(proofOf(incomplete)).not.toBe('');
    expect(await count('Kept')).toBe(0);

    const created = await post('/new', { ...fields, code: CODE });
    expect(created.status).toBe(303);
    expect(created.headers.location).toMatch(/^\/e\/[\w-]+\/host\/preview$/);
    expect(proofOf(created)).not.toBe('');
    expect(await count('Kept')).toBe(1);
  });

  test('existing events stay in the hands of their hosts, and guests respond', async () => {
    const address = `/new?form=${randomUUID()}`;
    const fields = form('Existing');
    const created = await post(address, fields, await proof());
    const page = (created.headers.location ?? '').replace('/host/preview', '');
    const cookies = cookiesOf(created);
    expect(cookies).not.toContain(CREATE_COOKIE);

    // The same form once more, also with a mistake, and going back to it.
    const again = await post('/new', { ...fields, title: 'Existing 2' });
    expect(again.headers.location).toBe(`${page}/host/preview`);
    expect(await count('Existing 2')).toBe(1);
    const mistake = await post('/new', { ...fields, title: '' });
    expect(mistake.status).toBe(400);
    expect(mistake.body).not.toContain('name="code"');
    expect((await get(address, cookies)).headers.location).toBe(`${page}/host/edit`);

    const edit = await get(`${page}/host/edit`, cookies);
    const [, state = ''] = /name="event_state" value="([^"]+)"/.exec(edit.body) ?? [];
    const changed = { ...fields, title: 'Existing 3', of: 'draft', event_state: state };
    expect((await post(`${page}/host/edit`, changed, cookies)).status).toBe(303);
    expect(await count('Existing 3')).toBe(1);
    expect((await post(`${page}/host/preview`, {}, cookies)).headers.location).toBe(`${page}/host`);
    expect((await get(`${page}/host`, cookies)).status).toBe(200);

    const invitation = await get(page);
    expect(invitation.status).toBe(200);
    expect(invitation.body).not.toContain('name="code"');
    const [, date = ''] = /name="date_state" value="([^"]+)"/.exec(invitation.body) ?? [];
    const response = { token: newToken(), name: 'Mia', status: 'yes', date_state: date };
    expect((await post(page, response)).headers.location).toBe(`${page}/reply`);
    // The old form leads to the page of the host.
    expect((await post('/new', fields)).headers.location).toBe(`${page}/host`);
    // Once the event is gone, the same form would create a new one.
    await pool.query("delete from event where title = 'Existing 3'");
    expect((await post('/new', { ...fields, title: 'Existing 4' })).status).toBe(400);
    expect(await count('Existing 4')).toBe(0);
  });
});

describe('access', () => {
  test('stays after a restart, and ends when the operator changes the code', async () => {
    const before = await start();
    const cookie = await proof(before);
    await before.stop();
    const create = async (at: App, title: string) =>
      (await post('/new', form(title), cookie, { port: at.port })).status;

    const same = await start();
    expect(await create(same, 'After a restart')).toBe(303);
    await same.stop();
    const changed = await start({ CREATE_CODE: OTHER_CODE });
    expect(await create(changed, 'After a change')).toBe(400);
    expect((await enter(CODE, '', changed)).status).toBe(400);
    expect((await enter(OTHER_CODE, '', changed)).status).toBe(303);
    await changed.stop();
    expect(await count('After a restart')).toBe(1);
    expect(await count('After a change')).toBe(0);
  });

  test('ends by itself', async () => {
    const short = await openAccessCode({
      ...{ purpose: CREATE_PURPOSE, code: CODE },
      lifetime: 3_000
    });
    const { value } = short.prove();
    const cookie = `${CREATE_COOKIE}=${value}`;
    expect((await post('/new', form('In time'), cookie)).status).toBe(303);
    await sleep(Number(value.split('.')[0]) * 1000 - Date.now() + 100);
    expect((await post('/new', form('Too late'), cookie)).status).toBe(400);
    expect(await count('Too late')).toBe(0);
  });
});

describe('after 20 failures', () => {
  test('nobody can enter the code for a quarter of an hour, except who has access', async () => {
    const own = await start();
    const at = { port: own.port };
    const cookie = await proof(own);
    // None of these is an attempt: another website, an empty field, somebody with access.
    for (let time = 1; time <= 25; time++) {
      const foreign = { ...at, origin: 'https://evil.example' };
      expect((await post('/new', { code: WRONG }, '', foreign)).status).toBe(403);
      expect((await enter('', '', own)).status).toBe(400);
      expect((await enter(WRONG, cookie, own)).status).toBe(303);
      expect((await enter(CODE, '', own)).status).toBe(303);
    }

    // On both ways at the same moment.
    const answers = await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        index % 2 ? enter(WRONG, '', own) : post('/new', form('Guessed', { code: WRONG }), '', at)
      )
    );
    const statuses = answers.map(({ status }) => status);
    expect(statuses.filter((status) => status === 400)).toHaveLength(20);
    expect(statuses.filter((status) => status === 429)).toHaveLength(40);

    const locked = await enter(CODE, '', own);
    expect(locked.status).toBe(429);
    expect(locked.body).toContain('Try again in 15 minutes.');
    expect(locked.headers['set-cookie']).toBeUndefined();
    const kept = await post('/new', form('Locked', { code: CODE }), '', at);
    expect(kept.status).toBe(429);
    expect(kept.body).toContain('Try again in 15 minutes.');
    expect(kept.body).toContain('value="Locked"');
    expect(await count('Locked')).toBe(0);
    expect((await get(`/new?form=${randomUUID()}`, '', own)).body).toContain('in 15 minutes');

    expect((await get(`/new?form=${randomUUID()}`, cookie, own)).body).toContain('name="title"');
    expect((await post('/new', form('Undisturbed'), cookie, at)).status).toBe(303);

    own.signal('SIGUSR2');
    await expect.poll(() => own.output()).toContain('A quarter of an hour has passed');
    expect((await enter(WRONG, '', own)).status).toBe(400);
    expect((await enter(CODE, '', own)).status).toBe(303);
    expect(await count('Guessed')).toBe(0);
  });
});

describe('at the start, the log', () => {
  const lines = (from: App, name: string) =>
    from
      .output()
      .split('\n')
      .filter((line) => line.includes(name));

  test('warns once when everybody may create events, or nobody is named', async () => {
    const open = await start({});
    for (let time = 0; time < 3; time++) {
      expect((await post('/new', form('Open'), '', { port: open.port })).status).toBe(303);
      await get('/privacy', '', open);
    }
    expect(lines(open, 'CREATE_CODE')).toEqual([
      'CREATE_CODE is not set, so everybody can create events. See docs/betrieb.md'
    ]);
    expect(lines(open, 'OPERATOR_CONTACT')).toEqual([
      'OPERATOR_CONTACT is not set, so the privacy page names nobody. See docs/betrieb.md'
    ]);
    // A page from before, when a code was needed, leads to the form.
    expect((await enter(CODE, '', open)).headers.location).toBe('/new');
    await open.stop();
  });

  test('is silent when both are set', async () => {
    const complete = await start({
      ...{ CREATE_CODE: CODE, OPERATOR_CONTACT: 'Kim Muster <kim@example.com>' }
    });
    expect(complete.output()).not.toMatch(/CREATE_CODE|OPERATOR_CONTACT/);
    await complete.stop();
  });
});

// The last one, because the answers and the log of all tests above belong to it.
test('neither an answer nor the log contains what somebody has entered', () => {
  const everything = [...said, ...apps.map((one) => one.output())].join('\n');
  // Proves that the search sees the pages.
  expect(everything).toContain('This is not the access code');
  for (const code of [CODE, WRONG, OTHER_CODE]) {
    // In the script of a page and in the answer to one, there also with every quote escaped twice.
    const inText = JSON.stringify(code).slice(1, -1);
    const inTwo = JSON.stringify(inText).slice(1, -1);
    const scripts = [inText, inTwo].flatMap((text) => [
      text,
      text.replaceAll('<', '\\u003C'),
      text.replaceAll('<', '\\\\u003C')
    ]);
    const spellings = [
      code,
      encodeURIComponent(code),
      new URLSearchParams({ code }).toString().slice('code='.length),
      code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
      ...scripts,
      Buffer.from(code).toString('base64'),
      Buffer.from(code).toString('base64url')
    ];
    for (const spelling of spellings) expect(everything.includes(spelling)).toBe(false);
  }
});
