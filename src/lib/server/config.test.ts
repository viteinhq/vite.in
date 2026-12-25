import { describe, expect, test } from 'vitest';
import { readConfig } from '#lib/server/config.ts';

const ORIGIN = 'https://example.com';
const DATABASE_URL = 'postgres://app:hunter2@db:5432/vitein';
const required = { ORIGIN, DATABASE_URL };

test('reads the settings', () => {
  expect(readConfig({ ...required, RETENTION_DAYS: '90' })).toEqual({
    origin: ORIGIN,
    databaseUrl: DATABASE_URL,
    retentionDays: 90,
    dataDir: '/data',
    bodySizeLimit: 512 * 1024
  });
});

test.each([undefined, ''])('keeps guest data for 30 days when RETENTION_DAYS is %j', (value) => {
  expect(readConfig({ ...required, RETENTION_DAYS: value }).retentionDays).toBe(30);
});

test.each(['1', '365'])('accepts the limit RETENTION_DAYS=%s', (value) => {
  expect(readConfig({ ...required, RETENTION_DAYS: value }).retentionDays).toBe(Number(value));
});

test.each(['0', '366', '-1', '1.5', '30d', '1e2', ' '])('rejects RETENTION_DAYS=%j', (value) => {
  expect(() => readConfig({ ...required, RETENTION_DAYS: value })).toThrow(
    'RETENTION_DAYS must be a whole number from 1 to 365. Example: RETENTION_DAYS=30'
  );
});

test.each([undefined, ''])('rejects the missing DATABASE_URL %j', (value) => {
  expect(() => readConfig({ ORIGIN, DATABASE_URL: value })).toThrow(
    'DATABASE_URL is missing. Example: DATABASE_URL=postgres://'
  );
});

describe('an invalid DATABASE_URL', () => {
  test.each([
    'mysql://app:hunter2@db/vitein',
    'app:hunter2@db/vitein',
    'postgres://app:hunter2@:x'
  ])('is rejected without showing the password (%#)', (value) => {
    let message = '';
    try {
      readConfig({ ORIGIN, DATABASE_URL: value });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('DATABASE_URL is not a valid Postgres address');
    expect(message).not.toContain('hunter2');
  });
});

test.each([
  ['http://a.localhost:3001', 'http://a.localhost:3001'],
  ['https://example.com/', 'https://example.com'],
  ['HTTPS://Example.com:443', 'https://example.com'],
  ['http://[::1]:3000', 'http://[::1]:3000']
])('accepts ORIGIN=%s', (value, origin) => {
  expect(readConfig({ ...required, ORIGIN: value }).origin).toBe(origin);
});

test.each([undefined, ''])('rejects the missing ORIGIN %j', (value) => {
  expect(() => readConfig({ ...required, ORIGIN: value })).toThrow(
    'ORIGIN is missing. Example: ORIGIN=https://example.com'
  );
});

test.each([
  'example.ch',
  'localhost:3000',
  'ftp://example.ch',
  'https:example.ch',
  'https://',
  'https://example.ch/party',
  'https://example.ch?a=b',
  'https://example.ch#a',
  'https://user:hunter2@example.ch',
  'https://example.ch:99999',
  'https://example.ch, https://example.com',
  ' https://example.ch'
])('rejects ORIGIN=%s', (value) => {
  expect(() => readConfig({ ...required, ORIGIN: value })).toThrow(
    /^ORIGIN must be a full address that starts with http:\/\/ or https:\/\/ and has no path\. Example: ORIGIN=https:\/\/example\.com$/
  );
});

test.each([undefined, '1', '3000', '65535'])('accepts PORT=%s', (value) => {
  expect(() => readConfig({ ...required, PORT: value })).not.toThrow();
});

test.each(['', '0', '65536', '-1', '3000.5', '0x50', 'http'])('rejects PORT=%j', (value) => {
  expect(() => readConfig({ ...required, PORT: value })).toThrow(
    'PORT must be a whole number from 1 to 65535. Example: PORT=3000'
  );
});

test.each(['KEEP_ALIVE_TIMEOUT', 'HEADERS_TIMEOUT'])('checks %s', (name) => {
  for (const value of [undefined, '', '0', '5', '65']) {
    expect(() => readConfig({ ...required, [name]: value })).not.toThrow();
  }
  for (const value of ['-1', '1.5', '5s', ' ', 'hunter2']) {
    expect(() => readConfig({ ...required, [name]: value })).toThrow(
      new Error(`${name} must be a whole number of seconds. Example: ${name}=60`)
    );
  }
});

test('checks what systemd sets for socket activation', () => {
  for (const value of [undefined, '0', String(process.pid)]) {
    expect(() => readConfig({ ...required, LISTEN_PID: value })).not.toThrow();
  }
  for (const value of ['', '1', 'hunter2']) {
    expect(() => readConfig({ ...required, LISTEN_PID: value })).toThrow(
      new Error('LISTEN_PID must be 0 or the process ID of the app. Example: LISTEN_PID=0')
    );
  }
  for (const value of [undefined, '', '0', '1']) {
    expect(() => readConfig({ ...required, LISTEN_FDS: value })).not.toThrow();
  }
  expect(() => readConfig({ ...required, LISTEN_FDS: '2' })).toThrow(
    new Error('LISTEN_FDS must be 0 or 1. Example: LISTEN_FDS=1')
  );
});

test.each([undefined, '1', '524288', '512K', '12M', '1g'])(
  'accepts BODY_SIZE_LIMIT=%s',
  (value) => {
    expect(() => readConfig({ ...required, BODY_SIZE_LIMIT: value })).not.toThrow();
  }
);

test.each(['', '0', '0M', 'M', '12MB', '1.5M', '-1', 'Infinity'])(
  'rejects BODY_SIZE_LIMIT=%j',
  (value) => {
    expect(() => readConfig({ ...required, BODY_SIZE_LIMIT: value })).toThrow(
      'BODY_SIZE_LIMIT must be a number of bytes, or one with K, M or G. Example: BODY_SIZE_LIMIT=12M'
    );
  }
);

test.each([
  ['1', 1],
  ['512K', 512 * 1024],
  ['12M', 12 * 1024 * 1024],
  ['1g', 1024 ** 3]
])('reads BODY_SIZE_LIMIT=%s like the Node adapter', (value, bytes) => {
  expect(readConfig({ ...required, BODY_SIZE_LIMIT: value }).bodySizeLimit).toBe(bytes);
});

test.each([
  [undefined, '/data'],
  ['', '/data'],
  ['/srv/vitein/', '/srv/vitein'],
  ['/srv/a b/../c', '/srv/c']
])('takes DATA_DIR=%s', (value, dataDir) => {
  expect(readConfig({ ...required, DATA_DIR: value }).dataDir).toBe(dataDir);
});

test.each(['data', './data', '../data', ' /data', '~/data', '/data\0'])(
  'rejects DATA_DIR=%j',
  (value) => {
    expect(() => readConfig({ ...required, DATA_DIR: value })).toThrow(
      new Error('DATA_DIR must be the full path of a folder. Example: DATA_DIR=/data')
    );
  }
);
