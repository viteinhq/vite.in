import { connect } from 'node:net';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { answerField } from '#lib/question.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { event, household, invitee, question } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { newResponseInput, respondTo, withStates } from '../response.ts';
import { request } from '../http.ts';
import { listResponses } from '../response.ts';

const ORIGIN = 'https://party.example';
const LIMIT = 64 * 1024;
/** For the pages that create and change an event, whose texts are longer. */
const EVENT_LIMIT = 128 * 1024;
/** For the list of expected guests, which has up to 500 names. Only for the host. */
const LIST_LIMIT = 512 * 1024;
const limitOf = (path: string) => (/^\/new$|\/host\/edit$/.test(path) ? EVENT_LIMIT : LIMIT);
const MEGABYTE = 1024 * 1024;
/** Far more than an answer needs, so that a busy computer does not matter. */
const SOON = 5_000;

const URLENCODED = 'application/x-www-form-urlencoded';
/** Like the ones of browsers. Node also finds a shorter one inside of a value. */
const BOUNDARY = '----WebKitFormBoundary0123456789abcdef';
const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`;
/** Leaves room for as many fields as possible. */
const SHORT_MULTIPART = 'multipart/form-data; boundary=x';

const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let pool: Pool;
let db: NodePgDatabase;
let eventId: string;
let invitation: string;
let guest: { id: string; cookie: string };
let host: string;

beforeAll(async () => {
  port = await freePort();
  const url = await postgres.createDatabase();
  // The same limit for the whole server as in the image.
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: url, BODY_SIZE_LIMIT: '12M' });
  await app.listening;
  pool = new Pool({ connectionString: url });
  db = drizzle({ client: pool });
  const hostToken = newToken();
  const created = await createEventWithHostLink(
    db,
    {
      title: 'Party',
      theme: 'plain',
      locale: 'en',
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      timezone: 'Europe/Zurich',
      hostName: 'Kim',
      status: 'published'
    },
    hostToken,
    30
  );
  const token = newToken();
  const stored = await respondTo(db, created?.publicId ?? '', token, newResponseInput());
  if (!created || typeof stored !== 'object') throw new Error('The data was not created');
  eventId = created.id;
  invitation = `/e/${created.publicId}`;
  host = `host_token=${hostToken}`;
  guest = { id: stored.id, cookie: `response_token=${token}` };
}, 180_000);

afterAll(async () => {
  await pool.end();
  await app.stop();
});

const send = async (
  path: string,
  body: string,
  type = URLENCODED,
  headers: Record<string, string> = {}
) => {
  const start = performance.now();
  const answer = await request(port, {
    method: 'POST',
    path,
    headers: {
      ...{ origin: ORIGIN, accept: 'text/html', 'accept-language': 'en', cookie: guest.cookie },
      ...{ 'content-type': type, ...headers }
    },
    body
  });
  return { ...answer, duration: performance.now() - start };
};
const urlencoded = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const part = (name: string, value: string, boundary = BOUNDARY) =>
  `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
const multipart = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([name, value]) => part(name, value))
    .join('') + `--${BOUNDARY}--\r\n`;
const pages = () => [
  invitation,
  `${invitation}/reply`,
  '/locale',
  '/new',
  `${invitation}/host/edit`,
  `${invitation}/host/preview`,
  `${invitation}/host/delete`,
  `${invitation}/host/cancel?/cancel`,
  `${invitation}/host/cancel?/reinstate`,
  `${invitation}/host?/close`,
  `${invitation}/host/questions?/save`,
  `${invitation}/host/questions?/move`,
  `${invitation}/host/questions/delete`,
  `${invitation}/host/image?/remove`,
  `${invitation}/host/guests/new`,
  `${invitation}/host/guests/change`,
  `${invitation}/host/guests/confirm`,
  `${invitation}/host/guests/remove`,
  ...['assign', 'nobody', 'undo'].map((name) => `${invitation}/host/guests/assign?/${name}`),
  `${invitation}/host/guests/certain`,
  `${invitation}/host/expected`,
  ...['preview', 'edit', 'save'].map((name) => `${invitation}/host/expected/add?/${name}`),
  ...['people', 'add', 'merge', 'split'].map(
    (name) => `${invitation}/host/expected/household?/${name}`
  ),
  `${invitation}/host/expected/remove`,
  `${invitation}/host/missing`,
  `${invitation}/host/copy`,
  `${invitation}/reply/confirm`,
  `${invitation}/reply/delete`
];
const eventFields = () => ({
  ...{ title: 'Party', host_name: 'Lena', time_zone: 'Europe/Zurich', locale: 'de-CH' },
  start_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  ...{ start_time: '18:00', max_companions: '2' }
});
const isHealthy = async () => {
  const start = performance.now();
  const { status } = await request(port, { path: '/healthz' });
  expect(status).toBe(200);
  expect(performance.now() - start).toBeLessThan(SOON);
};

describe('a form that is larger than the limit', () => {
  /** With the size announced, and without. */
  const sizes: Record<string, string>[] = [{}, { 'transfer-encoding': 'chunked' }];
  const text = 'Secret text ';
  const large = text.repeat(MEGABYTE);
  test.each([
    ['one long field', URLENCODED, `name=${large}`],
    ['many fields', URLENCODED, '&'.repeat(11 * MEGABYTE)],
    ['a long multipart field', MULTIPART, multipart({ name: large })],
    ['many multipart fields', SHORT_MULTIPART, `${part('', '', 'x').repeat(100_000)}--x--\r\n`],
    ['plain text', 'text/plain', large]
  ])('is answered with 413 on every page: %s', async (_, type, body) => {
    for (const path of pages()) {
      for (const headers of sizes) {
        const [answer] = await Promise.all([send(path, body, type, headers), isHealthy()]);
        expect(answer.status).toBe(413);
        expect(answer.duration).toBeLessThan(SOON);
        expect(answer.body).toContain('That was too much text');
        expect(answer.body).not.toContain('Secret text');
        expect(answer.body.length).toBeLessThan(20_000);
        expect(answer.headers).toMatchObject({
          'referrer-policy': 'origin',
          'cache-control': 'no-store',
          'x-robots-tag': 'noindex',
          'content-security-policy': expect.stringContaining("default-src 'none'") as string
        });
        expect(answer.headers['set-cookie']).toBeUndefined();
      }
    }
    expect(app.output()).not.toContain('Secret text');
    expect(app.output()).not.toContain('Unexpected error');
  });

  test('is explained in the language of the visitor', async () => {
    const { status, body } = await send('/locale', 'a'.repeat(LIMIT + 1), URLENCODED, {
      'accept-language': 'de'
    });
    expect(status).toBe(413);
    expect(body).toContain('<html lang="de-CH">');
    expect(body).toContain('Das war zu viel Text');
  });

  test('means more than 64 KB, exactly, 128 KB for the texts of an event, and 512 KB for the list of a host', async () => {
    const start = urlencoded({ locale: 'de-CH', page: '/', more: '' });
    const chunked = { 'transfer-encoding': 'chunked' };
    // What each page answers to a form that fits, but has nothing else to offer.
    const answers = new Map(pages().map((path) => [path, 400]));
    answers.set('/locale', 303);
    // The others belong to a host, or to a response that the form does not name.
    for (const path of pages()) if (/\/(reply|host)/.test(path)) answers.set(path, 404);
    for (const [path, status] of answers) {
      const fits = start + 'x'.repeat(limitOf(path) - start.length);
      expect((await send(path, fits)).status, path).toBe(status);
      expect((await send(path, `${fits}x`)).status, path).toBe(413);
      expect((await send(path, fits, URLENCODED, chunked)).status, path).toBe(status);
      expect((await send(path, `${fits}x`, URLENCODED, chunked)).status, path).toBe(413);
    }
    for (const path of pages().filter((path) => path.includes('/expected/add'))) {
      const fits = start + 'x'.repeat(LIST_LIMIT - start.length);
      for (const more of [{}, chunked]) {
        const headers = { cookie: host, ...more };
        // Without a key, it is no form of the app.
        expect((await send(path, fits, URLENCODED, headers)).status, path).toBe(400);
        expect((await send(path, `${fits}x`, URLENCODED, headers)).status, path).toBe(413);
      }
    }
  });

  test('is answered before it has arrived, and the connection ends', async () => {
    const socket = connect(port, '127.0.0.1');
    let answer = '';
    socket.on('data', (chunk: Buffer) => (answer += chunk.toString()));
    // The app closes the connection while the other side still sends.
    socket.on('error', () => {});
    // The function `once` of Node would reject because of that error.
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.write(
      [
        ...['POST /locale HTTP/1.1', 'Host: party.example', `Origin: ${ORIGIN}`],
        ...['Accept: text/html', `Content-Type: ${URLENCODED}`, 'Transfer-Encoding: chunked'],
        ...['', '']
      ].join('\r\n')
    );
    const chunk = `4000\r\n${'x'.repeat(0x4000)}\r\n`;
    const sending = setInterval(() => socket.write(chunk), 50);
    try {
      await expect.poll(() => answer, { timeout: 10_000 }).toContain('HTTP/1.1 413');
      await closed;
    } finally {
      clearInterval(sending);
      socket.destroy();
    }
    await isHealthy();
  }, 60_000);
});

test('one connection may send many forms that are answered before they have arrived', async () => {
  const socket = connect(port, '127.0.0.1');
  let answers = '';
  socket.on('data', (chunk: Buffer) => (answers += chunk.toString()));
  const count = () => answers.match(/HTTP\/1\.1 403/g)?.length ?? 0;
  try {
    // Node warns when more than ten functions wait for the same event.
    for (let sent = 1; sent <= 15; sent++) {
      socket.write(
        [
          ...['POST /locale HTTP/1.1', 'Host: party.example', 'Origin: https://other.example'],
          ...[`Content-Type: ${URLENCODED}`, 'Content-Length: 10', '', 'a=1&b']
        ].join('\r\n')
      );
      await expect.poll(count, { timeout: SOON }).toBe(sent);
      socket.write('=2&c=');
    }
    expect(socket.destroyed).toBe(false);
  } finally {
    socket.destroy();
  }
  await isHealthy();
  expect(app.output()).not.toContain('Warning');
}, 60_000);

describe('a form within the limit', () => {
  test.each([
    ['urlencoded', URLENCODED, (times: number) => 'a&'.repeat((LIMIT / 2) * times)],
    [
      ...(['multipart', SHORT_MULTIPART] as const),
      (times: number) => `${part('', '', 'x').repeat(1_100 * times)}--x--\r\n`
    ]
  ] as const)('is only read when it has at most 100 fields: %s', async (_, type, fill) => {
    for (const path of pages()) {
      const body = fill(limitOf(path) / LIMIT);
      expect(body.length).toBeLessThanOrEqual(limitOf(path));
      // Before anything else about the form or the rights of the visitor is checked.
      const { status, body: page } = await send(path, body, type);
      expect(status, path).toBe(413);
      expect(page).toContain('That was too much text');
      const few =
        type === URLENCODED ? 'a&'.repeat(99) : `${part('', '', 'x').repeat(100)}--x--\r\n`;
      // Without an ID, the form does not belong to the response of the guest, who is no host either.
      const usual = /\/(reply|host)/.test(path) ? 404 : 400;
      expect((await send(path, few, type)).status, path).toBe(usual);
    }
  });

  test('may use every field up to its maximum', async () => {
    const texts = { guestName: '🎉'.repeat(80), note: '🎉'.repeat(500) };
    await db.update(event).set({ maxCompanions: 10 }).where(eq(event.id, eventId));
    const questions = await db
      .insert(question)
      .values(
        [1, 2, 3, 4, 5].map((position) => ({
          ...{ eventId, label: '🎉'.repeat(200), type: 'text' as const, required: true, position }
        }))
      )
      .returning();
    const longest = {
      ...{ name: texts.guestName, status: 'yes', note: texts.note, companion_adults: '10' },
      ...{ companion_children: '0', child_names: '', age: 'adult' },
      adult_names: Array.from({ length: 10 }, () => '🎉'.repeat(80)).join('\r\n'),
      ...Object.fromEntries(questions.map(({ id }) => [answerField(id), '🎉'.repeat(500)]))
    };
    for (const [type, encode] of [
      [URLENCODED, urlencoded],
      [MULTIPART, multipart]
    ] as const) {
      const all = await withStates(db, invitation, longest);
      const created = await send(invitation, encode({ ...all, token: newToken() }), type);
      expect(created.status).toBe(303);
      const changed = await send(`${invitation}/reply`, encode({ ...all, id: guest.id }), type);
      expect(changed.status).toBe(303);
    }
    const stored = await listResponses(db, eventId);
    expect(stored).toHaveLength(3);
    for (const { guestName, note, adultNames, answers } of stored) {
      expect({ guestName, note }).toEqual(texts);
      expect(adultNames).toEqual(Array(10).fill(texts.guestName));
      expect(Object.values(answers)).toEqual(Array(5).fill(texts.note));
    }
    await db.delete(question).where(eq(question.eventId, eventId));
  });

  test('may use every field of a question up to its maximum', async () => {
    const options = Array.from({ length: 8 }, (_, index) => `${index}${'🎉'.repeat(79)}`);
    const longest = { type: 'choice', label: '🎉'.repeat(200), required: 'yes' };
    for (const [type, encode] of [
      [URLENCODED, urlencoded],
      [MULTIPART, multipart]
    ] as const) {
      const fields = { ...longest, id: crypto.randomUUID(), options: options.join('\r\n') };
      const path = `${invitation}/host/questions?/save`;
      expect((await send(path, encode(fields), type, { cookie: host })).status).toBe(303);
    }
    const stored = await db.select().from(question).where(eq(question.eventId, eventId));
    expect(stored).toHaveLength(2);
    for (const { label, options: given } of stored) {
      expect({ label, options: given }).toEqual({ label: longest.label, options });
    }
    await db.delete(question).where(eq(question.eventId, eventId));
  });

  test('may contain the longest list of guests, in every step', async () => {
    const line = `- ${Array(10)
      .fill(`${'🎉'.repeat(80)} (child)`)
      .join(' + ')}`;
    const list = Array(50).fill(line).join('\r\n');
    // A little too long, so that it has to come back.
    const more = `${list}\r\n${'🎉'.repeat(81)}`;
    for (const [type, encode] of [
      [URLENCODED, urlencoded],
      [MULTIPART, multipart]
    ] as const) {
      await db.delete(household);
      const fields = { key: crypto.randomUUID(), list };
      const path = `${invitation}/host/expected/add`;
      const wrong = await send(`${path}?/preview`, encode({ ...fields, list: more }), type, {
        cookie: host
      });
      expect(wrong.status).toBe(400);
      expect(wrong.body).toContain(`${'🎉'.repeat(81)}</textarea>`);
      const steps = ['preview', 'edit', 'save'].map((step) => `${path}?/${step}`);
      for (const [index, step] of steps.entries()) {
        const { status, duration } = await send(step, encode(fields), type, { cookie: host });
        expect({ step, status }).toEqual({ step, status: index === 2 ? 303 : 200 });
        expect(duration).toBeLessThan(SOON);
      }
      expect(await db.select().from(invitee)).toHaveLength(500);
    }
    await db.delete(household);
  });

  test('may use every field of an event up to its maximum, also when a text is twice too long', async () => {
    const day = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const longest = (texts: number) => ({
      ...{ title: '🎉'.repeat(120 * texts), host_name: '🎉'.repeat(80 * texts) },
      ...{ start_date: day, start_time: '18:00', time_zone: 'Europe/Zurich', locale: 'de-CH' },
      ...{ location: '🎉'.repeat(80 * texts), address: '🎉'.repeat(500 * texts) },
      ...{ description: '🎉'.repeat(4000 * texts), max_companions: '2', token: newToken() },
      ...{ highlight: '🎉'.repeat(6), theme: 'papiergarten', theme_variant: '3' },
      ...{
        rsvp_date: day,
        silence_means: 'open',
        allow_maybe: 'no',
        end_date: day,
        end_time: '23:00'
      }
    });
    for (const [type, encode] of [
      [URLENCODED, urlencoded],
      [MULTIPART, multipart]
    ] as const) {
      const created = await send('/new', encode(longest(1)), type);
      expect(created.status).toBe(303);
      const edit = (created.headers.location ?? '').replace('preview', 'edit');
      const cookie = String(created.headers['set-cookie']?.[0]).split(';')[0] ?? '';
      const answers = [
        await send('/new', encode(longest(2)), type),
        await send(edit, encode({ ...longest(2), of: 'draft' }), type, { cookie })
      ];
      for (const { status, body } of answers) {
        expect(status).toBe(400);
        for (const [length, end] of [
          ...([240, 160] as const).map((length) => [length, '"'] as const),
          ...([1000, 8000] as const).map((length) => [length, '</textarea>'] as const)
        ]) {
          expect(body.includes('🎉'.repeat(length) + end)).toBe(true);
        }
      }
      const changed = await send(edit, encode({ ...longest(1), of: 'draft' }), type, { cookie });
      expect(changed.status).toBe(303);
    }
  });

  test('returns the texts of an event with at most twice their maximum', async () => {
    const long = { title: 't', host_name: 'n', location: 'l', address: 'a', description: 'd' };
    const maxima = { title: 120, host_name: 80, location: 80, address: 500, description: 4000 };
    const far = Object.fromEntries(
      Object.entries(long).map(([name, letter]) => [name, letter.toUpperCase().repeat(20_000)])
    );
    const created = await send('/new', urlencoded({ ...eventFields(), token: newToken() }));
    const edit = (created.headers.location ?? '').replace('preview', 'edit');
    const cookie = String(created.headers['set-cookie']?.[0]).split(';')[0] ?? '';
    for (const [type, encode] of [
      [URLENCODED, urlencoded],
      [MULTIPART, multipart]
    ] as const) {
      const sent = { ...eventFields(), ...far, token: newToken(), of: 'draft' };
      for (const path of ['/new', edit]) {
        const { status, body } = await send(path, encode(sent), type, { cookie });
        expect(status).toBe(400);
        for (const [name, letter] of Object.entries(long)) {
          const longest = Math.max(
            ...[...body.matchAll(new RegExp(`${letter.toUpperCase()}{50,}`, 'g'))].map(
              ([text]) => text.length
            )
          );
          expect({ name, longest }).toEqual({
            name,
            longest: 2 * maxima[name as keyof typeof maxima]
          });
        }
      }
    }
  });

  test('gets a short answer when a value is far too long', async () => {
    const long = '<'.repeat(20_000);
    for (const path of [invitation, `${invitation}/reply`]) {
      const fields = { name: long, status: 'yes', note: long, id: guest.id, token: newToken() };
      const { status, body } = await send(path, multipart(fields), MULTIPART);
      expect(status).toBe(400);
      expect(body).toContain('500 characters at most');
      // Only a small part comes back: the page is hardly longer than for a value of one character.
      const short = await send(path, multipart({ ...fields, name: '', note: '<' }), MULTIPART);
      expect(short.status).toBe(400);
      expect(body.length - short.body.length).toBeLessThan(15_000);
    }
  });

  test('keeps a value that is a little too long', async () => {
    const note = `${'x'.repeat(600)} end`;
    const fields = { name: 'Ada', status: 'yes', note, token: newToken() };
    const { status, body } = await send(invitation, urlencoded(fields));
    expect(status).toBe(400);
    expect(body).toContain(`>${note}</textarea>`);
  });
});

test('long headers and addresses are answered soon', async () => {
  const long = 15_000;
  const answers = {
    language: { 'accept-language': 'x,'.repeat(long / 2) },
    cookies: { cookie: 'a=b;'.repeat(long / 4) }
  };
  for (const path of [...pages().slice(0, 1), '/', `${invitation}/__data.json`]) {
    for (const headers of Object.values(answers)) {
      const start = performance.now();
      expect((await request(port, { path, headers })).status).toBe(200);
      expect(performance.now() - start).toBeLessThan(SOON);
    }
    const start = performance.now();
    const { status, body } = await request(port, { path: `${path}?${'a&'.repeat(long / 2)}` });
    expect(status).toBe(200);
    expect(body.length).toBeLessThan(10 * long);
    expect(performance.now() - start).toBeLessThan(SOON);
  }
});
