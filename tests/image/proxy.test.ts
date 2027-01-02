import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import * as schema from '#lib/server/db/schema.ts';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort } from '../app.ts';
import { newResponseInput, respondTo } from '../response.ts';
import { request } from '../http.ts';
import { docker, waitFor } from './docker.ts';

// An assertion that fails prints its values. So none of them contains a token.

const root = path.resolve(import.meta.dirname, '../..');
const id = `vitein-proxy-${randomBytes(4).toString('hex')}`;
const [db, app, proxy] = [`${id}-db`, `${id}-app`, `${id}-caddy`];
/** Caddy creates its own certificate for such a name and asks nobody for one. */
const HOST = 'party.localhost';
/** Where Caddy keeps the root certificate that it has signed the other one with. */
const ROOT_CERTIFICATE = '/data/caddy/pki/authorities/local/root.crt';

let folder: string;
let httpPort: number;
let httpsPort: number;
let pool: Pool;
/** The only certificate that the requests of this test trust. */
let ca: string;

/** Sends a request through the proxy the way a browser does. */
function visit(address: string, form?: Record<string, string>, referer?: string) {
  return new Promise<{ status?: number; location?: string; body: string }>((resolve, reject) => {
    const outgoing = https.request(
      {
        ...{ host: '127.0.0.1', port: httpsPort, servername: HOST, ca },
        ...{ path: address, method: form ? 'POST' : 'GET', agent: false },
        headers: {
          host: HOST,
          ...(referer && { referer }),
          ...(form && {
            origin: `https://${HOST}`,
            accept: 'text/html',
            'content-type': 'application/x-www-form-urlencoded'
          })
        }
      },
      (answer) => {
        let body = '';
        answer.setEncoding('utf8');
        answer.on('data', (chunk: string) => (body += chunk));
        answer.on('end', () =>
          resolve({ status: answer.statusCode, location: answer.headers.location, body })
        );
      }
    );
    outgoing.on('error', reject);
    outgoing.end(form && new URLSearchParams(form).toString());
  });
}

beforeAll(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'vitein-proxy-'));
  const guide = readFileSync(path.join(root, 'docs/betrieb.md'), 'utf8');
  const example = /```caddyfile\n([\s\S]*?)```/.exec(guide)?.[1];
  if (!example?.includes('example.com {')) throw new Error('The example is missing');
  // Nothing but the address changes.
  writeFileSync(path.join(folder, 'Caddyfile'), example.replace('example.com {', `${HOST} {`));

  const ports = [await freePort(), await freePort(), await freePort()] as const;
  [httpPort, httpsPort] = ports;
  await Promise.all([
    docker(['build', '--tag', id, root]),
    // The app and the proxy share the network of this container, as if all ran on one computer.
    docker([
      ...['run', '--detach', '--name', db, '--env', 'POSTGRES_PASSWORD=test'],
      ...['--publish', `127.0.0.1:${ports[0]}:80`, '--publish', `127.0.0.1:${ports[1]}:443`],
      ...['--publish', `127.0.0.1:${ports[2]}:5432`, 'postgres:19-alpine']
    ])
  ]);
  pool = new Pool({
    connectionString: `postgres://postgres:test@127.0.0.1:${ports[2]}/postgres`
  });
  pool.on('error', () => {});
  await waitFor('Postgres starts', async () => Boolean(await pool.query('select 1')));
  await docker([
    ...['run', '--detach', '--name', app, '--network', `container:${db}`],
    ...['--env', `ORIGIN=https://${HOST}`],
    ...['--env', 'DATABASE_URL=postgres://postgres:test@127.0.0.1:5432/postgres', id]
  ]);
  await docker([
    ...['run', '--detach', '--name', proxy, '--network', `container:${db}`],
    ...['--volume', `${folder}:/etc/caddy:ro`, 'caddy:2-alpine']
  ]);
  await waitFor('the proxy has a root certificate', async () => {
    ca = await docker(['exec', proxy, 'cat', ROOT_CERTIFICATE]);
    return ca.endsWith('-----END CERTIFICATE-----');
  });
  await waitFor('the proxy reaches the app', async () => (await visit('/healthz')).status === 200);
}, 600_000);

afterAll(async () => {
  await pool?.end();
  await docker(['rm', '--force', '--volumes', proxy, app, db]).catch(() => {});
  await docker(['image', 'rm', '--force', id]).catch(() => {});
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

test('the proxy of the guide keeps secret links out of its log', async () => {
  const [host, guest, unknown] = [newToken(), newToken(), newToken()];
  const household = newToken();
  const database = drizzle({ client: pool });
  const event = await createEventWithHostLink(
    database,
    {
      title: 'Party',
      theme: 'plain',
      locale: 'en',
      startsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      timezone: 'Europe/Zurich',
      hostName: 'Kim',
      status: 'published'
    },
    host,
    30
  );
  const page = `/e/${event?.publicId}`;
  await respondTo(database, event?.publicId ?? '', guest, newResponseInput());
  const [family] = await database
    .insert(schema.household)
    .values({ eventId: event?.id ?? '', position: 1 })
    .returning();
  await database
    .insert(schema.invitee)
    .values({ householdId: family?.id ?? '', name: 'Ada', position: 1 });
  await database.insert(schema.guestLink).values({
    ...{ eventId: event?.id ?? '', householdId: family?.id, tokenHash: hashToken(household) }
  });
  const links = [`/h/${host}`, `/r/${guest}`, `/p/${household}`];

  // The first visit may come without https. The proxy answers it on its own.
  for (const link of links) {
    const { status, headers } = await request(httpPort, { path: link, headers: { host: HOST } });
    expect(status).toBe(308);
    expect(headers.location === `https://${HOST}${link}`).toBe(true);
  }
  expect((await visit(`/h/${host}`)).location).toBe(`${page}/host`);
  expect((await visit(`/r/${guest}`)).location).toBe(`${page}/reply`);
  expect((await visit(`/p/${household}`)).location).toBe(`${page}/personal`);

  // The language switch on the page about an unknown link.
  const { status, body } = await visit(`/h/${unknown}`);
  expect(status).toBe(404);
  const target = /name="page" value="([^"]*)"/.exec(body)?.[1] ?? '';
  expect(target).toBe('/');
  expect((await visit('/locale', { locale: 'de-CH', page: target })).location).toBe(
    `https://${HOST}/`
  );
  // A form that names the address nevertheless leads back to it.
  for (const link of links) {
    const { location } = await visit('/locale', { locale: 'de-CH', page: link });
    expect(location === `https://${HOST}${link}`).toBe(true);
  }

  const spellings = [
    ...links,
    ...[`/h/${host}/`, `/h/${host}/__data.json?a=b`, `/h/${host}?a=b`, `//h/${host}`],
    ...[
      `/%68/${host}`,
      `/%72/${guest}`,
      `/%70/${household}`,
      `/P/${household}`,
      `/%50/${household}`,
      `/p%2F${household}`,
      `/H/${host}`,
      `/%48/${host}`,
      `/h%2F${host}`,
      `/h%2f${host}`
    ],
    // Other characters that separate the parts of an address.
    ...[`/\\h\\${host}`, `/h\\${host}`, `/h%5C${host}`, `/%5ch%5c${host}`, `/%2Fr%2F${guest}`],
    // Links inside of another address.
    ...[
      `/?next=/h/${host}`,
      `/?next=%2Fh%2F${host}`,
      `/locale?a=b&next=https%3A%2F%2F${HOST}%2Fr%2F${guest}`,
      `/?next=%5C%68%5C${host}`
    ],
    // Encoded more than once.
    ...[`/%2568/${host}`, `/h%252F${host}`, `/?next=%25252Fr%25252F${guest}`],
    ...[`/%2570/${household}`, `/?next=%2Fp%2F${household}`, `/p/${household}/__data.json`]
  ];
  for (const address of spellings) await visit(address);
  // The app keeps browsers from sending this, other programs may do so.
  const referers = links.map((link) => `https://${HOST}${link}`);
  for (const referer of referers) await visit('/e/referer', undefined, referer);
  // The proxy logs in another place when the app does not answer.
  await docker(['stop', '--timeout', '35', app]);
  for (const address of spellings) expect((await visit(address)).status).toBe(502);
  for (const referer of referers) await visit('/e/referer', undefined, referer);
  await visit('/e/visible');
  await waitFor('the log is complete', async () =>
    (await docker(['logs', proxy])).includes('visible')
  );

  const lines = (await docker(['logs', proxy])).split('\n');
  const revealing = lines.filter((line) =>
    [host, guest, household, unknown].some((it) => line.includes(it))
  );
  expect(revealing.length).toBe(0);
  // Proves that every kind of entry exists.
  const has = (...parts: string[]) =>
    lines.some((line) => parts.every((part) => line.includes(part)));
  expect(has('http.log.access', '"uri":"/h/-"', '"status":303')).toBe(true);
  expect(has('http.log.access', '"uri":"/r/-"', '"status":303')).toBe(true);
  expect(has('http.log.access', '"uri":"/p/-"', '"status":303')).toBe(true);
  expect(has('http.log.error', '"uri":"/h/-"')).toBe(true);
  expect(has('http.log.access', '"uri":"/?next=/h/-"')).toBe(true);
  expect(has('http.log.access', '"uri":"/e/referer"', '"status":404')).toBe(true);
  expect(has('http.log.error', '"uri":"/e/referer"')).toBe(true);
  expect(has('http.log.access', `"Location":["https://${HOST}/h/-"]`, '"status":303')).toBe(true);
  expect(has('http.log.access', `"Location":["https://${HOST}/r/-"]`, '"status":308')).toBe(true);
  expect(has('http.log.access', `"Location":["${page}/host"]`)).toBe(true);
}, 120_000);
