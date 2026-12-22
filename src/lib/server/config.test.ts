import { describe, expect, test } from 'vitest';
import { readConfig } from '#lib/server/config.ts';

const DATABASE_URL = 'postgres://app:hunter2@db:5432/vitein';

test('reads both settings', () => {
  expect(readConfig({ DATABASE_URL, RETENTION_DAYS: '90' })).toEqual({
    databaseUrl: DATABASE_URL,
    retentionDays: 90
  });
});

test.each([undefined, ''])('keeps guest data for 30 days when RETENTION_DAYS is %j', (value) => {
  expect(readConfig({ DATABASE_URL, RETENTION_DAYS: value }).retentionDays).toBe(30);
});

test.each(['1', '365'])('accepts the limit RETENTION_DAYS=%s', (value) => {
  expect(readConfig({ DATABASE_URL, RETENTION_DAYS: value }).retentionDays).toBe(Number(value));
});

test.each(['0', '366', '-1', '1.5', '30d', '1e2', ' '])('rejects RETENTION_DAYS=%j', (value) => {
  expect(() => readConfig({ DATABASE_URL, RETENTION_DAYS: value })).toThrow(
    'RETENTION_DAYS must be a whole number from 1 to 365. Example: RETENTION_DAYS=30'
  );
});

test.each([undefined, ''])('rejects the missing DATABASE_URL %j', (value) => {
  expect(() => readConfig({ DATABASE_URL: value })).toThrow(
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
      readConfig({ DATABASE_URL: value });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('DATABASE_URL is not a valid Postgres address');
    expect(message).not.toContain('hunter2');
  });
});
