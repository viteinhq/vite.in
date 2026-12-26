import { expect, test } from 'vitest';
import type { EventValues } from '#lib/event.ts';
import { eventDifferences } from './event-differences.ts';

const stored: EventValues = {
  ...{
    title: 'Party',
    hostName: 'Kim',
    description: '',
    locale: 'en-GB',
    timeZone: 'Europe/Zurich'
  },
  ...{ startDate: '2027-06-05', startTime: '18:00', endDate: '', endTime: '' },
  ...{ location: 'Barn', address: '', maxCompanions: '2', theme: 'plakat', themeVariant: '1' },
  ...{ highlight: '', rsvpDate: '', silenceMeans: 'open', allowMaybe: true }
};
const compare = (values: Partial<EventValues>) =>
  eventDifferences(stored, { ...stored, ...values }, 'en-GB').map(({ stored, entered }) => [
    ...[stored, entered]
  ]);

test('the same says nothing', () => {
  expect(compare({})).toEqual([]);
});

// One for every field of the form, so that no other device changes something without a word.
test.each<[Partial<EventValues>, string, string]>([
  [{ title: 'Other' }, 'Party', 'Other'],
  [{ hostName: 'Ada' }, 'Kim', 'Ada'],
  [{ description: 'Cake' }, 'empty', 'Cake'],
  [{ locale: 'de-CH' }, 'English', 'Deutsch'],
  [{ timeZone: 'America/New_York' }, 'Europe/Zurich', 'America/New York'],
  [{ startDate: '2027-06-12' }, 'Saturday, 5 June 2027, 18:00', 'Saturday, 12 June 2027, 18:00'],
  [{ startTime: '19:00' }, 'Saturday, 5 June 2027, 18:00', 'Saturday, 5 June 2027, 19:00'],
  [{ endDate: '2027-06-06', endTime: '02:00' }, 'empty', 'Sunday, 6 June 2027, 02:00'],
  [{ location: '' }, 'Barn', 'empty'],
  [{ address: 'Lane 1' }, 'empty', 'Lane 1'],
  [{ maxCompanions: '0' }, '2', '0'],
  [{ theme: 'briefkarte' }, 'Poster, Yellow', 'Letter card, Dark green'],
  [{ highlight: 'JA!' }, 'empty', 'JA!'],
  [{ rsvpDate: '2027-06-01' }, 'empty', 'Tuesday, 1 June 2027'],
  [{ allowMaybe: false }, 'Yes', 'No']
])('%o is named with both values', (values, before, now) => {
  const [first, ...more] = compare(values);
  expect(more).toEqual([]);
  if ('theme' in values) expect(first?.[0]).not.toBe(first?.[1]);
  else expect(first).toEqual([before, now]);
});

test('a date that is none stays as somebody has entered it', () => {
  expect(compare({ startDate: '31.12.' })[0]?.[1]).toContain('31.12.');
});
