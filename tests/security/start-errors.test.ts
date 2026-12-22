import { expect, test } from 'vitest';
import { startApp } from '../app.ts';

const PASSWORD = 'hunter2';

test.each([
  ['without DATABASE_URL', undefined, 'DATABASE_URL is missing'],
  [
    'with a wrong address',
    `mysql://app:${PASSWORD}@127.0.0.1/vitein`,
    'DATABASE_URL is not a valid'
  ],
  // Nothing listens on port 1.
  [
    'without a reachable database',
    `postgres://app:${PASSWORD}@127.0.0.1:1/vitein`,
    'The database could not be migrated (code ECONNREFUSED)'
  ]
])('a start %s fails without showing the password', async (_, databaseUrl, message) => {
  const app = startApp(databaseUrl);
  expect(await app.exited).toBe(1);
  expect(app.output()).toContain(message);
  expect(app.output()).not.toContain('Listening on');
  expect(app.output()).not.toContain(PASSWORD);
});
