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
    bodySizeLimit: 512 * 1024,
    createCode: undefined,
    operator: undefined,
    poweredBy: true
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

/** What the start says about a value that it does not accept. */
function problemWith(name: string, value: string): string {
  try {
    readConfig({ ...required, [name]: value });
  } catch (error) {
    return error instanceof Error ? error.message : 'something else';
  }
  return 'accepted';
}

test.each([undefined, ''])('everybody may create events when CREATE_CODE is %j', (value) => {
  expect(readConfig({ ...required, CREATE_CODE: value }).createCode).toBeUndefined();
});

test.each([
  ['x'.repeat(12), 'x'.repeat(12)],
  ['🎉'.repeat(200), '🎉'.repeat(200)],
  ['  two words here\t', 'two words here'],
  // The same letter in two spellings.
  ['Glu\u0308hwu\u0308rmchen', 'Gl\u00fchw\u00fcrmchen'],
  ['\u{16126}'.normalize('NFD').repeat(200), '\u{16126}'.repeat(200)]
])('takes CREATE_CODE without what stands around it (%#)', (value, code) => {
  expect(readConfig({ ...required, CREATE_CODE: value }).createCode).toBe(code);
});

test.each([
  ' ',
  ' \t ',
  'hunter2',
  `   ${'x'.repeat(11)}   `,
  'x'.repeat(201),
  'x'.repeat(100_000),
  '🎉'.repeat(11),
  'hunter2-hunter2\nhunter2'
])('rejects a CREATE_CODE without showing it (%#)', (value) => {
  // The example is a command, because somebody could use a finished code.
  expect(problemWith('CREATE_CODE', value)).toBe(
    'CREATE_CODE must have 12 to 200 characters in one line. Create one with this command: openssl rand -hex 16'
  );
});

test.each([undefined, ''])('knows no operator when OPERATOR_CONTACT is %j', (value) => {
  expect(readConfig({ ...required, OPERATOR_CONTACT: value }).operator).toBeUndefined();
});

test.each([
  [
    'Kim Muster <kim@example.com>',
    { name: 'Kim Muster', address: 'kim@example.com', href: 'mailto:kim@example.com' }
  ],
  [
    '  Verein «Fest & Co.»   <fest+info@mail.example.com> ',
    {
      name: 'Verein «Fest & Co.»',
      address: 'fest+info@mail.example.com',
      href: 'mailto:fest%2Binfo@mail.example.com'
    }
  ],
  [
    'Kim <https://example.com/contact?a=b>',
    {
      name: 'Kim',
      address: 'https://example.com/contact?a=b',
      href: 'https://example.com/contact?a=b'
    }
  ],
  [
    'Kim <https://social.example/@kim>',
    {
      name: 'Kim',
      address: 'https://social.example/@kim',
      href: 'https://social.example/@kim'
    }
  ]
])('reads OPERATOR_CONTACT=%s', (value, operator) => {
  expect(readConfig({ ...required, OPERATOR_CONTACT: value }).operator).toEqual(operator);
});

test.each([
  ' ',
  'hunter2',
  'hunter2@example.com',
  '<hunter2@example.com>',
  '\u200b <hunter2@example.com>',
  'hunter2 <>',
  'hunter2 <kim>',
  'hunter2 <kim@>',
  'hunter2 <kim@example.com',
  'hunter2 <kim@example.com> and more',
  'hunter2 <kim@example.com> <kim@example.com>',
  'hunter2 <kim@example.com?subject=a>',
  'hunter2 <kim@example.com, eve@example.com>',
  'hunter2 <mailto:kim@example.com>',
  'hunter2 <http://example.com>',
  'hunter2 <https://>',
  'hunter2 <https://kim:hunter2@example.com>',
  'hunter2 <javascript:alert(1)>',
  'hunter2\n<kim@example.com>',
  'hunter2 <https://example.com/a b>'
])('rejects OPERATOR_CONTACT without showing it (%#)', (value) => {
  expect(problemWith('OPERATOR_CONTACT', value)).toBe(
    'OPERATOR_CONTACT must be a name, followed by an email address or an address with https:// in angle brackets. Example: OPERATOR_CONTACT=Kim Muster <kim@example.com>'
  );
});

test.each([
  [undefined, true],
  ['', true],
  ['on', true],
  ['off', false]
])('takes POWERED_BY=%s', (value, poweredBy) => {
  expect(readConfig({ ...required, POWERED_BY: value }).poweredBy).toBe(poweredBy);
});

test.each(['OFF', 'false', '0', 'no', ' ', 'off '])('rejects POWERED_BY=%j', (value) => {
  expect(problemWith('POWERED_BY', value)).toBe(
    'POWERED_BY must be on or off. Example: POWERED_BY=off'
  );
});
