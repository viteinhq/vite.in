import { expect, test } from 'vitest';
import { formatEventDate, formatEventTime } from '#lib/event-time.ts';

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
