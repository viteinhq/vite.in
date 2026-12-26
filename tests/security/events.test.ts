import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { MAX_RESPONSES } from '#lib/server/db/events.ts';
import { event } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { DUMP, usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';
import { listResponses, withStates } from '../response.ts';

// An assertion that fails prints its values. So none of them contains a token.

const DAY = 24 * 60 * 60 * 1000;
const ORIGIN = 'https://party.example';
const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let databaseUrl: string;
let pool: Pool;
let db: NodePgDatabase;

beforeAll(async () => {
  port = await freePort();
  const database = await postgres.createDatabase();
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: database, RETENTION_DAYS: '10' });
  await app.listening;
  databaseUrl = database;
  pool = new Pool({ connectionString: database });
  db = drizzle({ client: pool });
}, 180_000);

afterAll(async () => {
  await pool.end();
  await app.stop();
});

const get = (address: string, cookie = '') =>
  request(port, { path: address, headers: { 'accept-language': 'en', ...(cookie && { cookie }) } });
const post = async (
  address: string,
  fields: Record<string, string>,
  cookie = '',
  origin = ORIGIN
) =>
  submit(port, address, await withStates(db, address, fields), {
    ...{ origin, accept: 'text/html', 'accept-language': 'en' },
    ...(cookie && { cookie })
  });
const dateIn = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const fields = (values: Record<string, string> = {}) => ({
  title: 'Party',
  host_name: 'Lena',
  start_date: dateIn(7),
  start_time: '18:00',
  end_date: '',
  end_time: '',
  time_zone: 'Europe/Zurich',
  location: '',
  address: '',
  description: '',
  locale: 'en-GB',
  max_companions: '2',
  token: newToken(),
  ...values
});
const events = () => db.select().from(event);
const cookieOf = ({ headers }: Awaited<ReturnType<typeof request>>) =>
  String(headers['set-cookie']?.[0]).split(';')[0] ?? '';

/** Creates an event with its forms: a draft first, which is then published. */
const create = async (values: Record<string, string> = {}) => {
  const sent = fields(values);
  const draft = await post('/new', sent);
  const preview = draft.headers.location ?? '';
  const answer = await post(preview, {}, cookieOf(draft));
  const page = answer.headers.location ?? '';
  const address = page.replace(/\/host$/, '');
  const [stored] = await db
    .select()
    .from(event)
    .where(eq(event.publicId, address.slice('/e/'.length)));
  if (!stored) throw new Error('The event was not created');
  return { ...stored, address, token: sent.token, cookie: cookieOf(answer), answer };
};
const respond = async (address: string, values: Record<string, string> = {}) => {
  const token = newToken();
  const answer = await post(address, { token, name: 'Mia', status: 'yes', ...values });
  return { answer, token, cookie: cookieOf(answer) };
};

describe('creating an event', () => {
  test('publishes it and gives its rights to this visitor only', async () => {
    const { answer, address, token, cookie, ...stored } = await create({ location: 'Garden' });
    expect(answer.status).toBe(303);
    expect(stored).toMatchObject({
      ...{ title: 'Party', hostName: 'Lena', locationName: 'Garden', maxCompanions: 2 },
      ...{ status: 'published', locale: 'en-GB', timezone: 'Europe/Zurich', endsAt: null }
    });
    expect(stored.deleteAfter.getTime() - stored.startsAt.getTime()).toBe(10 * DAY);
    const [line = ''] = answer.headers['set-cookie'] ?? [];
    expect(line.startsWith(`host_token=${token}`)).toBe(true);
    for (const rule of [`Path=${address}`, 'HttpOnly', 'Secure', 'SameSite=Lax']) {
      expect(line.split('; ').includes(rule)).toBe(true);
    }
    expect((await get(`${address}/host`, cookie)).status).toBe(200);
    expect((await get(`${address}/host`)).status).toBe(404);
  });

  test('several times at once creates one event', async () => {
    const before = (await events()).length;
    const sent = fields();
    const answers = await Promise.all(Array.from({ length: 6 }, () => post('/new', sent)));
    expect(answers.map(({ status }) => status)).toEqual(Array(6).fill(303));
    expect(new Set(answers.map(({ headers }) => headers.location)).size).toBe(1);
    // Once it is published, the event stays what it was, also with other content.
    const preview = answers[0]?.headers.location ?? '';
    expect((await post(preview, {}, `host_token=${sent.token}`)).status).toBe(303);
    const again = await post('/new', { ...sent, title: 'Other' });
    expect(again.headers.location).toBe(preview.replace('/preview', ''));
    const after = await events();
    expect(after).toHaveLength(before + 1);
    expect(after.map(({ title }) => title)).not.toContain('Other');
  });

  test.each<[string, Record<string, string>, RegExp]>([
    ['no title', { title: ' \u200b' }, /Enter a title/],
    ['a long title', { title: 'x'.repeat(121) }, /120 characters/],
    ['a start in the past', { start_date: dateIn(-2) }, /must be in the future/],
    ['a start after two years', { start_date: '2999-01-01' }, /two years/],
    ['an end after 30 days', { end_date: dateIn(40), end_time: '10:00' }, /30 days/],
    ['an end before the start', { end_date: dateIn(6), end_time: '10:00' }, /before the start/],
    ['too many companions', { max_companions: '11' }, /10/],
    ['a long address', { address: 'x'.repeat(501) }, /500 characters/],
    ['a long description', { description: 'x'.repeat(4001) }, /4000 characters/],
    ['a language without translation', { locale: 'fr' }, /Choose a language/],
    ['an unknown time zone', { time_zone: "Mars/Base'--" }, /time zone/i]
  ])('with %s keeps the values and stores nothing', async (_, values, problem) => {
    const before = await events();
    const sent = fields({ location: 'Behind the <house>', ...values });
    const answer = await post('/new', sent);
    expect(answer.status).toBe(400);
    expect(answer.headers['set-cookie']).toBeUndefined();
    expect(answer.body).toMatch(/aria-invalid="true"/);
    expect(answer.body).toMatch(problem);
    expect(answer.body).toContain('value="Behind the &lt;house>"');
    expect(answer.body.includes(sent.token)).toBe(true);
    expect(await events()).toEqual(before);
  });

  test.each([
    ['a year behind', -365],
    ['a year ahead', 365]
  ])('compares the start with the clock of Postgres when the app is %s', async (_, days) => {
    const probe = new URL('../db/clock-probe.ts', import.meta.url);
    probe.searchParams.set('seconds', String(days * 24 * 60 * 60));
    const wrongPort = await freePort();
    const wrong = startApp(
      { ORIGIN, PORT: String(wrongPort), DATABASE_URL: databaseUrl, RETENTION_DAYS: '10' },
      probe
    );
    try {
      await wrong.listening;
      const send = async (start: number) => {
        const { status, body } = await submit(
          wrongPort,
          '/new',
          fields({ title: 'Wrong clock', start_date: dateIn(start) }),
          { origin: ORIGIN, accept: 'text/html', 'accept-language': 'en' }
        );
        return { status, problem: /must be in the future|two years ahead/.exec(body)?.[0] };
      };
      expect(await send(-2)).toEqual({ status: 400, problem: 'must be in the future' });
      expect(await send(2 * 365 + 10)).toEqual({ status: 400, problem: 'two years ahead' });
      expect(await send(7)).toEqual({ status: 303, problem: undefined });
      expect(await send(2 * 365 - 10)).toEqual({ status: 303, problem: undefined });
    } finally {
      await wrong.stop();
    }
  });

  test('needs a token of the form and the own address', async () => {
    const before = await events();
    for (const token of ['', 'short']) {
      expect((await post('/new', fields({ token }))).status).toBe(400);
    }
    for (const origin of ['https://evil.example', 'null']) {
      expect((await post('/new', fields(), '', origin)).status).toBe(403);
    }
    expect(await events()).toEqual(before);
  });

  test('with the token of a deleted or expired event gives no access', async () => {
    const { id, token } = await create();
    await db
      .update(event)
      .set({ deleteAfter: new Date(Date.now() - DAY) })
      .where(eq(event.id, id));
    const answer = await post('/new', fields({ token }));
    expect(answer.status).toBe(404);
    expect(answer.headers['set-cookie']).toBeUndefined();
  });

  test('is only visible to those who know the address', async () => {
    const { publicId } = await create({ title: 'Hidden title' });
    for (const page of ['/', `/new?form=${crypto.randomUUID()}`, '/deleted']) {
      const { status, body } = await get(page);
      expect(status).toBe(200);
      expect(body).not.toContain('Hidden title');
      expect(body).not.toContain(publicId);
    }
  });
});

describe('the design', () => {
  const designOf = ({ theme, themeVariant, highlight }: typeof event.$inferSelect) => ({
    ...{ theme, themeVariant, highlight }
  });
  const read = async (address: string) => {
    const [found] = await db
      .select()
      .from(event)
      .where(eq(event.publicId, address.slice('/e/'.length)));
    if (!found) throw new Error('The event is missing');
    return found;
  };
  const edit = (address: string, values: Record<string, string>, cookie: string) =>
    post(`${address}/host/edit`, { ...fields(), of: 'published', ...values }, cookie);

  const WRONG: Record<string, string>[] = [
    ...[
      '',
      'plain',
      'Plakat',
      'pla kat',
      'constructor',
      '__proto__',
      '"><script>',
      'x'.repeat(5000)
    ].map((theme) => ({ theme })),
    ...['', '0', '4', '-1', '1.0', '01', '1e0', '1 2', 'NaN', '9'.repeat(5000)].map((variant) => ({
      theme_variant: variant
    })),
    ...['1234567', 'x'.repeat(5000), `A${'\u0301'.repeat(100)}`, '👩🏽‍🎤'.repeat(6).repeat(3)].map(
      (highlight) => ({ highlight })
    )
  ];

  test('only takes known templates and colours, and a short highlight', async () => {
    const before = (await events()).length;
    const published = await create({ theme: 'briefkarte', theme_variant: '2', highlight: '40' });
    expect(designOf(published)).toEqual({ theme: 'briefkarte', themeVariant: 2, highlight: '40' });
    const stored = await read(published.address);
    for (const [index, values] of WRONG.entries()) {
      const name = `${index}: ${Object.keys(values).join()}`;
      const created = await post('/new', fields(values));
      expect({ name, status: created.status }).toEqual({ name, status: 400 });
      expect(created.body.includes('"><script>')).toBe(false);
      // Whatever was sent, the page shows a design that exists.
      expect(created.body).toContain('aria-invalid="true"');
      const edited = await edit(published.address, values, published.cookie);
      expect({ name, status: edited.status }).toEqual({ name, status: 400 });
    }
    expect((await events()).length).toBe(before + 1);
    expect(await read(published.address)).toEqual(stored);
  });

  test('counts and stores only the visible part of a highlight', async () => {
    const hidden = '\u200b'.repeat(5);
    const { address, cookie, ...stored } = await create({ highlight: `4${hidden}0\u2060` });
    expect(stored.highlight).toBe('40');
    const many = `40${'\u200b'.repeat(250)}`;
    expect((await edit(address, { highlight: many }, cookie)).status).toBe(303);
    expect((await read(address)).highlight).toBe('40');
    // What an emoji consists of stays.
    expect((await edit(address, { highlight: `👨‍👩‍👧${hidden}4️⃣` }, cookie)).status).toBe(303);
    expect((await read(address)).highlight).toBe('👨‍👩‍👧4️⃣');
    // Nothing but invisible characters is an empty field.
    expect((await edit(address, { highlight: hidden }, cookie)).status).toBe(303);
    expect((await read(address)).highlight).toBeNull();
  });

  test('shows a stored highlight only when a form would accept it', async () => {
    const { address } = await create({ highlight: '40' });
    const long = 'W'.repeat(100);
    await db
      .update(event)
      .set({ highlight: long })
      .where(eq(event.publicId, address.slice('/e/'.length)));
    const { status, body } = await get(address);
    expect(status).toBe(200);
    expect(body).not.toContain('WWWWWWW');
  });

  test('keeps a highlight as plain text on every page', async () => {
    for (const highlight of ['<b>x', '"\'&<>', '<!--', '{x}', '௵</te>']) {
      const { address, cookie, ...stored } = await create({ highlight });
      expect(stored.highlight).toBe(highlight);
      const escaped = highlight.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      const invitation = (await get(address)).body;
      expect(invitation).toContain(escaped);
      if (highlight !== escaped) expect(invitation).not.toContain(`>${highlight}<`);
      expect(invitation).not.toContain('௵<');
      const form = (await get(`${address}/host/edit`, cookie)).body;
      expect(form).toContain(`value="${escaped.replaceAll('"', '&quot;')}"`);
    }
  });

  test('is optional: a new event gets the first one, an existing event keeps its own', async () => {
    expect(designOf(await create())).toEqual({
      ...{ theme: 'plakat', themeVariant: 1, highlight: null }
    });
    const chosen = { theme: 'papiergarten', theme_variant: '3', highlight: 'JA!' };
    const { address, cookie } = await create(chosen);
    expect((await edit(address, { title: 'Other' }, cookie)).status).toBe(303);
    const kept = await read(address);
    expect(kept.title).toBe('Other');
    expect(designOf(kept)).toEqual({ theme: 'papiergarten', themeVariant: 3, highlight: 'JA!' });
    // An empty field removes the highlight, unlike one that is missing.
    expect((await edit(address, { highlight: '  ' }, cookie)).status).toBe(303);
    expect((await read(address)).highlight).toBeNull();
  });

  test('is only changed by the host of this event', async () => {
    const own = await create({ theme: 'briefkarte', theme_variant: '2', highlight: '40' });
    const other = await create();
    const before = await read(own.address);
    const values = { theme: 'papiergarten', theme_variant: '3', highlight: 'X' };
    const foreign = [
      ...['', other.cookie, (await respond(own.address)).cookie],
      other.cookie.replace('host_token', 'guest_token')
    ];
    for (const [index, cookie] of foreign.entries()) {
      const answer = await edit(own.address, values, cookie);
      expect({ index, status: answer.status }).toEqual({ index, status: 404 });
    }
    const elsewhere = await post(
      ...([`${own.address}/host/edit`, { ...fields(values), of: 'published' }] as const),
      ...([own.cookie, 'https://other.example'] as const)
    );
    expect(elsewhere.status).toBe(403);
    expect(await read(own.address)).toEqual(before);
  });
});

describe('who comes', () => {
  test('is checked on the server, for new and changed responses', async () => {
    const { id, address } = await create({ max_companions: '2' });
    const many = { companion_adults: '2', companion_children: '1' };
    const rejected = await respond(address, many);
    expect(rejected.answer.status).toBe(400);
    expect(rejected.answer.body).toContain('2 in total at most');
    expect(await listResponses(db, id)).toEqual([]);

    const guest = await respond(address, { ...many, companion_children: '0' });
    expect(guest.answer.status).toBe(303);
    const page = await get(`${address}/reply`, guest.cookie);
    const own = /name="id" value="([^"]*)"/.exec(page.body)?.[1] ?? '';
    const change = { id: own, name: 'Mia', status: 'maybe', ...many };
    expect((await post(`${address}/reply`, change, guest.cookie)).status).toBe(400);
    expect(await listResponses(db, id)).toMatchObject([{ status: 'yes', companionAdults: 2 }]);
  });

  test('a full event explains itself, and its guests still change their responses', async () => {
    const { id, address } = await create();
    const guest = await respond(address);
    await pool.query(
      `insert into response (event_id, guest_name, status, edit_token_hash)
       select $1, 'Guest', 'yes', gen_random_uuid() from generate_series(1, $2::int)`,
      [id, MAX_RESPONSES - 1]
    );
    const late = await respond(address, { name: 'Late' });
    expect(late.answer.status).toBe(409);
    expect(late.answer.body).toContain('takes no more responses');
    expect(late.answer.headers['set-cookie']).toBeUndefined();
    const again = { token: guest.token, name: 'Mia', status: 'yes' };
    expect((await post(address, again)).status).toBe(303);
    const page = await get(`${address}/reply`, guest.cookie);
    const own = /name="id" value="([^"]*)"/.exec(page.body)?.[1] ?? '';
    const change = { id: own, name: 'Mia', status: 'no' };
    expect((await post(`${address}/reply`, change, guest.cookie)).status).toBe(303);
    expect(await listResponses(db, id)).toHaveLength(MAX_RESPONSES);
  });
});

test('the link to respond for somebody else is only there while the event takes responses', async () => {
  const [full, closed] = [await create(), await create()];
  for (const { id, address } of [full, closed]) {
    const guest = await respond(address);
    const offers = async () => {
      const { status, body } = await get(`${address}/reply`, guest.cookie);
      expect(status).toBe(200);
      return body.includes(`href="${address}"`) || /Respond for somebody else/.test(body);
    };
    expect(await offers()).toBe(true);
    await (id === full.id
      ? pool.query(
          `insert into response (event_id, guest_name, status, edit_token_hash)
           select $1, 'Guest', 'yes', gen_random_uuid() from generate_series(1, $2::int)`,
          [id, MAX_RESPONSES - 1]
        )
      : pool.query("update event set starts_at = now() - interval '1 hour' where id = $1", [id]));
    expect(await offers()).toBe(false);
  }
});

describe('deleting an event', () => {
  const exists = async (id: string) =>
    (await db.select().from(event).where(eq(event.id, id))).length === 1;

  test('asks first, and needs a form of its host', async () => {
    const [a, b] = [await create({ title: 'Garden party' }), await create()];
    const guest = await respond(a.address);
    const remove = `${a.address}/host/delete`;
    const asked = await get(remove, a.cookie);
    expect(asked.status).toBe(200);
    expect(asked.body).toMatch(/Garden party[\s\S]*1 response[\s\S]*not notified/);

    // Neither nobody, nor another host, nor a guest, nor a wrong or foreign form.
    for (const cookie of ['', b.cookie, guest.cookie, `host_token=${guest.token}`]) {
      const visit = await get(remove, cookie);
      expect(visit.status).toBe(404);
      expect(visit.body).not.toContain('Garden party');
      expect((await post(remove, {}, cookie)).status).toBe(404);
    }
    for (const origin of ['https://evil.example', 'null']) {
      expect((await post(remove, {}, a.cookie, origin)).status).toBe(403);
    }
    for (const method of ['GET', 'HEAD', 'DELETE', 'PUT', 'PATCH']) {
      await request(port, { method, path: remove, headers: { cookie: a.cookie, origin: ORIGIN } });
    }
    expect(await exists(a.id)).toBe(true);
    expect(await exists(b.id)).toBe(true);
  });

  test('takes everything with it, and every link leads to the usual page', async () => {
    const names = { title: 'Vanishing title', host_name: 'Vanishing host', location: 'Vanishing' };
    const [gone, kept] = [await create(names), await create({ title: 'Kept title' })];
    const guest = await respond(gone.address, {
      ...{ name: 'Vanishing guest', note: 'Vanishing note', companion_adults: '2' }
    });
    const answer = await post(`${gone.address}/host/delete`, {}, gone.cookie);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe('/deleted');
    // Only the cookie of this event ends.
    const [line = '', ...others] = answer.headers['set-cookie'] ?? [];
    expect(others).toEqual([]);
    expect(line).toMatch(/^host_token=;/);
    expect(line).toContain('Max-Age=0');
    expect(line.split('; ')).toContain(`Path=${gone.address}`);

    const both = `${gone.cookie}; ${guest.cookie}`;
    const unknown = (await get('/h/unknown')).body.replace(/nonce="[^"]+"/g, '');
    for (const page of [
      ...[gone.address, `${gone.address}/host`, `${gone.address}/host/delete`],
      ...[`${gone.address}/reply`, `/h/${gone.token}`, `/r/${guest.token}`]
    ]) {
      const { status, body } = await get(page, both);
      expect(status).toBe(404);
      const main = /<main[\s\S]*<\/main>/;
      expect(main.exec(body)?.[0] === main.exec(unknown)?.[0]).toBe(true);
    }
    expect((await post(`${gone.address}/host/delete`, {}, gone.cookie)).status).toBe(404);
    expect((await post(gone.address, { token: newToken(), name: 'A', status: 'yes' })).status).toBe(
      404
    );

    const { rows } = await pool.query<{ name: string; content: string }>(DUMP);
    expect(rows.map(({ name }) => name)).toContain('public.response');
    expect(rows.some(({ content }) => content.includes('Kept title'))).toBe(true);
    expect(rows.filter(({ content }) => content.includes('Vanishing'))).toEqual([]);
    expect(await exists(kept.id)).toBe(true);
    expect((await get(`${kept.address}/host`, kept.cookie)).status).toBe(200);
  });

  test('twice at once deletes once', async () => {
    const { address, cookie } = await create();
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => post(`${address}/host/delete`, {}, cookie))
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([303, 404, 404, 404]);
  });
});

test('the log names neither people nor events nor links', async () => {
  const names = { title: 'Unlogged title', host_name: 'Unlogged host' };
  const { address, token, cookie } = await create(names);
  const guest = await respond(address, { name: 'Unlogged guest', note: 'Unlogged note' });
  await get(`/h/${token}`);
  await get(`/r/${guest.token}`);
  await post(`${address}/host/delete`, {}, cookie);
  await post(`${address}/host/delete`, {}, cookie);
  const output = app.output();
  expect(output).toContain('Listening on');
  expect(output).not.toMatch(/Unlogged|Unexpected error/);
  for (const secret of [token, guest.token]) expect(output.includes(secret)).toBe(false);
});
