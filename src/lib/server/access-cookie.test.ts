import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readCookie, writeCookie } from '#lib/server/access-cookie.ts';
import { newToken } from '#lib/server/token.ts';

// An assertion that fails prints its values. So none of them contains a token.

const HOUR = 60 * 60 * 1000;
const token = newToken();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-06-01T12:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});
const isDue = (value: string) => {
  const cookie = readCookie(value);
  expect(cookie?.token === token).toBe(true);
  return cookie?.isDue;
};

test('a cookie is due for renewal a day after it was set', () => {
  const value = writeCookie(token, 30 * 24 * 60 * 60);
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(24 * HOUR - 1000);
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(isDue(value)).toBe(true);
});

test('a cookie is due for renewal in its last two days, however new it is', () => {
  const value = writeCookie(token, 60 * 60 * 60);
  vi.advanceTimersByTime(12 * HOUR - 1000);
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(2000);
  expect(isDue(value)).toBe(true);
  expect(isDue(writeCookie(token, 60))).toBe(true);
});

test('times that cannot be right only lead to a renewal', () => {
  const now = Date.now() / 1000;
  const end = now + 30 * 24 * 60 * 60;
  expect(isDue(`${token}.${now}.${end}`)).toBe(false);
  for (const times of [
    ...['', '.', '..', '.x.y', `.${now}`, `.${now}.`, `..${end}`],
    ...[`.${now}.${end}.1`, `.${now}.${end} `, `.${now + 1}.${end}`, `.-1.${end}`],
    ...[`.1e9.${end}`, `.${now}.${'9'.repeat(400)}`, `.${end}.${now}`]
  ]) {
    expect({ times, isDue: isDue(token + times) }).toEqual({ times, isDue: true });
  }
});

test('only a value that starts with a token is a cookie', () => {
  const times = writeCookie(token, 1_000_000).slice(token.length);
  for (const value of [undefined, '', '.', times, `x${token}${times}`, token.slice(1) + times]) {
    expect(readCookie(value) === undefined).toBe(true);
  }
});
