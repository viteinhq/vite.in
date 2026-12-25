import http from 'node:http';
import { parse } from 'csv-parse/sync';
import { afterEach, expect, test } from 'vitest';
import { useParty, type Party } from '../party.ts';

// Downloads of the guest list: how many there can be at once, and that they do not disturb others.

const app = useParty(19);
const QUESTIONS = Array.from({ length: 5 }, () => ({ label: 'How?' }));

const open = new Set<http.ClientRequest>();
afterEach(() => {
  for (const request of open) request.destroy();
  open.clear();
});

const addressOf = (party: Party) => `${party.address}/host/guests/export`;
/** Starts a download and reads nothing of it. */
const start = (party: Party) =>
  new Promise<{ status: number | undefined; stop: () => void }>((resolve, reject) => {
    const request = http.get({
      ...{ host: '127.0.0.1', port: app.port(), path: addressOf(party), agent: false },
      headers: { cookie: party.cookie }
    });
    open.add(request);
    request.on('response', (response) => {
      response.on('error', () => {});
      resolve({ status: response.statusCode, stop: () => request.destroy() });
    });
    request.on('error', reject);
  });
const read = async (party: Party, language = 'en') => {
  const begin = performance.now();
  const answer = await app.get(addressOf(party), party.cookie, language);
  return { ...answer, time: performance.now() - begin };
};
const crowded = async () => {
  const party = await app.invite({}, QUESTIONS);
  await app.crowd(party);
  return party;
};

test('the largest file arrives as a whole, in order', async () => {
  const party = await crowded();
  const { status, body, bytes } = await read(party);
  expect(status).toBe(200);
  expect(bytes.length).toBeGreaterThan(9_000_000);
  const rows = parse(body, { bom: true, record_delimiter: '\r\n' }).slice(1);
  expect(rows).toHaveLength(500 * 11);
  expect(rows.map(([number]) => Number(number))).toEqual(
    Array.from({ length: 500 * 11 }, (_, index) => Math.floor(index / 11) + 1)
  );
});

test('an event has two downloads at once, and others do not wait for them', async () => {
  const [party, other] = [await crowded(), await app.invite()];
  await app.respond(other.address);
  const downloads = [await start(party), await start(party)];
  expect(downloads.map(({ status }) => status)).toEqual([200, 200]);
  for (const [language, text] of [
    ['en', 'Too many downloads are running'],
    ['de', 'Im Moment laufen zu viele Downloads']
  ] as const) {
    const refused = await read(party, language);
    expect(refused.status).toBe(503);
    expect(refused.body).toContain(text);
    expect(refused.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(refused.headers['content-disposition']).toBeUndefined();
    expect(refused.headers['cache-control']).toContain('no-store');
  }
  const answers = [await read(other), await read(other), await read(other)];
  for (const { status } of answers) expect(status).toBe(200);
  expect(Math.min(...answers.map(({ time }) => time))).toBeLessThan(1_000);
  // Whoever leaves gives the own place back.
  downloads[0]?.stop();
  await expect.poll(async () => (await read(party)).status, { timeout: 10_000 }).toBe(200);
});

test('all events together have 32 downloads at once', { timeout: 120_000 }, async () => {
  const parties: Party[] = [];
  for (let index = 0; index < 17; index++) parties.push(await crowded());
  const last = parties.pop();
  if (!last) throw new Error('No event was created');
  const downloads = await Promise.all(parties.flatMap((party) => [start(party), start(party)]));
  expect(downloads.map(({ status }) => status)).toEqual(Array(32).fill(200));
  expect((await start(last)).status).toBe(503);
  // Everything else works as before.
  expect((await app.get(`${last.address}/host/guests`, last.cookie)).status).toBe(200);
  for (const { stop } of downloads) stop();
  await expect.poll(async () => (await start(last)).status, { timeout: 10_000 }).toBe(200);
});

test('simultaneous downloads ask the database one after the other', async () => {
  const parties: Party[] = [];
  for (let index = 0; index < 4; index++) {
    const party = await app.invite();
    await app.respond(party.address);
    parties.push(party);
  }
  const client = await app.connect();
  try {
    await client.query('begin');
    // Only the pieces of a file need this table. The app waits half a second for it.
    await client.query('lock table companion in access exclusive mode');
    const answers = Promise.allSettled(parties.map((party) => read(party)));
    let most = 0;
    let isOver = false;
    void answers.then(() => (isOver = true));
    while (!isOver) {
      const { rows } = await client.query<{ count: number }>(
        `select count(*)::int as count from pg_locks
         where relation = 'companion'::regclass and not granted`
      );
      most = Math.max(most, rows[0]?.count ?? 0);
    }
    expect(most).toBe(1);
    // A file that ends too early never looks like a whole one: its connection breaks off.
    expect((await answers).map(({ status }) => status)).toEqual(Array(4).fill('rejected'));
  } finally {
    await client.query('rollback');
    client.release();
  }
  // Failed downloads give their places back.
  for (const party of parties) expect((await read(party)).status).toBe(200);
});
