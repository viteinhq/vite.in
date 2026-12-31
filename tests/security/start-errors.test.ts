import { expect, test } from 'vitest';
import { freePort, startApp } from '../app.ts';

const PASSWORD = 'hunter2';
const ORIGIN = 'http://localhost:3000';
// Nothing listens on port 1.
const DATABASE_URL = `postgres://app:${PASSWORD}@127.0.0.1:1/vitein`;

test.each([
  ['without ORIGIN', { DATABASE_URL }, 'ORIGIN is missing. Example: ORIGIN=https://'],
  [
    'with ORIGIN=example.ch',
    { ORIGIN: 'example.ch', DATABASE_URL },
    'ORIGIN must be a full address that starts with http:// or https:// and has no path. Example: ORIGIN=https://'
  ],
  [
    'with a password in ORIGIN',
    { ORIGIN: `https://app:${PASSWORD}@example.ch`, DATABASE_URL },
    'ORIGIN must be a full address'
  ],
  ['with a wrong PORT', { ORIGIN, DATABASE_URL, PORT: '0' }, 'PORT must be a whole number'],
  [
    'with a wrong BODY_SIZE_LIMIT',
    { ORIGIN, DATABASE_URL, BODY_SIZE_LIMIT: '12 MB' },
    'BODY_SIZE_LIMIT must be a number of bytes'
  ],
  [
    'with a wrong RETENTION_DAYS',
    { ORIGIN, DATABASE_URL, RETENTION_DAYS: '0' },
    'RETENTION_DAYS must be a whole number'
  ],
  [
    'with a wrong KEEP_ALIVE_TIMEOUT',
    { ORIGIN, DATABASE_URL, KEEP_ALIVE_TIMEOUT: PASSWORD },
    'KEEP_ALIVE_TIMEOUT must be a whole number of seconds'
  ],
  [
    'with a CREATE_CODE that is too short',
    { ORIGIN, DATABASE_URL, CREATE_CODE: PASSWORD },
    'CREATE_CODE must have 12 to 200 characters in one line. Create one with this command: openssl rand -hex 16'
  ],
  [
    'with a wrong OPERATOR_CONTACT',
    { ORIGIN, DATABASE_URL, OPERATOR_CONTACT: `Kim <${PASSWORD}>` },
    'OPERATOR_CONTACT must be a name, followed by an email address'
  ],
  [
    'with a wrong POWERED_BY',
    { ORIGIN, DATABASE_URL, POWERED_BY: PASSWORD },
    'POWERED_BY must be on or off'
  ],
  ['without DATABASE_URL', { ORIGIN }, 'DATABASE_URL is missing'],
  [
    'with a wrong address',
    { ORIGIN, DATABASE_URL: `mysql://app:${PASSWORD}@127.0.0.1/vitein` },
    'DATABASE_URL is not a valid'
  ],
  [
    'without a reachable database',
    { ORIGIN, DATABASE_URL },
    'The database could not be migrated (code ECONNREFUSED)'
  ]
])('a start %s fails without showing the password', async (_, settings, message) => {
  const app = startApp({ PORT: String(await freePort()), ...settings });
  expect(await app.ended()).toBe(1);
  expect(app.output()).toContain(message);
  expect(app.output()).not.toContain('Listening on');
  expect(app.output()).not.toContain(PASSWORD);
});
