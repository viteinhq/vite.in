import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { dateState } from '#lib/server/event-state.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { usePostgres } from '../db/postgres.ts';
import { request, submit } from '../http.ts';

const ORIGIN = 'https://party.example';
/** Some requests wait for the database more than once, each time for about three seconds. */
const LIMIT = 20_000;

const postgres = usePostgres(19);
let app: ReturnType<typeof startApp>;
let port: number;
let pool: Pool;
let network: Awaited<ReturnType<typeof startNetwork>>;
let invitation: string;
/** What the form of a guest contains, read before any test slows the database down. */
let dateOf: string;

/** Stands between the app and Postgres. It can stop to forward without closing a connection. */
async function startNetwork(database: { host: string; port: number }) {
  const open = new Set<Socket>();
  const pairs = new Set<[Socket, Socket]>();
  /** Belong to background work. The first message of a connection names its purpose. */
  const background = new Set<Socket>();
  let silent = false;
  let trigger: string | undefined;
  const silence = () => {
    silent = true;
    for (const pair of pairs) for (const socket of pair) socket.pause();
  };
  const server: Server = createServer((client) => {
    const target = connect(database);
    const pair: [Socket, Socket] = [client, target];
    pairs.add(pair);
    open.add(client);
    const forward = (from: Socket, to: Socket) => {
      from.on('data', (chunk: Buffer) => {
        if (from === client && chunk.includes('vitein-jobs')) background.add(client);
        to.write(chunk);
        if (from === client && trigger && chunk.includes(trigger)) {
          trigger = undefined;
          silence();
        }
      });
      from.on('error', () => {});
      from.on('close', () => {
        pairs.delete(pair);
        open.delete(client);
        to.destroy();
      });
    };
    forward(client, target);
    forward(target, client);
    if (silent) for (const socket of pair) socket.pause();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    silence,
    /** Becomes silent right after the app has sent a query with this text. */
    silenceAfter: (text: string) => (trigger = text),
    isSilent: () => silent,
    /** Keeps what the app sends from now on. What Postgres sends still arrives. */
    holdBack() {
      for (const [client] of pairs) client.pause();
    },
    resume() {
      silent = false;
      for (const pair of pairs) for (const socket of pair) socket.resume();
    },
    connections: () => [...open].filter((socket) => !background.has(socket)),
    isOpen: (socket: Socket) => open.has(socket),
    close() {
      for (const pair of pairs) for (const socket of pair) socket.destroy();
      server.close();
    }
  };
}

beforeAll(async () => {
  const url = new URL(await postgres.createDatabase());
  // Without a port, this would reach another database on this computer.
  if (!url.port) throw new Error('The port of the database is missing');
  network = await startNetwork({ host: url.hostname, port: Number(url.port) });
  const address = new URL(url);
  address.hostname = '127.0.0.1';
  address.port = String(network.port);
  port = await freePort();
  app = startApp({ ORIGIN, PORT: String(port), DATABASE_URL: address.href });
  await app.listening;
  pool = new Pool({ connectionString: url.href });
  const event = await createEventWithHostLink(
    drizzle({ client: pool }),
    {
      title: 'Party',
      theme: 'plain',
      locale: 'en',
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      timezone: 'Europe/Zurich',
      hostName: 'Kim',
      status: 'published'
    },
    newToken(),
    30
  );
  if (!event) throw new Error('The event was not created');
  invitation = `/e/${event.publicId}`;
  dateOf = dateState(event);
}, 180_000);

afterAll(async () => {
  await app?.stop();
  await pool?.end();
  network?.close();
});

const respond = (name: string) =>
  submit(
    port,
    invitation,
    { name, status: 'yes', token: newToken(), date_state: dateOf },
    { origin: ORIGIN, accept: 'text/html' }
  );
const visit = () => request(port, { path: invitation, headers: { accept: 'text/html' } });
const names = async () => {
  const { rows } = await pool.query<{ name: string }>('select guest_name as name from response');
  return rows.map(({ name }) => name);
};
const statuses = (answers: { status: number | undefined }[]) => answers.map((it) => it.status);

test('a slow query ends, and nothing is stored', async () => {
  await pool.query(`
    create function wait() returns trigger language plpgsql as
      $$ begin perform pg_sleep(30); return new; end $$;
    create trigger wait before insert on response for each row execute function wait()`);
  try {
    const start = performance.now();
    const { status, body } = await respond('Slow');
    expect(status).toBe(500);
    expect(body).toContain('Please try again later.');
    expect(performance.now() - start).toBeLessThan(LIMIT);
    expect(app.output()).toContain('code 57014');
  } finally {
    await pool.query('drop trigger wait on response; drop function wait()');
  }
  expect(await names()).toEqual([]);
  expect((await respond('Ada')).status).toBe(303);
  expect(await names()).toEqual(['Ada']);
}, 60_000);

test('requests end when the database is silent, and the app recovers by itself', async () => {
  // Opens all connections that the app may have.
  expect(statuses(await Promise.all(Array.from({ length: 30 }, visit)))).not.toContain(500);
  const before = network.connections();
  expect(before).toHaveLength(10);
  network.silence();
  try {
    const start = performance.now();
    const answers = await Promise.all([
      ...Array.from({ length: 10 }, visit),
      ...Array.from({ length: 5 }, () => respond('Lost'))
    ]);
    expect(statuses(answers)).toEqual(answers.map(() => 500));
    expect(performance.now() - start).toBeLessThan(LIMIT);
    expect((await request(port, { path: '/healthz' })).status).toBe(503);
  } finally {
    network.resume();
  }
  await expect
    .poll(async () => (await request(port, { path: '/healthz' })).status, { timeout: LIMIT })
    .toBe(200);
  expect((await visit()).status).toBe(200);
  expect((await respond('Grace')).status).toBe(303);
  expect(await names()).toEqual(['Ada', 'Grace']);
}, 90_000);

test('a connection that was silent within a transaction is not used again', async () => {
  network.silenceAfter('insert into "response"');
  const answer = respond('Lost');
  await expect.poll(network.isSilent, { timeout: LIMIT }).toBe(true);
  const before = network.connections();
  expect(before.length).toBeGreaterThan(0);
  // Longer than the app waits for one query, but not for two.
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  network.resume();
  expect((await answer).status).toBe(500);
  expect((await visit()).status).toBe(200);
  // The one that waited is closed. Others were idle and may stay.
  await expect
    .poll(() => before.filter((socket) => !network.isOpen(socket)).length)
    .toBeGreaterThan(0);
  expect(await names()).toEqual(['Ada', 'Grace']);
}, 60_000);

test.each([
  ['answers', false],
  ['is silent', true]
])(
  'the app ends in time after SIGTERM when the database %s',
  async (_, silent) => {
    const url = new URL(await postgres.createDatabase());
    if (!url.port) throw new Error('The port of the database is missing');
    const own = await startNetwork({ host: url.hostname, port: Number(url.port) });
    const address = new URL(url);
    address.hostname = '127.0.0.1';
    address.port = String(own.port);
    const ownPort = await freePort();
    const ending = startApp({ ORIGIN, PORT: String(ownPort), DATABASE_URL: address.href });
    try {
      await ending.listening;
      // Both kinds of connections are open, some of them idle.
      const checks = Array.from({ length: 5 }, () => request(ownPort, { path: '/healthz' }));
      expect(statuses(await Promise.all(checks))).toEqual(Array(5).fill(200));
      await expect.poll(ending.output, { timeout: LIMIT }).toContain('Expired events deleted');
      expect(own.connections().length).toBeGreaterThan(0);
      if (silent) own.silence();
      const start = performance.now();
      ending.signal('SIGTERM');
      expect(await ending.ended()).toBe(0);
      expect(performance.now() - start).toBeLessThan(silent ? 6_000 : 2_000);
      expect(ending.output()).not.toMatch(/failed|lost|error/i);
    } finally {
      own.close();
      await ending.stop();
    }
  },
  60_000
);

test('the app ends in time when the database falls silent while the background work starts', async () => {
  const url = new URL(await postgres.createDatabase());
  if (!url.port) throw new Error('The port of the database is missing');
  const own = await startNetwork({ host: url.hostname, port: Number(url.port) });
  const address = new URL(url);
  address.hostname = '127.0.0.1';
  address.port = String(own.port);
  // Its first connection waits for an answer, and the next one would open after the time limit.
  own.silenceAfter('vitein-jobs');
  const ownPort = await freePort();
  const ending = startApp({ ORIGIN, PORT: String(ownPort), DATABASE_URL: address.href });
  try {
    await ending.listening;
    await expect.poll(own.isSilent, { timeout: LIMIT }).toBe(true);
    const start = performance.now();
    ending.signal('SIGTERM');
    expect(await ending.ended()).toBe(0);
    // Two seconds, and some time for the process itself.
    expect(performance.now() - start).toBeLessThan(3_500);
  } finally {
    own.close();
    await ending.stop();
  }
}, 60_000);

test('the app ends without an error when Postgres ends the connections at the same moment', async () => {
  const url = new URL(await postgres.createDatabase());
  if (!url.port) throw new Error('The port of the database is missing');
  const own = await startNetwork({ host: url.hostname, port: Number(url.port) });
  const address = new URL(url);
  address.hostname = '127.0.0.1';
  address.port = String(own.port);
  const ownPort = await freePort();
  const ending = startApp({ ORIGIN, PORT: String(ownPort), DATABASE_URL: address.href });
  try {
    await ending.listening;
    const checks = Array.from({ length: 5 }, () => request(ownPort, { path: '/healthz' }));
    expect(statuses(await Promise.all(checks))).toEqual(Array(5).fill(200));
    await expect.poll(ending.output, { timeout: LIMIT }).toContain('Expired events deleted');
    // The goodbye of the app does not arrive, so Postgres still has something to say.
    own.holdBack();
    ending.signal('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const { rows } = await pool.query<{ ended: boolean }>(
      'select pg_terminate_backend(pid) as ended from pg_stat_activity where datname = $1',
      [url.pathname.slice(1)]
    );
    expect(rows.length).toBeGreaterThan(5);
    expect(await ending.ended()).toBe(0);
    expect(ending.output()).not.toMatch(/failed|lost|error/i);
  } finally {
    own.close();
    await ending.stop();
  }
}, 60_000);
