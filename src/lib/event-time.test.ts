import { expect, test } from 'vitest';
import { formatEventTime } from '#lib/event-time.ts';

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
