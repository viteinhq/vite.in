import { expect, test } from 'vitest';
import {
  formatEventDate,
  formatEventTime,
  isTimeZone,
  toInstant,
  toLocal
} from '#lib/event-time.ts';

test.each([
  ['before the clocks go forward', '2027-03-27T17:00:00Z'],
  ['after the clocks go forward', '2027-03-28T16:00:00Z'],
  ['before the clocks go back', '2027-10-30T16:00:00Z'],
  ['after the clocks go back', '2027-10-31T17:00:00Z']
])('18:00 in Zurich stays 18:00 %s', (_, instant) => {
  expect(formatEventTime(new Date(instant), 'Europe/Zurich', 'de-CH')).toBe('18:00');
});

test('uses the time zone of the event', () => {
  expect(formatEventTime(new Date('2027-03-27T17:00:00Z'), 'Asia/Tokyo', 'de-CH')).toBe('02:00');
});

test.each([
  ['Europe/Zurich', 'de-CH', 'Samstag, 27. März 2027'],
  ['Asia/Tokyo', 'de-CH', 'Sonntag, 28. März 2027'],
  ['Europe/Zurich', 'en-GB', 'Saturday, 27 March 2027'],
  ['Asia/Tokyo', 'en-GB', 'Sunday, 28 March 2027']
])('shows the date in %s for %s', (timeZone, locale, date) => {
  expect(formatEventDate(new Date('2027-03-27T17:00:00Z'), timeZone, locale)).toBe(date);
});

test.each(['Europe/Zurich', 'Europe/Kyiv', 'America/Argentina/Buenos_Aires', 'UTC'])(
  'knows the time zone %s',
  (timeZone) => {
    expect(isTimeZone(timeZone)).toBe(true);
  }
);

test.each(['', 'Mars/Phobos', '+01:00', '-05', ' Europe/Zurich', 'Europe/Zurich\n', 'local'])(
  'does not accept %j as a time zone',
  (timeZone) => {
    expect(isTimeZone(timeZone)).toBe(false);
  }
);

test.each([
  ['2027-06-12', '18:00', 'Europe/Zurich', '2027-06-12T16:00:00.000Z'],
  ['2027-01-12', '18:00', 'Europe/Zurich', '2027-01-12T17:00:00.000Z'],
  // The last minute before a change and the first one after it.
  ['2027-03-28', '01:59', 'Europe/Zurich', '2027-03-28T00:59:00.000Z'],
  ['2027-03-28', '03:00', 'Europe/Zurich', '2027-03-28T01:00:00.000Z'],
  ['2027-10-31', '01:59', 'Europe/Zurich', '2027-10-30T23:59:00.000Z'],
  ['2027-10-31', '03:00', 'Europe/Zurich', '2027-10-31T02:00:00.000Z'],
  // These exist twice. The first one is still summer time.
  ['2027-10-31', '02:00', 'Europe/Zurich', '2027-10-31T00:00:00.000Z'],
  ['2027-10-31', '02:59', 'Europe/Zurich', '2027-10-31T00:59:00.000Z'],
  ['2027-11-07', '01:30', 'America/New_York', '2027-11-07T05:30:00.000Z'],
  ['2027-04-04', '02:30', 'Australia/Sydney', '2027-04-03T15:30:00.000Z'],
  // Half an hour, midnight, and far from UTC.
  ['2027-04-04', '01:45', 'Australia/Lord_Howe', '2027-04-03T14:45:00.000Z'],
  ['2027-06-12', '00:00', 'Asia/Kolkata', '2027-06-11T18:30:00.000Z'],
  ['2027-06-12', '00:00', 'Pacific/Kiritimati', '2027-06-11T10:00:00.000Z'],
  ['2028-02-29', '23:59', 'UTC', '2028-02-29T23:59:00.000Z']
])('%s %s in %s is %s', (date, time, timeZone, instant) => {
  expect(toInstant(date, time, timeZone)).toEqual(new Date(instant));
});

test.each([
  ['2027-03-28', '02:00', 'Europe/Zurich'],
  ['2027-03-28', '02:59', 'Europe/Zurich'],
  ['2027-03-14', '02:30', 'America/New_York'],
  ['2027-10-03', '02:15', 'Australia/Lord_Howe'],
  // The day of the change begins at one o'clock.
  ['2027-03-28', '00:30', 'Asia/Beirut']
])('%s %s in %s does not exist', (date, time, timeZone) => {
  expect(toInstant(date, time, timeZone)).toBe('skipped');
});

test.each([
  ['', ''],
  ['2027-06-12', ''],
  ['', '18:00'],
  ['2027-02-30', '18:00'],
  ['2027-13-01', '18:00'],
  ['0000-00-00', '18:00'],
  ['12027-06-12', '18:00'],
  ['12.06.2027', '18:00'],
  ['2027-06-12', '24:00'],
  ['2027-06-12', '18:60'],
  ['2027-06-12', '18:00:30'],
  ['2027-06-12\n', '18:00']
])('%j %j is no date and time', (date, time) => {
  expect(toInstant(date, time, 'Europe/Zurich')).toBeUndefined();
});

test.each([
  ['2027-06-12T16:00:00Z', 'Europe/Zurich', '2027-06-12', '18:00'],
  ['2027-06-12T22:30:00Z', 'Europe/Zurich', '2027-06-13', '00:30'],
  ['2027-01-01T03:15:00Z', 'America/New_York', '2026-12-31', '22:15'],
  ['2027-01-01T00:00:00Z', 'Asia/Kolkata', '2027-01-01', '05:30']
])('%s in %s fills the fields with %s and %s, and leads back', (instant, zone, date, time) => {
  expect(toLocal(new Date(instant), zone)).toEqual({ date, time });
  expect(toInstant(date, time, zone)).toEqual(new Date(instant));
});
