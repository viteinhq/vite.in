import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PROJECT_URL } from '#lib/brand.ts';
import { event } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';
import { withStates } from '../response.ts';

// An assertion that fails prints its values. So none of them contains a token.

const DAY = 24 * 60 * 60 * 1000;
const ORIGIN = 'https://party.example';
const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let pool: Pool;
let db: NodePgDatabase;

beforeAll(async () => {
  port = await freePort();
  const database = await postgres.createDatabase();
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: database });
  await app.listening;
  pool = new Pool({ connectionString: database });
  db = drizzle({ client: pool });
}, 180_000);

afterAll(async () => {
  await pool.end();
  await app.stop();
});

type Answer = Awaited<ReturnType<typeof request>>;

const get = (path: string, cookie = '') =>
  request(port, { path, headers: { 'accept-language': 'en', ...(cookie && { cookie }) } });
const post = async (path: string, fields: Record<string, string>, cookie = '', origin = ORIGIN) =>
  submit(port, path, await withStates(db, path, fields), {
    ...{ origin, accept: 'text/html', 'accept-language': 'en' },
    ...(cookie && { cookie })
  });
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const fields = (values: Record<string, string> = {}) => ({
  ...{ title: 'Party', host_name: 'Lena', start_date: dateIn(7), start_time: '18:00' },
  ...{ time_zone: 'Europe/Zurich', locale: 'en-GB', max_companions: '2', ...values }
});
/** The cookies of an answer, by name, with their rules. */
const cookiesOf = ({ headers }: Answer) =>
  new Map(headers['set-cookie']?.map((line) => [line.split('=')[0] ?? '', line.split('; ')]));
const hostCookie = (answer: Answer) => cookiesOf(answer).get('host_token')?.[0] ?? '';
const read = async (address: string) => {
  const [found] = await db
    .select()
    .from(event)
    .where(eq(event.publicId, address.slice('/e/'.length)));
  if (!found) throw new Error('The event is missing');
  return found;
};
const create = async (values: Record<string, string> = {}, path = '/new') => {
  const token = newToken();
  const answer = await post(path, { ...fields(values), token });
  const address = (answer.headers.location ?? '').replace('/host/preview', '');
  return { answer, address, token, cookie: hostCookie(answer) };
};
const publish = ({ address, cookie }: { address: string; cookie: string }) =>
  post(`${address}/host/preview`, {}, cookie);
const startNow = (address: string) =>
  db
    .update(event)
    .set({ startsAt: sql`now() - interval '1 second'` })
    .where(eq(event.publicId, address.slice('/e/'.length)));

describe('a new form', () => {
  test('stores a draft and leads its host to the preview, from every address', async () => {
    const { answer, address, token, cookie } = await create();
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(`${address}/host/preview`);
    expect(cookiesOf(answer).get('host_token')).toContain(`Path=${address}`);
    const stored = await read(address);
    expect(stored.status).toBe('draft');
    expect((stored.deleteAfter.getTime() - Date.now()) / DAY).toBeCloseTo(14, 1);

    for (const page of [address, `${address}/host`]) {
      const visit = await get(page, cookie);
      expect(visit.status).toBe(303);
      expect(visit.headers.location).toBe(`${address}/host/preview`);
    }
    const link = await get(`/h/${token}`);
    expect(link.headers.location).toBe(`${address}/host`);
    const preview = await get(`${address}/host/preview`, cookie);
    expect(preview.status).toBe(200);
    expect(preview.body.includes(`${ORIGIN}/h/${token}`)).toBe(true);
    const until = new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'full',
      timeZone: 'Europe/Zurich'
    }).format(stored.deleteAfter);
    expect(preview.body).toContain(`deleted on ${until}`);
  });

  test('gets an ID of its own, which leads back to its draft in this browser only', async () => {
    const first = await get('/new');
    expect(first.status).toBe(303);
    const form = first.headers.location ?? '';
    expect(form).toMatch(/^\/new\?form=[\da-f-]{36}$/);
    expect((await get('/new')).headers.location).not.toBe(form);
    expect(first.headers['set-cookie']).toBeUndefined();

    const draft = await create({}, form);
    const [value = '', ...rules] = cookiesOf(draft.answer).get('draft_form') ?? [];
    // Ends with the browser, and is only sent to the page of the form.
    expect(rules.sort()).toEqual(['HttpOnly', 'Path=/new', 'SameSite=Lax', 'Secure']);
    const back = await get(form, value);
    expect(back.status).toBe(303);
    expect(back.headers.location).toBe(`${draft.address}/host/edit`);
    expect(hostCookie(back).includes(draft.token)).toBe(true);
    expect(back.headers['cache-control']).toBe('no-store');

    const other = `/new?form=${crypto.randomUUID()}`;
    for (const [page, cookie] of [
      [form, ''],
      [other, value],
      [form, `draft_form=${form.slice('/new?form='.length)}.${newToken()}`],
      [form, `draft_form=${form.slice('/new?form='.length)}`]
    ] as const) {
      const visit = await get(page, cookie);
      expect(visit.status).toBe(200);
      expect(visit.headers['set-cookie']).toBeUndefined();
      expect(visit.body.includes(draft.token)).toBe(false);
    }
    expect((await get('/new?form=x', value)).headers.location).toMatch(
      /^\/new\?form=[\da-f-]{36}$/
    );

    await publish(draft);
    expect((await get(form, value)).headers.location).toBe(`${draft.address}/host`);
    await post(`${draft.address}/host/delete`, {}, draft.cookie);
    expect((await get(form, value)).status).toBe(200);
  });

  test('leads back to each of the last five drafts, in any order', async () => {
    let cookie = '';
    const drafts: { form: string; address: string; cookie: string }[] = [];
    for (let index = 0; index < 6; index++) {
      const form = `/new?form=${crypto.randomUUID()}`;
      const token = newToken();
      const answer = await post(form, { ...fields({ title: `Party ${index}` }), token }, cookie);
      const address = (answer.headers.location ?? '').replace('/host/preview', '');
      cookie = cookiesOf(answer).get('draft_form')?.[0] ?? '';
      drafts.push({ form, address, cookie: hostCookie(answer) });
    }
    const [oldest, second, ...others] = drafts;
    if (!oldest || !second) throw new Error('The drafts are missing');
    expect((await get(oldest.form, cookie)).status).toBe(200);
    for (const { form, address } of [second, ...others]) {
      expect((await get(form, cookie)).headers.location).toBe(`${address}/host/edit`);
    }
    await publish(second);
    expect((await get(second.form, cookie)).headers.location).toBe(`${second.address}/host`);
    // The same draft again needs no more room, and pushes no other one out.
    const size = cookie.length;
    expect(size).toBeLessThan(450);
    const last = others.at(-1);
    const token = last?.cookie.split('=')[1]?.split('.')[0] ?? '';
    const again = await post(last?.form ?? '', { ...fields(), token }, cookie);
    cookie = cookiesOf(again).get('draft_form')?.[0] ?? '';
    expect(cookie.length).toBe(size);
    expect((await get(second.form, cookie)).headers.location).toBe(`${second.address}/host`);
  });

  test('ignores what is wrong in the cookie, and keeps it short', async () => {
    const form = `/new?form=${crypto.randomUUID()}`;
    const id = form.slice('/new?form='.length);
    const { answer, address, token } = await create({}, form);
    const good = cookiesOf(answer).get('draft_form')?.[0]?.slice('draft_form='.length) ?? '';
    const other = `${crypto.randomUUID()}.${newToken()}`;
    const visit = async (value: string) => {
      const found = await get(form, `draft_form=${value}`);
      return found.headers.location ?? found.status;
    };
    // Entries that belong to somebody else or to nothing do not hide the right one.
    for (const value of [`x~${good}`, `~~${good}~`, `${other}~${good}`, `${id}.short~${good}`]) {
      expect((await visit(value)) === `${address}/host/edit`).toBe(true);
    }
    for (const value of [
      ...['', '~', '.', `${id}.`, `.${token}`, `${id}.${token}.more`, `${id}${token}`],
      ...[`${id}.${newToken()}`, '%00', '%', `${other}~`.repeat(80) + good, 'x'.repeat(8_000)]
    ]) {
      expect(await visit(value)).toBe(200);
      const sent = { ...fields(), token: newToken() };
      const next = await post(form, sent, `draft_form=${value}`);
      expect(next.status).toBe(303);
      expect((cookiesOf(next).get('draft_form')?.[0] ?? '').length).toBeLessThan(450);
      expect((await visit(value)) === 200).toBe(true);
    }
    // Only entries with an ID are kept, whatever else belongs to them.
    const long = 'f'.repeat(4_000);
    const sent = { ...fields(), token: newToken() };
    const next = await post(form, sent, `draft_form=${long}.${newToken()}~${other}`);
    const kept = cookiesOf(next).get('draft_form')?.[0] ?? '';
    expect(kept.includes(long)).toBe(false);
    expect(kept.length).toBeLessThan(450);
    expect(kept.endsWith(`~${other}`)).toBe(true);
    expect(app.output()).not.toContain('Unexpected error');
  });

  test('that is open twice stores two drafts, and leads back to the last one', async () => {
    const form = `/new?form=${crypto.randomUUID()}`;
    const first = await create({ title: 'First' }, form);
    const cookie = cookiesOf(first.answer).get('draft_form')?.[0] ?? '';
    const second = await post(form, { ...fields({ title: 'Second' }), token: newToken() }, cookie);
    const address = (second.headers.location ?? '').replace('/host/preview', '');
    expect(address).not.toBe(first.address);
    expect((await read(first.address)).title).toBe('First');
    expect((await read(address)).title).toBe('Second');
    const now = cookiesOf(second).get('draft_form')?.[0] ?? '';
    expect((await get(form, now)).headers.location).toBe(`${address}/host/edit`);
  });

  test('that arrives again changes the draft, and never an event that is published', async () => {
    const draft = await create();
    const again = await post('/new', { ...fields({ title: 'Garden party' }), token: draft.token });
    expect(again.headers.location).toBe(`${draft.address}/host/preview`);
    expect((await read(draft.address)).title).toBe('Garden party');
    // One with a problem changes nothing, and still belongs to the same draft.
    const wrong = await post('/new', { ...fields({ title: '' }), token: draft.token });
    expect(wrong.status).toBe(400);
    expect(wrong.body.includes(draft.token)).toBe(true);

    await publish(draft);
    const before = await read(draft.address);
    for (const title of ['Other', '']) {
      const old = await post('/new', { ...fields({ title }), token: draft.token });
      expect(old.status).toBe(303);
      expect(old.headers.location).toBe(`${draft.address}/host`);
    }
    expect(await read(draft.address)).toEqual(before);
  });
});

test('only the host can open, change or publish a draft', async () => {
  const [draft, other] = [await create({ title: 'Secret title' }), await create()];
  const before = await read(draft.address);
  const change = { ...fields({ title: 'Eve' }), of: 'draft' };
  for (const cookie of ['', other.cookie, `response_token=${draft.token}`]) {
    for (const page of ['preview', 'edit']) {
      const visit = await get(`${draft.address}/host/${page}`, cookie);
      expect(visit.status).toBe(404);
      expect(visit.body).not.toContain('Secret title');
      expect((await post(`${draft.address}/host/${page}`, change, cookie)).status).toBe(404);
    }
    const sent = { token: newToken(), name: 'Eve', status: 'yes' };
    expect((await post(draft.address, sent, cookie)).status).toBe(404);
  }
  // Not even the host can respond to it.
  const own = { token: newToken(), name: 'Lena', status: 'yes' };
  expect((await post(draft.address, own, draft.cookie)).status).toBe(404);
  for (const origin of ['https://evil.example', 'null']) {
    for (const page of ['preview', 'edit']) {
      const { status } = await post(`${draft.address}/host/${page}`, change, draft.cookie, origin);
      expect(status).toBe(403);
    }
  }
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH']) {
    for (const page of ['', '/host', '/host/preview', '/host/edit?of=draft&title=Eve']) {
      const headers = { cookie: draft.cookie, origin: ORIGIN };
      await request(port, { method, path: draft.address + page, headers });
    }
  }
  expect(await read(draft.address)).toEqual(before);
});

describe('publishing', () => {
  test('leads to the page of the host, and twice changes nothing', async () => {
    const draft = await create();
    const answers = await Promise.all(Array.from({ length: 4 }, () => publish(draft)));
    const published = await read(draft.address);
    answers.push(await publish(draft));
    for (const { status, headers } of answers) {
      expect(status).toBe(303);
      expect(headers.location).toBe(`${draft.address}/host`);
    }
    expect(await read(draft.address)).toEqual(published);
    expect(published.status).toBe('published');
    // The cookie lasts as long as the event now does, at any time of the day.
    const { startsAt, deleteAfter } = published;
    expect((deleteAfter.getTime() - startsAt.getTime()) / DAY).toBeCloseTo(30, 1);
    const seconds = /Max-Age=(\d+)/.exec(answers[0]?.headers['set-cookie']?.[0] ?? '')?.[1];
    expect(Number(seconds) / (DAY / 1000)).toBeCloseTo(
      (deleteAfter.getTime() - Date.now()) / DAY,
      2
    );
    expect((await get(draft.address)).status).toBe(200);
    // The preview is only for drafts.
    const { headers } = await get(`${draft.address}/host/preview`, draft.cookie);
    expect(headers.location).toBe(`${draft.address}/host`);
  });

  test('explains itself when the start has passed, and stays possible later', async () => {
    const draft = await create();
    await startNow(draft.address);
    const past = await publish(draft);
    expect(past.status).toBe(400);
    expect(past.body).toContain('The start is no longer in the future.');
    expect((await read(draft.address)).status).toBe('draft');
    const change = { ...fields(), of: 'draft' };
    expect((await post(`${draft.address}/host/edit`, change, draft.cookie)).status).toBe(303);
    expect((await publish(draft)).status).toBe(303);
    expect((await read(draft.address)).status).toBe('published');
  });
});

describe('editing', () => {
  const edit = (
    { address, cookie }: { address: string; cookie: string },
    values: Record<string, string>
  ) => post(`${address}/host/edit`, { ...fields(), of: 'published', ...values }, cookie);

  test('changes every field of a published event until it starts', async () => {
    const published = await create();
    await publish(published);
    const values = {
      ...{ title: 'Garden party', host_name: 'Amir', start_date: dateIn(9), start_time: '19:30' },
      ...{ end_date: dateIn(10), end_time: '02:00', location: 'Garden', address: 'Street 1' },
      ...{ description: 'Cake', time_zone: 'Europe/London', locale: 'de-CH', max_companions: '4' }
    };
    const answer = await edit(published, values);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(`${published.address}/host`);
    expect(await read(published.address)).toMatchObject({
      ...{ title: 'Garden party', hostName: 'Amir', locationName: 'Garden', address: 'Street 1' },
      ...{ description: 'Cake', timezone: 'Europe/London', locale: 'de-CH', maxCompanions: 4 },
      status: 'published'
    });
    const { body } = await get(published.address);
    expect(body).toContain('<html lang="de-CH">');
    expect(body).toContain('Garden party');
    expect((await get(`${published.address}/host`, published.cookie)).body).toContain(
      '/host/edit"'
    );

    await startNow(published.address);
    const before = await read(published.address);
    for (const title of ['Too late', '']) {
      const late = await edit(published, { title });
      expect(late.status).toBe(409);
      expect(late.body).toContain('can no longer be edited');
    }
    expect(await read(published.address)).toEqual(before);
    const page = await get(`${published.address}/host/edit`, published.cookie);
    expect(page.body).toContain('can no longer be edited');
    expect(page.body).not.toContain('name="title"');
    const host = await get(`${published.address}/host`, published.cookie);
    expect(host.body).not.toContain('/host/edit"');
  });

  test('with an old form for the draft changes no published event', async () => {
    const draft = await create();
    await publish(draft);
    const before = await read(draft.address);
    for (const title of ['Other', '']) {
      const old = await edit(draft, { of: 'draft', title });
      expect(old.status).toBe(303);
      expect(old.headers.location).toBe(`${draft.address}/host`);
    }
    for (const of of ['', 'cancelled']) expect((await edit(draft, { of })).status).toBe(400);
    expect(await read(draft.address)).toEqual(before);
  });

  test('keeps every value when one of them has a problem, and changes nothing', async () => {
    const published = await create();
    await publish(published);
    const before = await read(published.address);
    const answer = await edit(published, {
      ...{ title: 'x'.repeat(121), description: 'My <b>text\n\nhttps://party.example' },
      ...{ address: 'My "address"', location: 'My place' }
    });
    expect(answer.status).toBe(400);
    expect(answer.body).toContain('120 characters');
    expect(answer.body).toContain(`value="${'x'.repeat(121)}"`);
    expect(answer.body).toContain('My &lt;b>text\n\nhttps://party.example</textarea>');
    expect(answer.body).toContain('My "address"</textarea>');
    expect(answer.body).toContain('value="My place"');
    expect(answer.headers['set-cookie']).toBeUndefined();
    expect(await read(published.address)).toEqual(before);
  });
});

test('a description and an address appear as plain text, and no other address is a link', async () => {
  const code = '<script>alert(1)</script>';
  const text = `${code}\n\nMore: https://phishing.example/a?b=c&d`;
  const draft = await create({ description: text, address: `Street 1\n${code}` });
  const pages = [await get(`${draft.address}/host/preview`, draft.cookie)];
  await publish(draft);
  pages.push(await get(draft.address));
  for (const { status, body } of pages) {
    expect(status).toBe(200);
    expect(body).not.toContain(code);
    expect(body).toContain(
      '&lt;script>alert(1)&lt;/script>\n\nMore: https://phishing.example/a?b=c&amp;d'
    );
    const outside = [...body.matchAll(/<a [^>]*href="(https?:[^"]*)"[^>]*>/g)]
      .map(([tag, href = '']) => ({ tag, url: new URL(href.replaceAll('&amp;', '&')) }))
      .filter(({ url }) => url.origin !== ORIGIN);
    // Two maps, and at the end the project itself.
    expect(outside.map(({ url }) => url.host)).toEqual([
      ...['www.google.com', 'www.openstreetmap.org', 'github.com']
    ]);
    expect(outside.pop()?.url.href).toBe(PROJECT_URL);
    for (const { tag, url } of outside) {
      expect(tag).toContain('rel="noreferrer"');
      expect(url.searchParams.get('query')).toBe(`Street 1, ${code}`);
      expect(url.href).not.toContain(draft.address);
    }
    expect(body).not.toContain('href="https://phishing.example');
  }
});

test('the log names neither drafts nor their links', () => {
  expect(app.output()).toContain('Listening on');
  expect(app.output()).not.toMatch(/Party|Secret|Unexpected error/);
});
