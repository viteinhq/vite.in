import http from 'node:http';
import { parse } from 'csv-parse/sync';
import { afterEach, expect, test } from 'vitest';
import { useParty, type Party } from '../party.ts';

// Downloads of the guest list: how many there can be at once, and that they do not disturb others.

const app = useParty(19);
const impatient = useParty(19, undefined, new URL('short-limits-probe.ts', import.meta.url));
const QUESTIONS = Array.from({ length: 5 }, () => ({ label: 'How?' }));

const open = new Set<http.ClientRequest>();
afterEach(() => {
  for (const request of open) request.destroy();
  open.clear();
});

const addressOf = (party: Party) => `${party.address}/host/guests/export`;
interface Download {
  status: number | undefined;
  stop: () => void;
  /** Sends an empty line, which means nothing, but fails once the app has closed the connection. */
  knock: () => void;
  isClosed: () => boolean;
  /** Reads until the first guests have arrived, and then nothing more. */
  begin: () => Promise<void>;
  /** Reads the rest and returns the file, and whether all of it has arrived. */
  finish: () => Promise<{ isWhole: boolean; body: string }>;
}
/** Starts a download and reads nothing of it. */
const start = (party: Party, port = app.port()) =>
  new Promise<Download>((resolve, reject) => {
    const request = http.get({
      ...{ host: '127.0.0.1', port, path: addressOf(party), agent: false },
      headers: { cookie: party.cookie }
    });
    open.add(request);
    request.on('response', (response) => {
      response.on('error', () => {});
      const chunks: Buffer[] = [];
      const collect = () => {
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.resume();
      };
      resolve({
        status: response.statusCode,
        stop: () => request.destroy(),
        knock: () => request.socket?.write('\r\n'),
        isClosed: () => request.socket?.destroyed ?? true,
        begin: () =>
          new Promise((done, fail) => {
            response.on('close', () => fail(new Error('The download has ended')));
            const check = () => {
              // The first line only names the columns. The app sends it before it asks for guests.
              if (!/\r\n./.test(Buffer.concat(chunks).toString())) return;
              response.off('data', check);
              response.pause();
              done();
            };
            collect();
            response.on('data', check);
          }),
        finish: () =>
          new Promise((done) => {
            if (response.listenerCount('data') === 0) collect();
            else response.resume();
            response.on('close', () =>
              done({ isWhole: response.complete, body: Buffer.concat(chunks).toString() })
            );
          })
      });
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
  // Each response belongs to a household with as many people as possible, and the longest names.
  await app.query(
    `with added as (
       insert into household (event_id, position) select $1::uuid, n
       from generate_series(1, 50) n returning id, event_id, position
     ), people as (
       insert into invitee (household_id, name, position, is_child)
       select id, repeat('🎉', 80), n, n > 1 from added, generate_series(1, 10) n
     )
     select 1`,
    [party.id]
  );
  await app.query(
    `update response set household_id = (select id from household
       where household.event_id = response.event_id order by position limit 1)
     where event_id = $1`,
    [party.id]
  );
  const { status, body, bytes } = await read(party);
  expect(status).toBe(200);
  expect(bytes.length).toBeGreaterThan(10_000_000);
  expect(bytes.length).toBeLessThan(12_000_000);
  const rows = parse(body, { bom: true, record_delimiter: '\r\n' }).slice(1);
  expect(rows).toHaveLength(500 * 11);
  expect(rows.map(([number]) => Number(number))).toEqual(
    Array.from({ length: 500 * 11 }, (_, index) => Math.floor(index / 11) + 1)
  );
  // The household stands once for each response.
  expect(rows.filter((row) => row.at(-1) !== '')).toHaveLength(500);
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
  const before = app.output();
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
    // The log names the reason, and nothing of what was asked.
    const lines = app.output().slice(before.length);
    expect(lines).toContain('A guest list was not sent completely: ');
    expect(lines).toContain('code 55P03');
    expect(lines).not.toMatch(/select |params|companion/i);
    for (const { id, publicId } of parties)
      expect([lines.includes(id), lines.includes(publicId)]).toEqual([false, false]);
  } finally {
    await client.query('rollback');
    client.release();
  }
  // Failed downloads give their places back.
  for (const party of parties) expect((await read(party)).status).toBe(200);
});

test.each([
  ['the event is deleted', 'delete from event where id = $1'],
  ['the link is revoked', 'update host_link set revoked_at = now() where event_id = $1'],
  ['the data is due for deletion', 'update event set delete_after = now() where id = $1']
])('a file is never complete when %s in the middle', async (_, change) => {
  const party = await crowded();
  const before = app.output();
  const download = await start(party);
  expect(download.status).toBe(200);
  await app.query(change, [party.id]);
  expect((await download.finish()).isWhole).toBe(false);
  const lines = app.output().slice(before.length);
  expect(lines).toContain('A guest list was not sent completely: no longer allowed');
  for (const secret of [party.id, party.publicId, party.token])
    expect(lines.includes(secret)).toBe(false);
});

test('a file is never complete when the link is revoked during its last piece', async () => {
  const party = await app.invite();
  await app.respond(party.address);
  const client = await app.connect();
  try {
    await client.query('begin');
    await client.query('lock table companion in access exclusive mode');
    const answer = read(party).then(
      () => 'complete',
      () => 'incomplete'
    );
    // The only piece has begun, with a link that was still valid.
    await expect
      .poll(
        async () =>
          (
            await client.query(
              `select 1 from pg_locks where relation = 'companion'::regclass and not granted`
            )
          ).rowCount,
        { interval: 5 }
      )
      .toBe(1);
    await client.query('update host_link set revoked_at = now() where event_id = $1', [party.id]);
    await client.query('commit');
    expect(await answer).toBe('incomplete');
  } finally {
    await client.query('rollback');
    client.release();
  }
});

test('changes in the middle show in what is still to be written', async () => {
  const party = await crowded();
  const download = await start(party);
  // The answers of the first guests are read by now, and those of the last ones are not.
  await download.begin();
  // Everybody here has responded at the same moment, so their order follows the id.
  const [changed, , removed] = await app.query<{ id: string }>(
    'select id from response where event_id = $1 order by created_at desc, id desc limit 3',
    [party.id]
  );
  await app.query('delete from response where id = $1', [removed?.id]);
  await app.query("update response set guest_name = 'Changed' where id = $1", [changed?.id]);
  await app.query('delete from question where id = $1', [party.questions[0]?.id]);
  expect((await app.respond(party.address, { name: 'Late' })).status).toBe(303);
  const { isWhole, body } = await download.finish();
  expect(isWhole).toBe(true);
  const rows = parse(body, { bom: true, record_delimiter: '\r\n' });
  // The number of the removed response stays free. The new one is only in the next file.
  const numbers = new Set(rows.slice(1).map(([number]) => number));
  expect([numbers.size, numbers.has('497'), numbers.has('498')]).toEqual([499, true, false]);
  const last = rows.at(-11) ?? [];
  expect(last[0]).toBe('500');
  expect(last).toContain('Changed');
  expect(body).not.toContain('Late');
  // The deleted question keeps its column, without answers from here on.
  expect(rows[0]?.filter((heading) => heading === 'How?')).toHaveLength(5);
  const column = rows[0]?.indexOf('How?') ?? -1;
  expect(rows[1]?.[column]).not.toBe('');
  expect(last.slice(column, column + 2).map((value) => value === '')).toEqual([true, false]);
});

test('a download that fails before it begins gives its place back', async () => {
  const party = await app.invite();
  const client = await app.connect();
  try {
    await client.query('begin');
    await client.query('lock table question in access exclusive mode');
    // As many as an event has places.
    for (let index = 0; index < 2; index++) expect((await read(party)).status).toBe(500);
  } finally {
    await client.query('rollback');
    client.release();
  }
  expect((await read(party)).status).toBe(200);
});

test('nothing is sent when the link is revoked while a download waits for its turn', async () => {
  const [first, party] = [await app.invite(), await app.invite({}, [{ label: 'Which cake?' }])];
  const client = await app.connect();
  try {
    await client.query('begin');
    await client.query('lock table question in access exclusive mode');
    // The first download waits for the table, and the others for the first one.
    const other = read(first);
    await expect
      .poll(
        async () =>
          (
            await client.query(
              `select 1 from pg_locks where relation = 'question'::regclass and not granted`
            )
          ).rowCount,
        { interval: 5 }
      )
      .toBe(1);
    const answers = Promise.all([read(party), read(party)]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await client.query('update host_link set revoked_at = now() where event_id = $1', [party.id]);
    await client.query('commit');
    for (const { status, body } of await answers) {
      expect(status).toBe(404);
      expect(body).not.toContain('Which cake?');
    }
    await other;
  } finally {
    await client.query('rollback');
    client.release();
  }
  // Both have given their places back.
  await app.query('update host_link set revoked_at = null where event_id = $1', [party.id]);
  expect((await read(party)).status).toBe(200);
});

test('the app disconnects a receiver who takes nothing, and the log says so', async () => {
  const party = await impatient.invite({}, QUESTIONS);
  await impatient.crowd(party);
  const download = await start(party, impatient.port());
  expect(download.status).toBe(200);
  await new Promise((resolve) => setTimeout(resolve, 500));
  download.knock();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(download.isClosed()).toBe(false);
  // Nothing is read, so only the connection itself can tell.
  await expect
    .poll(
      () => {
        download.knock();
        return download.isClosed();
      },
      { timeout: 10_000, interval: 100 }
    )
    .toBe(true);
  expect(impatient.output()).toMatch(
    /^A guest list was not sent completely: the download stood still for too long$/m
  );
  for (const secret of [party.id, party.publicId, party.token])
    expect(impatient.output().includes(secret)).toBe(false);
});
