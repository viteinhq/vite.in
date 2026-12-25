import { expect, test } from 'vitest';
import { deadlineOf, formatDay } from './deadline.ts';
import { toInstant, toLocal } from './event-time.ts';

const at = (date: string, time: string, timeZone: string) => {
  const instant = toInstant(date, time, timeZone);
  if (!(instant instanceof Date)) throw new Error('This time does not exist');
  return instant;
};

test.each([
  // The clocks go forward or back on this day, which has 23 or 25 hours.
  ['Europe/Zurich', '2027-03-28', '2027-03-28T22:00:00Z'],
  ['Europe/Zurich', '2027-10-31', '2027-10-31T23:00:00Z'],
  ['America/New_York', '2027-03-14', '2027-03-15T04:00:00Z'],
  ['America/New_York', '2027-11-07', '2027-11-08T05:00:00Z'],
  // Far ahead, far behind, and with half an hour.
  ['Pacific/Kiritimati', '2027-06-05', '2027-06-05T10:00:00Z'],
  ['Pacific/Pago_Pago', '2027-06-05', '2027-06-06T11:00:00Z'],
  ['America/St_Johns', '2027-06-05', '2027-06-06T02:30:00Z'],
  ['America/St_Johns', '2027-03-14', '2027-03-15T02:30:00Z'],
  ['America/St_Johns', '2027-11-07', '2027-11-08T03:30:00Z'],
  // The next day starts at one o'clock.
  ['Africa/Cairo', '2027-04-29', '2027-04-29T22:00:00Z'],
  ['America/Santiago', '2027-09-04', '2027-09-05T04:00:00Z'],
  // The last hour of the day comes twice.
  ['America/Santiago', '2027-04-03', '2027-04-04T04:00:00Z'],
  // The first hour of the next day comes twice.
  ['America/Havana', '2027-11-06', '2027-11-07T04:00:00Z'],
  ['Europe/Zurich', '2027-12-31', '2027-12-31T23:00:00Z']
])('in %s, the day %s ends at %s', (timeZone, date, expected) => {
  const startsAt = at('2028-02-01', '18:00', timeZone);
  const end = deadlineOf(date, startsAt, timeZone);
  expect(end).toEqual(new Date(expected));
  // The last moment before still belongs to the day, the end itself no longer does.
  expect(toLocal(new Date(end.getTime() - 1000), timeZone).date).toBe(date);
  expect(toLocal(end, timeZone).date > date).toBe(true);
});

test('on the day of the event, the start is the end', () => {
  for (const [timeZone, time] of [
    ['Europe/Zurich', '18:00'],
    ['Europe/Zurich', '00:00'],
    ['Pacific/Kiritimati', '23:59'],
    ['America/St_Johns', '00:00'],
    // The first moment of a day without midnight.
    ['Africa/Cairo', '01:00']
  ] as const) {
    const startsAt = at('2027-04-30', time, timeZone);
    expect(deadlineOf('2027-04-30', startsAt, timeZone)).toEqual(startsAt);
    // Never later than the start, whatever is stored.
    expect(deadlineOf('2027-05-01', startsAt, timeZone)).toEqual(startsAt);
    expect(deadlineOf('2027-04-28', startsAt, timeZone).getTime()).toBeLessThan(startsAt.getTime());
  }
});

test('the day before a start at midnight ends with the start', () => {
  const startsAt = at('2027-06-05', '00:00', 'Asia/Tokyo');
  expect(deadlineOf('2027-06-04', startsAt, 'Asia/Tokyo')).toEqual(startsAt);
});

test('names a day, with its year only if the event is in another one', () => {
  expect(formatDay('2027-06-05', 'de-CH', '2027')).toBe('5. Juni');
  expect(formatDay('2027-06-05', 'en-GB', '2027')).toBe('5 June');
  expect(formatDay('2026-12-20', 'de-CH', '2027')).toBe('20. Dezember 2026');
  expect(formatDay('2026-12-20', 'en-GB', '2027')).toBe('20 December 2026');
});
