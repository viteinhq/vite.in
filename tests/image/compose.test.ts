import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort } from '../app.ts';
import { request, submit } from '../http.ts';
import { docker, waitFor } from './docker.ts';

const root = path.resolve(import.meta.dirname, '../..');
const project = `vitein-test-${randomBytes(4).toString('hex')}`;
const settings = {
  ORIGIN: 'https://party.example',
  POSTGRES_PASSWORD: randomBytes(16).toString('hex')
};

/** Uses exactly these settings, never the .env file of the developer. */
function compose(args: string[], env: Record<string, string> = settings) {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(clean)) {
    if (/^(ORIGIN|PORT|POSTGRES_PASSWORD|RETENTION_DAYS|BODY_SIZE_LIMIT|COMPOSE_.*)$/.test(name)) {
      delete clean[name];
    }
  }
  const file = path.join(root, 'compose.yaml');
  return docker(
    ['compose', '--file', file, '--env-file', '/dev/null', '--project-name', project, ...args],
    { ...clean, ...env }
  );
}

afterAll(async () => {
  await compose(['down', '--volumes', '--rmi', 'local', '--timeout', '5']);
}, 60_000);

test.each(['ORIGIN', 'POSTGRES_PASSWORD'])('compose.yaml has no default for %s', async (name) => {
  const env = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== name));
  await expect(compose(['config'], env)).rejects.toThrow(`${name} is missing`);
});

test('compose.yaml publishes only the port of the app, and only on this computer', async () => {
  const { services } = JSON.parse(await compose(['config', '--format', 'json'])) as {
    services: Record<string, { ports?: { host_ip?: string }[] }>;
  };
  expect(services.db?.ports).toBeUndefined();
  expect(services.app?.ports).toMatchObject([{ host_ip: '127.0.0.1' }]);
});

test('compose.yaml starts the app and Postgres until both are healthy', async () => {
  const port = await freePort();
  await compose(['up', '--build', '--detach', '--wait', '--wait-timeout', '120'], {
    ...settings,
    PORT: String(port)
  });
  expect((await request(port, { path: '/healthz' })).status).toBe(200);
  expect((await request(port)).status).toBe(200);

  // A violated rule of the database. Its log names the rule, but nothing about the guest.
  const psql = (command: string) =>
    compose([
      ...['exec', '--no-TTY', 'db', 'psql', '--username=vitein', '--dbname=vitein'],
      ...['--command', command]
    ]);
  await psql(
    `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after)
     values ('party', 'Party', 'plain', 'en', now() + interval '1 day', 'Europe/Zurich', 'Kim', 'published', now() + interval '9 days')`
  );
  await psql('alter table response add constraint probe_check check (length(guest_name) < 5)');
  const token = newToken();
  // The form names the date that it was opened for.
  const { body } = await request(port, { path: '/e/party' });
  const state = /name="date_state" value="([^"]+)"/.exec(body)?.[1] ?? '';
  expect(state).not.toBe('');
  const { status } = await submit(
    port,
    '/e/party',
    { token, date_state: state, name: 'Secret guest', status: 'yes', note: 'Secret note' },
    { origin: settings.ORIGIN, accept: 'text/html' }
  );
  expect(status).toBe(500);
  await waitFor('Postgres logs the error', async () =>
    (await compose(['logs', 'db'])).includes('violates check constraint "probe_check"')
  );
  const log = await compose(['logs']);
  expect(log).not.toMatch(/Secret (guest|note)|Failing row/);
  expect(log.includes(hashToken(token)) || log.includes(token)).toBe(false);
}, 600_000);
