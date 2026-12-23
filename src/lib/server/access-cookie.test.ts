import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readCookie, writeCookie } from '#lib/server/access-cookie.ts';
import { newToken } from '#lib/server/token.ts';

// An assertion that fails prints its values. So none of them contains a token.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const token = newToken();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-06-01T12:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});
const inTime = (time: number) => new Date(Date.now() + time);
/** Without a date, the event is deleted before the cookie ends. */
const isDue = (value: string, deleteAfter = new Date(0)) => {
  const cookie = readCookie(value);
  expect(cookie?.token === token).toBe(true);
  return cookie?.isDue(deleteAfter);
};

test('a cookie is due for renewal a day after it was set', () => {
  const value = writeCookie(token, inTime(30 * DAY)).value;
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(24 * HOUR - 1000);
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(isDue(value)).toBe(true);
});

test('a cookie is due for renewal in its last two days, however new it is', () => {
  const value = writeCookie(token, inTime(60 * HOUR)).value;
  vi.advanceTimersByTime(12 * HOUR - 1000);
  expect(isDue(value)).toBe(false);
  vi.advanceTimersByTime(2000);
  expect(isDue(value)).toBe(true);
  expect(isDue(writeCookie(token, inTime(60_000)).value)).toBe(true);
});

test('a cookie is due for renewal when the event is deleted later than it ends', () => {
  const deleteAfter = inTime(30 * DAY + 999);
  const { value, maxAge } = writeCookie(token, deleteAfter);
  expect(maxAge).toBe((30 * DAY) / 1000);
  vi.advanceTimersByTime(HOUR);
  // Rounding alone never leads to a renewal.
  expect(isDue(value, deleteAfter)).toBe(false);
  expect(isDue(value, new Date(deleteAfter.getTime() + 30_000))).toBe(false);
  expect(isDue(value, new Date(deleteAfter.getTime() + 2 * 60_000))).toBe(true);
  expect(isDue(value, new Date(deleteAfter.getTime() - 20 * DAY))).toBe(false);
});

test('a cookie lasts 400 days at most, and a later date does not renew it again', () => {
  const deleteAfter = inTime(700 * DAY);
  const { value, maxAge } = writeCookie(token, deleteAfter);
  expect(maxAge).toBe((400 * DAY) / 1000);
  for (let hour = 0; hour < 24; hour++) {
    expect(isDue(value, deleteAfter)).toBe(false);
    vi.advanceTimersByTime(HOUR);
  }
  expect(isDue(value, deleteAfter)).toBe(true);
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
  const times = writeCookie(token, inTime(10 * DAY)).value.slice(token.length);
  for (const value of [undefined, '', '.', times, `x${token}${times}`, token.slice(1) + times]) {
    expect(readCookie(value) === undefined).toBe(true);
  }
});
