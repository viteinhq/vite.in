import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { PROJECT_URL } from '#lib/brand.ts';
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

/** What an operator may add. The code only exists in this test. */
const optional = {
  CREATE_CODE: randomBytes(16).toString('hex'),
  OPERATOR_CONTACT: 'Kim Muster <kim@example.com>',
  POWERED_BY: 'off'
};
const SETTINGS = [
  ...['ORIGIN', 'PORT', 'POSTGRES_PASSWORD', 'RETENTION_DAYS', 'BODY_SIZE_LIMIT'],
  ...Object.keys(optional)
];

/** Uses exactly these settings, never the .env file of the developer. */
function compose(args: string[], env: Record<string, string> = settings) {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(clean)) {
    if (SETTINGS.includes(name) || name.startsWith('COMPOSE_')) delete clean[name];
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

test('compose.yaml passes on what an operator may add, and nothing when it is missing', async () => {
  const environment = async (env: Record<string, string>) => {
    const { services } = JSON.parse(await compose(['config', '--format', 'json'], env)) as {
      services: Record<string, { environment: Record<string, string> }>;
    };
    return services.app?.environment;
  };
  expect(await environment({ ...settings, ...optional })).toMatchObject(optional);
  expect(await environment(settings)).toMatchObject({
    ...{ CREATE_CODE: '', OPERATOR_CONTACT: '', POWERED_BY: '' }
  });
});

test('compose.yaml starts the app and Postgres until both are healthy', async () => {
  const port = await freePort();
  const up = (more: Record<string, string>, ...args: string[]) =>
    compose(['up', ...args, '--detach', '--wait', '--wait-timeout', '120'], {
      ...{ ...settings, PORT: String(port) },
      ...more
    });
  await up(optional, '--build');
  expect((await request(port, { path: '/healthz' })).status).toBe(200);
  expect((await request(port)).status).toBe(200);
  const newEvent = `/new?form=${randomUUID()}`;
  const [asks, privacy] = [
    await request(port, { path: newEvent }),
    await request(port, { path: '/privacy' })
  ];
  expect(asks.body).toContain('name="code"');
  expect(asks.body).toContain('kim@example.com');
  expect(privacy.body).toContain('Kim Muster');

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
  expect(body).not.toContain(PROJECT_URL);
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
  expect(log.includes(optional.CREATE_CODE)).toBe(false);

  // A wrong value ends the start with an explanation that does not repeat it.
  for (const [name, reason] of [
    ['CREATE_CODE', 'must have 12 to 200 characters'],
    ['OPERATOR_CONTACT', 'must be a name'],
    ['POWERED_BY', 'must be on or off']
  ] as const) {
    const failed = await compose(['run', '--rm', '--no-TTY', '--no-deps', 'app'], {
      ...{ ...settings, PORT: String(port) },
      [name]: 'hunter2'
    }).catch((error: Error & { stderr?: string }) => error.stderr ?? '');
    expect(failed).toContain(`${name} ${reason}`);
    expect(failed).not.toContain('hunter2');
  }

  // The same instance without all of them.
  await up({});
  const [form, invitation] = [
    await request(port, { path: newEvent }),
    await request(port, { path: '/e/party' })
  ];
  expect(form.body).toContain('name="title"');
  expect(form.body).not.toContain('name="code"');
  expect(invitation.body).toContain(PROJECT_URL);
}, 600_000);
