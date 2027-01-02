import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { NewEvent } from '#lib/server/db/events.ts';
import { createEventWithHostLink, revokeHostLink } from '#lib/server/db/host-links.ts';
import { event, hostLink, response } from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';
import { newResponseInput, respondTo, withStates } from '../response.ts';

// An assertion that fails prints its values. So none of them contains a token.

const DAY = 24 * 60 * 60;
const inDays = (days: number) => new Date(Date.now() + days * DAY * 1000);

const ORIGIN = 'https://party.example';
const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let database: string;
let pool: Pool;
let db: NodePgDatabase;

beforeAll(async () => {
  port = await freePort();
  database = await postgres.createDatabase();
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

const HOST = 'host_token';
const GUEST = 'response_token';

/** Reads the cookies of an answer, by name. The value is only the token, without the times. */
const cookiesOf = ({ headers }: Answer) =>
  new Map(
    headers['set-cookie']?.map((line) => {
      const [pair = '', ...rules] = line.split('; ');
      const [name = '', value = ''] = pair.split('=');
      return [
        name,
        {
          value: value.split('.')[0],
          rules: rules.filter((rule) => !rule.startsWith('Max-Age=')),
          line
        }
      ];
    })
  );
const maxAge = (answer: Answer, name: string) =>
  Number(/Max-Age=(\d+)/.exec(cookiesOf(answer).get(name)?.line ?? '')?.[1]);

const get = (address: string, cookie = '', headers: Record<string, string> = {}, on = port) =>
  request(on, { path: address, headers: { ...headers, ...(cookie && { cookie }) } });
const post = async (address: string, fields: Record<string, string>, cookie = '') =>
  submit(port, address, await withStates(db, address, fields), {
    origin: ORIGIN,
    accept: 'text/html',
    ...(cookie && { cookie })
  });

const newEvent = async (values: Partial<NewEvent> = {}) => {
  const token = newToken();
  const created = await createEventWithHostLink(
    db,
    {
      title: 'Party',
      theme: 'plain',
      locale: 'en',
      startsAt: inDays(7),
      timezone: 'Europe/Zurich',
      hostName: 'Kim',
      status: 'published',
      ...values
    },
    token,
    30
  );
  if (!created) throw new Error('The event was not created');
  const { id, publicId } = created;
  return { id, address: `/e/${publicId}`, publicId, token, cookie: `${HOST}=${token}` };
};
const newResponse = async (publicId: string, guestName = 'Ada', note: string | null = null) => {
  const token = newToken();
  const created = await respondTo(db, publicId, token, newResponseInput({ guestName, note }));
  if (typeof created !== 'object') throw new Error('The response was not created');
  return { id: created.id, token, cookie: `${GUEST}=${token}` };
};
const changeEvent = (id: string, values: Partial<typeof event.$inferInsert>) =>
  db.update(event).set(values).where(eq(event.id, id));
const namesOf = async (eventId: string) =>
  (await db.select().from(response).where(eq(response.eventId, eventId)))
    .map(({ guestName }) => guestName)
    .sort();
/** Everything the database contains, as text. */
const dump = async () => {
  const { rows } = await pool.query<{ content: string }>(
    `select query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text as content
     from information_schema.tables where table_schema in ('public', 'drizzle')`
  );
  return rows.map(({ content }) => content).join('\n');
};
/** The page without what differs between two requests for the same page. */
const contentOf = ({ status, body }: Answer, address: string) => ({
  status,
  body: body.replaceAll(address, 'ADDRESS').replace(/nonce="[^"]+"/g, 'nonce')
});

describe('opening a secret link', () => {
  test.each(['host', 'guest'])(
    'of a %s sets a protected cookie and hides the token',
    async (who) => {
      const { address, publicId, token: hostToken } = await newEvent();
      const [prefix, name, token, page] =
        who === 'host'
          ? ['h', HOST, hostToken, 'host']
          : ['r', GUEST, (await newResponse(publicId)).token, 'reply'];
      const answer = await get(`/${prefix}/${token}`);
      expect(answer.status).toBe(303);
      expect(answer.headers.location === `${address}/${page}`).toBe(true);
      expect(answer.body.includes(token)).toBe(false);
      expect(answer.body).not.toContain('Party');

      const cookies = cookiesOf(answer);
      expect([...cookies.keys()]).toEqual([name]);
      expect(cookies.get(name)?.value === token).toBe(true);
      expect(cookies.get(name)?.rules.sort()).toEqual(
        ['HttpOnly', 'SameSite=Lax', 'Secure', `Path=${address}`].sort()
      );
      // The event starts in seven days, and its data stays for another 30.
      expect(maxAge(answer, name) / DAY).toBeCloseTo(37, 1);

      const opened = await get(`${address}/${page}`, `${name}=${token}`);
      expect(opened.status).toBe(200);
      // Only the page itself shows the link, so that its owner can keep it.
      expect(opened.body.includes(`${ORIGIN}/${prefix}/${token}`)).toBe(true);
    }
  );

  test('without https sets a cookie that browsers also send without it', async () => {
    const { token } = await newEvent();
    const httpPort = await freePort();
    const http = startApp({
      ORIGIN: 'http://party.example',
      PORT: String(httpPort),
      DATABASE_URL: database
    });
    try {
      await http.listening;
      const cookie = cookiesOf(await get(`/h/${token}`, '', {}, httpPort)).get(HOST);
      expect(cookie?.rules).toContain('HttpOnly');
      expect(cookie?.rules).not.toContain('Secure');

      // The same for the cookie that removes it.
      const { address, publicId, cookie: host } = await newEvent();
      const guest = await newResponse(publicId);
      for (const [page, sent, name] of [
        ['reply', guest.cookie, GUEST],
        ['host', host, HOST]
      ] as const) {
        const answer = await submit(
          ...([httpPort, `${address}/${page}/delete`, { id: guest.id }] as const),
          { origin: 'http://party.example', accept: 'text/html', cookie: sent }
        );
        expect(answer.status).toBe(303);
        const removed = cookiesOf(answer).get(name);
        expect(removed?.value).toBe('');
        expect(removed?.line).toContain('Max-Age=0');
        expect(removed?.rules).toEqual(expect.arrayContaining(['HttpOnly', 'SameSite=Lax']));
        expect(removed?.rules).not.toContain('Secure');
      }
    } finally {
      await http.stop();
    }
  });

  test('keeps the cookie for 400 days at most', async () => {
    const { id, token } = await newEvent();
    await changeEvent(id, { deleteAfter: inDays(700) });
    expect(maxAge(await get(`/h/${token}`), HOST)).toBe(400 * DAY);
  });

  /** The times in a cookie that was set and ends so many hours from now. */
  const times = (set: number, end: number) =>
    [set, end].map((hours) => Math.floor(Date.now() / 1000) + hours * 60 * 60).join('.');

  test('a visit renews the cookies when they are old, so they follow a postponed event', async () => {
    const { id, address, publicId, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    await changeEvent(id, { deleteAfter: inDays(100) });
    const pages = [
      ['', [GUEST, HOST]],
      ['/host', [HOST]],
      ['/reply', [GUEST]]
    ] as const;
    const visit = (page: string, end: string) =>
      get(address + page, `${cookie}${end}; ${guest.cookie}${end}`);
    for (const [page, names] of pages) {
      for (const end of [
        // A day old, about to end, or the event is deleted later than the cookie ends.
        ...[`.${times(-25, 2400)}`, `.${times(-1, 47)}`],
        // Nobody knows when it was set.
        ...['', '.', '.x', `.${times(-1, 2400)}.1`, `.-1.-1`, `.${'9'.repeat(400)}`],
        `.${times(1, 2400)}`,
        `.${times(-1, 2399)}`
      ]) {
        const answer = await visit(page, end);
        expect(answer.status).toBe(200);
        expect([...cookiesOf(answer).keys()].sort()).toEqual([...names].sort());
        for (const name of names) expect(maxAge(answer, name) / DAY).toBeCloseTo(100, 1);
      }
      for (const end of [`.${times(-23, 2400)}`, `.${times(0, 2500)}`]) {
        const answer = await visit(page, end);
        expect(answer.status).toBe(200);
        expect(answer.headers['set-cookie']).toBeUndefined();
      }
    }
    expect((await get(address)).headers['set-cookie']).toBeUndefined();
  });

  test('sets a cookie that the next visit does not renew', async () => {
    const { address, token } = await newEvent();
    const cookieOf = (answer: Answer) => String(answer.headers['set-cookie']?.[0]).split(';')[0];
    const host = cookieOf(await get(`/h/${token}`));
    const sent = await post(address, { token: newToken(), name: 'Ada', status: 'yes' });
    const own = cookieOf(sent);
    for (const page of [address, `${address}/host`, `${address}/reply`]) {
      const answer = await get(page, `${host}; ${own}`);
      expect(answer.status).toBe(200);
      expect(answer.headers['set-cookie']).toBeUndefined();
    }
    // Opening the link always does.
    expect([...cookiesOf(await get(`/h/${token}`, host)).keys()]).toEqual([HOST]);
  });

  test('a postponed event renews each cookie once, an earlier date none', async () => {
    const cookieOf = (answer: Answer) => String(answer.headers['set-cookie']?.[0]).split(';')[0];
    for (const [who, page] of [
      ['host', ''],
      ['host', '/host'],
      ['guest', ''],
      ['guest', '/reply']
    ]) {
      const { id, address, publicId, token } = await newEvent();
      const link = who === 'host' ? `/h/${token}` : `/r/${(await newResponse(publicId)).token}`;
      const visit = async (cookie: string | undefined) => {
        const answer = await get(`${address}${page}`, cookie);
        expect(answer.status).toBe(200);
        return answer;
      };
      let cookie = cookieOf(await get(link));
      // The last one is beyond the 400 days that a cookie can last.
      for (const days of [38, 100, 700]) {
        await changeEvent(id, { deleteAfter: inDays(days) });
        const renewed = await visit(cookie);
        expect(renewed.headers['set-cookie']).toHaveLength(1);
        const name = who === 'host' ? HOST : GUEST;
        expect(maxAge(renewed, name) / DAY).toBeCloseTo(Math.min(days, 400), 1);
        cookie = cookieOf(renewed);
        expect((await visit(cookie)).headers['set-cookie']).toBeUndefined();
      }
      await changeEvent(id, { deleteAfter: inDays(10) });
      expect((await visit(cookie)).headers['set-cookie']).toBeUndefined();
    }
  });

  test('a rejected form changes no cookie, even when a visit would renew it', async () => {
    const { id, address, publicId, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    await changeEvent(id, { deleteAfter: inDays(100) });
    const both = `${cookie}; ${guest.cookie}`;
    for (const [page, fields, status] of [
      ['', { token: newToken() }, 400],
      ['', {}, 400],
      ['/reply', { id: guest.id }, 400],
      ['/reply', { id: 'x' }, 404]
    ] as [string, Record<string, string>, number][]) {
      const answer = await post(address + page, fields, both);
      expect(answer.status).toBe(status);
      expect(answer.headers['set-cookie']).toBeUndefined();
    }
  });

  test('the times in a cookie give no access', async () => {
    const { address, publicId } = await newEvent();
    await newResponse(publicId);
    for (const [page, name] of [
      ['/host', HOST],
      ['/reply', GUEST]
    ]) {
      for (const token of [newToken(), '']) {
        const answer = await get(`${address}${page}`, `${name}=${token}.${times(-1, 500)}`);
        expect(answer.status).toBe(404);
        expect(answer.headers['set-cookie']).toBeUndefined();
      }
    }
  });

  test('host and guest at the same time see the page of the guests', async () => {
    const { address, publicId, cookie } = await newEvent();
    const guest = await newResponse(publicId, 'Secret guest');
    const answer = await get(address, `${cookie}; ${guest.cookie}`);
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('Hosted by Kim');
    expect(answer.body).not.toContain('Secret guest');
  });
});

describe('a link that gives no access', () => {
  test('looks the same whether it is unknown, revoked or expired', async () => {
    const { id, token } = await newEvent();
    const { id: other, publicId, token: ended } = await newEvent();
    const guest = await newResponse(publicId);
    await db.insert(hostLink).values({ eventId: id, tokenHash: hashToken(newToken()) });
    const [first] = await db
      .select()
      .from(hostLink)
      .where(eq(hostLink.tokenHash, hashToken(token)));
    expect(await revokeHostLink(db, id, first?.id ?? '')).toBe('revoked');
    await changeEvent(other, { deleteAfter: inDays(-1) });

    for (const [prefix, tokens] of [
      ['h', [token, ended, guest.token, 'short', 'x'.repeat(500)]],
      ['r', [guest.token, token, 'short']],
      ['p', [guest.token, token, ended, 'short', 'x'.repeat(500)]]
    ] as const) {
      const visit = async (value: string) => {
        const answer = await get(`/${prefix}/${value}`);
        expect(answer.headers['set-cookie']).toBeUndefined();
        return contentOf(answer, `/${prefix}/${value}`);
      };
      const unknown = await visit(newToken());
      expect(unknown.status).toBe(404);
      expect(unknown.body).toContain('Open the link you received again.');
      for (const value of tokens) {
        const { status, body } = await visit(value);
        expect(status).toBe(404);
        expect(body === unknown.body).toBe(true);
      }
    }
  });

  test('never repeats its secret part, however the address is written', async () => {
    const token = newToken();
    for (const address of [
      ...[
        `/h/${token}`,
        `/r/${token}`,
        `/p/${token}`,
        `/p/${token}/`,
        `/h/${token}/`,
        `/h/${token}/more`,
        `/h/${token}?a=${token}`
      ],
      ...[`//h/${token}`, `/H/${token}`, `/h%2F${token}`, `/%68/${token}`, `/%70/${token}`]
    ]) {
      const { status, headers, body } = await get(address);
      expect(status).toBe(404);
      expect(body).toContain('Page not found');
      expect(body.includes(token)).toBe(false);
      expect(JSON.stringify(headers).includes(token)).toBe(false);
    }
  });

  test.each(['text/html', 'application/json', '*/*'])(
    'takes no form, and the answer does not repeat it: %s',
    async (accept) => {
      const { token } = await newEvent();
      const prefixes = ['h', 'r', 'p', '%68', '%70'];
      for (const address of [`/h/${token}/`, ...prefixes.map((it) => `/${it}/${token}`)]) {
        const { status, headers, body } = await submit(
          port,
          address,
          {},
          { origin: ORIGIN, accept }
        );
        expect(status).toBe(405);
        expect(headers.allow).toBe('GET, HEAD');
        expect(body.includes(token)).toBe(false);
        expect(JSON.stringify(headers).includes(token)).toBe(false);
      }
    }
  );

  test('a draft looks like an event that does not exist, also in its language', async () => {
    const { address } = await newEvent({ status: 'draft', locale: 'de' });
    const other = await newEvent({ status: 'draft' });
    // Everything a visitor can see, except the time of the answer.
    const seen = ({ status, headers, body }: Answer, own: string) =>
      JSON.stringify({ status, body, headers: { ...headers, date: '' } })
        .replaceAll(own.slice('/e/'.length), 'ID')
        .replace(/nonce(=\\"|-)[^"'\\]+/g, 'nonce');
    const pages = [
      ...['', '/host', '/host/preview', '/host/edit', '/host/delete', '/reply', '/more'],
      ...['/host/questions', '/host/questions/delete', '/reply/delete', '/reply/deleted'],
      ...['/host/image', '/host/guests', '/host/guests/new', '/host/guests/export'],
      ...['/host/guests/assign', '/host/guests/certain'],
      ...['/host/print/card', '/host/print/sheet', '/host/cancel', '/host/guests/confirm'],
      ...['/host/missing', '/host/copy', '/reply/confirm', '/personal', '/personal/reply'],
      ...['/personal/reply/confirm', '/personal/reply/delete', '/personal/reply/deleted'],
      ...['/host/personal', '/host/personal/household', '/host/personal/export']
    ];
    for (const cookie of ['', other.cookie, `${GUEST}=${newToken()}`]) {
      for (const page of [...pages, ...pages.map((page) => `${page}/__data.json`), '/']) {
        for (const method of ['GET', 'HEAD', 'POST', 'PUT']) {
          const visit = (own: string) =>
            request(port, {
              method,
              path: own + page,
              headers: {
                ...{ origin: ORIGIN, accept: 'text/html', 'accept-language': 'en' },
                ...(cookie && { cookie }),
                ...(method === 'POST' && { 'content-type': 'application/x-www-form-urlencoded' })
              },
              ...(method === 'POST' && {
                body: `token=${'A'.repeat(43)}&name=Ada&status=yes&of=draft`
              })
            });
          // As long as the real one, because the address is part of the answer.
          const unknown = `/e/${'A'.repeat(address.length - 3)}`;
          const draft = await visit(address);
          expect(seen(draft, address), `${method} ${page}`).toBe(
            seen(await visit(unknown), unknown)
          );
          if (method === 'GET' && !page.endsWith('.json') && page !== '/') {
            // The pages of a household lead on, without looking whether there is such an event.
            if (page.startsWith('/personal')) {
              expect(draft.status).toBe(303);
              continue;
            }
            // This file only comes as the answer to a form, for every event.
            if (page === '/host/personal/export') {
              expect(draft.status).toBe(405);
              continue;
            }
            expect(draft.status).toBe(404);
            // A file has no page of its own for errors.
            const lang = page.endsWith('/export') ? 'en' : 'en-GB';
            expect(draft.body).toContain(`<html lang="${lang}">`);
          }
        }
      }
    }
  });

  test('a revoked link stops working at the next request, whatever the cookie says', async () => {
    const { id, address, token, cookie } = await newEvent();
    expect((await get(`${address}/host`, cookie)).status).toBe(200);
    await db.insert(hostLink).values({ eventId: id, tokenHash: hashToken(newToken()) });
    const links = await db.select().from(hostLink).where(eq(hostLink.eventId, id));
    const own = links.find(({ tokenHash }) => tokenHash === hashToken(token));
    await revokeHostLink(db, id, own?.id ?? '');
    const answer = await get(`${address}/host`, cookie);
    expect(answer.status).toBe(404);
    expect(answer.headers['set-cookie']).toBeUndefined();
    expect((await get(address, cookie)).headers['set-cookie']).toBeUndefined();
  });

  test.each(['/e/%00', '/e/%00/reply', '/e/%00/host', '/h/%00', '/r/%00', '/p/%00', '/e/a%2Fb'])(
    '%s is just unknown',
    async (address) => {
      const token = newToken();
      const { status } = await get(address, `${HOST}=${token}; ${GUEST}=${token}`);
      expect(status).toBe(404);
    }
  );
});

describe('the right to one event or response', () => {
  test('a host cannot open the pages of another event', async () => {
    const [a, b] = [await newEvent(), await newEvent({ title: 'Secret title' })];
    await newResponse(b.publicId, 'Secret guest');
    const guest = await newResponse(a.publicId);
    for (const cookie of ['', a.cookie, `${GUEST}=${a.token}; ${HOST}=${guest.token}`]) {
      for (const page of ['/host', '/reply', '/host/__data.json', '/reply/__data.json']) {
        const { status, body } = await get(b.address + page, cookie);
        // SvelteKit reports the status of the page inside of the data.
        expect(page.endsWith('.json') ? body.includes('"status":404') : status === 404).toBe(true);
        expect(body).not.toMatch(/Secret (title|guest)/);
      }
      const { status } = await post(
        `${b.address}/reply`,
        { id: guest.id, name: 'Eve', status: 'no' },
        cookie
      );
      expect(status).toBe(404);
    }
    expect(await namesOf(b.id)).toEqual(['Secret guest']);
  });

  test('a guest can neither read nor change the response of another guest', async () => {
    const { id, address, publicId } = await newEvent();
    const ada = await newResponse(publicId, 'Ada');
    const bob = await newResponse(publicId, 'Bob', 'Secret note');
    for (const page of ['', '/reply', '/__data.json', '/reply/__data.json']) {
      const { status, body } = await get(address + page, ada.cookie);
      expect(status).toBe(200);
      expect(body).not.toMatch(/Bob|Secret note/);
    }
    expect((await get(`${address}/__data.json`)).body).not.toContain('deleteAfter');
    // Another ID in the form gives no access and changes nothing, not even the own response.
    const eve = { id: bob.id, name: 'Eve', status: 'no' };
    expect((await post(`${address}/reply`, eve, ada.cookie)).status).toBe(404);
    expect((await post(`${address}/reply`, eve)).status).toBe(404);
    expect(await namesOf(id)).toEqual(['Ada', 'Bob']);

    const own = await post(`${address}/reply`, { ...eve, id: ada.id }, ada.cookie);
    expect(own.status).toBe(303);
    expect(own.headers.location).toBe(`${address}/reply`);
    expect(await namesOf(id)).toEqual(['Bob', 'Eve']);
  });

  test('a guest cannot open or change anything at another event', async () => {
    const [a, b] = [await newEvent(), await newEvent({ title: 'Secret title' })];
    const ada = await newResponse(a.publicId, 'Ada');
    const bob = await newResponse(b.publicId, 'Bob');
    // Browsers do not even send this cookie to the other event, but others can.
    const { status, body } = await get(`${b.address}/reply`, ada.cookie);
    expect(status).toBe(404);
    expect(body).not.toMatch(/Secret title|Ada|Bob/);
    for (const id of [ada.id, bob.id]) {
      const eve = { id, name: 'Eve', status: 'no' };
      expect((await post(`${b.address}/reply`, eve, ada.cookie)).status).toBe(404);
    }
    expect(await namesOf(a.id)).toEqual(['Ada']);
    expect(await namesOf(b.id)).toEqual(['Bob']);
  });

  test('an invitation does not renew the cookies of another event', async () => {
    const [a, b] = [await newEvent(), await newEvent()];
    const guest = await newResponse(a.publicId);
    const answer = await get(b.address, `${a.cookie}; ${guest.cookie}`);
    expect(answer.status).toBe(200);
    expect(answer.headers['set-cookie']).toBeUndefined();
  });

  test('pages contain no hash, and a secret link only for the person it belongs to', async () => {
    const { address, publicId, token, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    for (const [page, own] of [
      ['', undefined],
      ['/__data.json', undefined],
      ['/host', token],
      ['/host/__data.json', token],
      ['/host/edit', undefined],
      ['/host/edit/__data.json', undefined],
      ['/host/image', undefined],
      ['/host/image/__data.json', undefined],
      ['/host/guests', undefined],
      ['/host/guests/__data.json', undefined],
      ['/host/guests/certain', undefined],
      ['/host/guests/certain/__data.json', undefined],
      ['/host/print/card', undefined],
      ['/host/print/card/__data.json', undefined],
      ['/host/print/sheet', undefined],
      ['/host/print/sheet/__data.json', undefined],
      ['/host/delete', undefined],
      ['/host/delete/__data.json', undefined],
      ['/host/cancel', undefined],
      ['/host/cancel/__data.json', undefined],
      ['/reply', guest.token],
      ['/reply/__data.json', guest.token]
    ]) {
      const { status, body } = await get(address + page, `${cookie}; ${guest.cookie}`);
      expect(status).toBe(200);
      for (const secret of [token, guest.token, hashToken(token), hashToken(guest.token)]) {
        expect(body.includes(secret)).toBe(secret === own);
      }
    }
  });

  test('the code for the browser knows nothing about hashes', () => {
    const client = path.resolve(import.meta.dirname, '../../build/client');
    const files = readdirSync(client, { recursive: true, encoding: 'utf8' });
    const scripts = files.filter((file) => file.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    const names = /token_?hash|host_token|response_token|personal_token/i;
    expect(
      scripts.filter((file) => names.test(readFileSync(path.join(client, file), 'utf8')))
    ).toEqual([]);
  });
});

describe('sending a response', () => {
  test('several times at once stores one, and every answer sets a working cookie', async () => {
    const { id, address } = await newEvent();
    const token = newToken();
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => post(address, { token, name: 'Ada', status: 'yes' }))
    );
    for (const answer of answers) {
      expect(answer.status).toBe(303);
      expect(answer.headers.location).toBe(`${address}/reply`);
      const cookie = cookiesOf(answer).get(GUEST);
      expect(cookie?.value === token).toBe(true);
      expect(cookie?.rules).toContain(`Path=${address}`);
    }
    expect(await namesOf(id)).toEqual(['Ada']);
    expect((await get(`${address}/reply`, `${GUEST}=${token}`)).status).toBe(200);
  });

  test('again with the same token and other content changes nothing and explains it', async () => {
    const { id, address, publicId } = await newEvent();
    const [token, other] = [newToken(), await newResponse(publicId, 'Cora')];
    const first = { token, name: 'Secret Ada', status: 'maybe', note: 'Secret note' };
    await post(address, first);
    // The cookie of somebody else on this device stays, although a visit would renew it.
    for (const cookie of ['', other.cookie]) {
      const again = await post(address, { token, name: 'Bob', status: 'no', note: 'Mine' }, cookie);
      expect(again.status).toBe(409);
      expect(again.headers['set-cookie']).toBeUndefined();
      expect(again.body).toContain('This form has already been used to respond.');
      expect(again.body).toMatch(/value="Bob"/);
      expect(again.body).toMatch(/value="no"[^>]* checked/);
      expect(again.body).toContain('>Mine</textarea>');
      expect(again.body).not.toMatch(/Secret|value="maybe"[^>]* checked/);
      const next = /name="token" value="([^"]*)"/.exec(again.body)?.[1] ?? '';
      expect(next.length).toBe(43);
      expect(again.body.includes(token)).toBe(false);
    }
    expect(await namesOf(id)).toEqual(['Cora', 'Secret Ada']);
    // The same content after the clean-up is the same response.
    const same = await post(address, { ...first, name: ' Secret Ada\u0007 ' });
    expect(same.status).toBe(303);
    expect(cookiesOf(same).get(GUEST)?.value === token).toBe(true);

    // The explanation of a closed event comes first.
    await changeEvent(id, { startsAt: inDays(-1) });
    const closed = await post(address, { token, name: 'Bob', status: 'no' });
    expect(closed.status).toBe(409);
    expect(closed.body).toContain('Responses are no longer possible.');
    expect(closed.body).not.toContain('already been used');
    expect(closed.headers['set-cookie']).toBeUndefined();
    expect(await namesOf(id)).toEqual(['Cora', 'Secret Ada']);
  });

  test('twice at once with other content stores one and explains the other', async () => {
    const { id, address } = await newEvent();
    const token = newToken();
    const answers = await Promise.all(
      ['Ada', 'Bob'].map((name) => post(address, { token, name, status: 'yes' }))
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([303, 409]);
    expect(await namesOf(id)).toHaveLength(1);
  });

  test('with the token of another event stores nothing', async () => {
    const [a, b] = [await newEvent(), await newEvent()];
    const { token } = await newResponse(a.publicId);
    const answer = await post(b.address, { token, name: 'Eve', status: 'yes' });
    expect(answer.status).toBe(404);
    expect(answer.headers['set-cookie']).toBeUndefined();
    expect(await namesOf(b.id)).toEqual([]);
  });

  test.each<Record<string, string>>([{}, { token: '' }, { token: 'short' }])(
    'with the token field %j is rejected',
    async (fields) => {
      const { id, address } = await newEvent();
      expect((await post(address, { ...fields, name: 'Ada', status: 'yes' })).status).toBe(400);
      expect(await namesOf(id)).toEqual([]);
    }
  );

  test('with an unreadable body is rejected and not an unexpected error', async () => {
    const { address, publicId } = await newEvent();
    const guest = await newResponse(publicId);
    for (const page of ['', '/reply']) {
      const { status } = await request(port, {
        method: 'POST',
        path: address + page,
        headers: {
          origin: ORIGIN,
          accept: 'text/html',
          cookie: guest.cookie,
          'content-type': 'multipart/form-data; boundary=x'
        },
        body: 'nothing'
      });
      expect(status).toBe(400);
    }
    expect(app.output()).not.toContain('Unexpected error in /e/');
  });

  test('with invalid fields keeps the values and names the problem', async () => {
    const { id, address, publicId } = await newEvent();
    const guest = await newResponse(publicId);
    const fields = { name: '', status: 'maybe', note: 'My <b>note' };
    for (const answer of [
      await post(address, { ...fields, token: newToken() }),
      await post(`${address}/reply`, { ...fields, id: guest.id }, guest.cookie)
    ]) {
      expect(answer.status).toBe(400);
      expect(answer.body).toContain('Enter your name');
      expect(answer.body).toMatch(/value="maybe"[^>]* checked/);
      expect(answer.body).toContain('My &lt;b>note');
    }
    expect(await namesOf(id)).toEqual(['Ada']);
  });

  test('that is no longer the one of this visitor changes and shows nothing', async () => {
    const { id, address, publicId } = await newEvent();
    const beat = await newResponse(publicId, 'Beat');
    const cora = await newResponse(publicId, 'Cora', 'Secret note');
    // The form still shows Beat, but Cora has responded on the same device in the meantime.
    for (const name of ['', 'Beat B.']) {
      const ids: Record<string, string>[] = [{ id: beat.id }, { id: '' }, { id: 'x' }, {}];
      for (const field of ids) {
        const fields = { ...field, name, status: 'no', note: 'My note' };
        const { status, body } = await post(`${address}/reply`, fields, cora.cookie);
        expect(status).toBe(404);
        expect(body).not.toMatch(/Cora|Secret note/);
        expect(body).not.toContain(cora.id);
      }
    }
    expect(await namesOf(id)).toEqual(['Beat', 'Cora']);
  });

  test('with invalid fields keeps the response it belongs to', async () => {
    const { id, address, publicId } = await newEvent();
    const hidden = ({ body }: Answer, name: string) =>
      new RegExp(`name="${name}" value="([^"]*)"`).exec(body)?.[1];
    const guest = await newResponse(publicId, 'Ada');
    const changed = await post(`${address}/reply`, { id: guest.id }, guest.cookie);
    expect(changed.status).toBe(400);
    expect(hidden(changed, 'id')).toBe(guest.id);

    // Cora has responded in another tab. The first form stays what it was: a new response.
    const token = newToken();
    const sent = await post(address, { token, name: '' }, guest.cookie);
    expect(sent.status).toBe(400);
    expect(hidden(sent, 'token') === token).toBe(true);

    // Going back and sending something invalid does not lead to a second response either.
    await post(address, { token, name: 'Bob', status: 'yes' });
    const again = await post(address, { token, name: '' });
    const next = hidden(again, 'token') ?? '';
    await post(address, { token: next, name: 'Bob B.', status: 'yes' });
    expect(await namesOf(id)).toEqual(['Ada', 'Bob']);
  });

  test('is not possible after the start of the event', async () => {
    const { id, address, publicId } = await newEvent();
    const guest = await newResponse(publicId);
    await changeEvent(id, { startsAt: inDays(-1) });
    const fields = { name: 'Eve', status: 'no' };
    for (const answer of [
      await post(address, { ...fields, token: newToken() }),
      await post(`${address}/reply`, { ...fields, id: guest.id }, guest.cookie),
      await get(address)
    ]) {
      expect(answer.body).toContain('Responses are no longer possible.');
      expect(answer.body).not.toContain('name="name"');
    }
    expect((await post(address, { ...fields, token: newToken() })).status).toBe(409);
    expect(await namesOf(id)).toEqual(['Ada']);
  });

  test('from another website is rejected', async () => {
    const { id, address, publicId } = await newEvent();
    const guest = await newResponse(publicId);
    for (const origin of ['https://evil.example', 'null']) {
      for (const page of ['', '/reply']) {
        const { status } = await submit(
          port,
          address + page,
          { token: newToken(), id: guest.id, name: 'Eve', status: 'no' },
          { origin, cookie: guest.cookie }
        );
        expect(status).toBe(403);
      }
    }
    expect(await namesOf(id)).toEqual(['Ada']);
  });
});

test.each(['GET', 'HEAD'])('%s changes no data', async (method) => {
  const { address, publicId, token, cookie } = await newEvent();
  const guest = await newResponse(publicId);
  const before = await dump();
  for (const [page, status] of [
    [`/h/${token}`, 303],
    [`/r/${guest.token}`, 303],
    [`${address}?name=Eve&status=no&token=${newToken()}`, 200],
    [`${address}/host`, 200],
    [`${address}/host/delete?delete=yes`, 200],
    [`${address}/host/cancel?/cancel&message=Eve`, 200],
    // Nothing waits for a confirmation, so this leads back to the response.
    [`${address}/reply/confirm?id=${guest.id}`, 303],
    [`${address}/host/edit?title=Eve&of=published`, 200],
    [`${address}/reply?name=Eve&status=no&id=${guest.id}`, 200]
  ] as const) {
    const answer = await request(port, {
      method,
      path: page,
      headers: { cookie: `${cookie}; ${guest.cookie}` }
    });
    expect(answer.status).toBe(status);
  }
  expect((await dump()) === before).toBe(true);
});

test('code in a title, a name or a note appears as text', async () => {
  const code = '<script>alert(1)</script>';
  const values = { title: code, hostName: code, locationName: code, address: code };
  const { address, publicId, cookie } = await newEvent({ ...values, description: code });
  const guest = await newResponse(publicId, code, code);
  for (const page of ['', '/host', '/host/edit', '/host/delete', '/host/cancel', '/reply']) {
    const { status, body } = await get(address + page, `${cookie}; ${guest.cookie}`);
    expect(status).toBe(200);
    expect(body).toContain('&lt;script>alert(1)&lt;/script>');
    expect(body).not.toContain(code);
  }
});

describe('headers', () => {
  const PRIVATE = {
    'referrer-policy': 'origin',
    'cache-control': expect.stringMatching(/^(private, )?no-store$/) as string,
    'x-robots-tag': 'noindex'
  };
  const protectedBy = ({ headers }: Answer) =>
    Object.fromEntries(Object.keys(PRIVATE).map((name) => [name, headers[name]]));
  const directives = ({ headers }: Answer) => {
    const header = String(headers['content-security-policy']);
    return Object.fromEntries(
      header.split('; ').map((directive) => {
        const [name = '', ...sources] = directive.split(' ');
        return [name, sources.map((source) => source.replace(/^'nonce-.{20,}'$/, 'NONCE'))];
      })
    );
  };

  test('protect every page with a secret link and every answer near it', async () => {
    const { address, publicId, token, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    const answers = {
      host: await get(`/h/${token}`),
      guest: await get(`/r/${guest.token}`),
      unknown: await get(`/h/${newToken()}`),
      'unknown, encoded': await get(`/%68/${newToken()}`),
      'trailing slash': await get(`/h/${token}/`),
      'too long': await get(`/h/${token}/more`),
      malformed: await get(`/%68/${token}%ff`),
      'two slashes': await get(`//h/${token}`),
      'capital letter': await get(`/H/${token}`),
      'encoded slash': await get(`/h%2F${token}`),
      'route module': await get(`/h/${token}/__route.js`),
      'another address': await get(`fo://h/${token}`),
      'another website': await submit(port, address, {}, { origin: 'https://evil.example' }),
      'invitation with a slash': await get(`${address}/`),
      'host page with a slash': await get(`${address}/host/`, cookie),
      'not a page': await get('/nothing'),
      invitation: await get(address),
      'unknown invitation': await get('/e/unknown'),
      'host page': await get(`${address}/host`, cookie),
      'host page without cookie': await get(`${address}/host`),
      'host data': await get(`${address}/host/__data.json`, cookie),
      reply: await get(`${address}/reply`, guest.cookie),
      sent: await post(address, { token: newToken(), name: 'Bob', status: 'yes' }),
      invalid: await post(address, { token: newToken() })
    };
    for (const [name, answer] of Object.entries(answers)) {
      expect({ name, ...protectedBy(answer) }).toEqual({ name, ...PRIVATE });
    }
    // Leads directly to the page, and no answer in between repeats the token.
    expect(answers['trailing slash'].headers.location).toBe(`${address}/host`);
  });

  test('leave the home page, the health check and the files of the app as they are', async () => {
    const home = await get('/');
    const [script] = /_app\/immutable\/[^"']+\.js/.exec(home.body) ?? [];
    const file = await get(`/${script}`);
    expect(file.status).toBe(200);
    expect(file.headers['cache-control']).toBe('public,max-age=31536000,immutable');
    // The page names the style sheet, and that names the fonts.
    const [style] = /_app\/immutable\/[^"']+\.css/.exec(home.body) ?? [];
    const [font] = /[\w.-]+\.woff2/.exec((await get(`/${style}`)).body) ?? [];
    const fontFile = await get(`/_app/immutable/assets/${font}`);
    expect(fontFile.status).toBe(200);
    expect(fontFile.headers['content-type']).toBe('font/woff2');
    expect(fontFile.headers['cache-control']).toBe('public,max-age=31536000,immutable');
    for (const answer of [home, file, fontFile, await get('/healthz')]) {
      expect(answer.headers['x-robots-tag']).toBeUndefined();
      expect(answer.headers['referrer-policy']).toBeUndefined();
    }
  });

  test('allow only own content on every page, and no page inside of another', async () => {
    const { address, publicId, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    for (const [answer, scripts] of [
      [await get('/'), true],
      [await get('/nothing'), true],
      [await get(address), true],
      [await get(`${address}/host`, cookie), true],
      // This page works without scripts, so it allows none inside of it.
      [await get(`${address}/host/guests`, cookie), false],
      [await get(`${address}/reply`, guest.cookie), true],
      [await get(`/h/${newToken()}`), true]
    ] as const) {
      expect(answer.headers['content-type']).toMatch(/^text\/html/);
      expect(directives(answer)).toEqual({
        'default-src': ["'none'"],
        'script-src': scripts ? ["'self'", 'NONCE'] : ["'self'"],
        'style-src': ["'self'"],
        // The one style that SvelteKit needs, see vite.config.ts.
        'style-src-attr': ["'unsafe-hashes'", expect.stringMatching(/^'sha256-[^']+'$/)],
        'img-src': ["'self'"],
        'font-src': ["'self'"],
        'connect-src': ["'self'"],
        'form-action': ["'self'"],
        'base-uri': ["'none'"],
        'frame-ancestors': ["'none'"]
      });
      // Every inline script carries the nonce, which is new for every answer.
      const inline = answer.body.match(/<script(?![^>]*\ssrc=)[^>]*>/g) ?? [];
      expect(inline.length > 0).toBe(scripts);
      const nonce = /'nonce-([^']+)'/.exec(String(answer.headers['content-security-policy']))?.[1];
      expect(inline).toEqual(inline.map(() => `<script nonce="${nonce}">`));
    }
    const policy = async () => (await get('/')).headers['content-security-policy'];
    expect(await policy()).not.toBe(await policy());
  });
});

test('while something else locks an event, all others stay reachable', async () => {
  const [locked, other] = [await newEvent(), await newEvent()];
  const fields = { name: 'Ada', status: 'yes' };
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select 1 from event where id = $1 for update', [locked.id]);
    // Twice as many as the app has connections to the database.
    const waiting = Array.from({ length: 20 }, () =>
      post(locked.address, { ...fields, token: newToken() })
    );
    await expect
      .poll(async () => {
        const { rows } = await pool.query<{ waiting: number }>(
          "select count(*)::int as waiting from pg_stat_activity where wait_event_type = 'Lock'"
        );
        return rows[0]?.waiting;
      })
      .toBe(10);
    const [sent, page, health] = await Promise.all([
      post(other.address, { ...fields, token: newToken() }),
      get(other.address),
      get('/healthz')
    ]);
    expect([sent.status, page.status, health.status]).toEqual([303, 200, 200]);
    for (const { status, body } of await Promise.all(waiting)) {
      expect(status).toBe(503);
      expect(body).toContain('Others are changing the same event at this moment.');
    }
  } finally {
    await client.query('rollback');
    client.release();
  }
  expect(await namesOf(locked.id)).toEqual([]);
  expect(await namesOf(other.id)).toEqual(['Ada']);
  // Nothing stays locked.
  expect((await post(locked.address, { ...fields, token: newToken() })).status).toBe(303);
  expect(app.output()).toContain('code 55P03');
});

// These come last, because the log of all tests above belongs to them.
describe('the log and the database', () => {
  test('contain no token', async () => {
    const { address, publicId, token, cookie } = await newEvent();
    const guest = await newResponse(publicId);
    const sent = newToken();
    await get(`/h/${token}`);
    await get(`/r/${guest.token}`);
    await get(`${address}/host`, cookie);
    await post(address, { token: sent, name: 'Ada', status: 'yes' });
    await get(`${address}/reply`, `${GUEST}=${sent}`);
    const content = await dump();
    for (const secret of [token, guest.token, sent]) {
      expect(content.includes(secret)).toBe(false);
      expect(app.output().includes(secret)).toBe(false);
      // Proves that the search finds what is there.
      expect(content.includes(hashToken(secret))).toBe(true);
    }
  });

  test('a violated rule of the database is logged without data', async () => {
    const { address, publicId } = await newEvent();
    const { id, cookie } = await newResponse(publicId);
    await db.execute(
      sql`alter table response add constraint probe_check check (guest_name <> 'Secret guest') not valid`
    );
    const token = newToken();
    const secret = { name: 'Secret guest', status: 'yes', note: 'Secret note' };
    const answers = [
      await post(address, { ...secret, token }),
      await post(`${address}/reply`, { ...secret, id }, cookie)
    ];
    for (const { status, body } of answers) {
      expect(status).toBe(500);
      expect(body).toContain('Something went wrong');
      expect(body).not.toMatch(/probe_check|Failing row/);
    }
    const log = app.output();
    expect(log).toContain('Unexpected error in /e/[public_id]: ');
    expect(log).toContain('Unexpected error in /e/[public_id]/reply: ');
    expect(log.match(/code 23514, table response, constraint probe_check/g)).toHaveLength(2);
    expect(log).not.toMatch(/Secret (guest|note)|Failing row/);
    expect(log.includes(hashToken(token))).toBe(false);
    expect(log.includes(token)).toBe(false);
    expect(log.includes(publicId)).toBe(false);
  });
});
