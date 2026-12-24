import { expect, test } from 'vitest';
import { eventFacts, liveFacts } from './event-facts.ts';

const EVENT = {
  title: 'Party',
  hostName: 'Lena',
  startsAt: new Date('2027-06-12T16:00:00Z'),
  endsAt: null as Date | null,
  timezone: 'Europe/Zurich',
  locationName: 'Garten',
  address: null,
  description: 'Kuchen',
  deleteAfter: new Date('2027-07-12T16:00:00Z')
};
const VALUES = {
  title: 'Party',
  hostName: 'Lena',
  startDate: '2027-06-12',
  startTime: '18:00',
  endDate: '',
  endTime: '',
  timeZone: 'Europe/Zurich',
  location: 'Garten',
  address: '',
  description: 'Kuchen',
  locale: 'de-CH',
  maxCompanions: '3'
};

test('the time follows place and language', () => {
  const when = (endsAt: Date | null, locale: 'de-CH' | 'en-GB' = 'de-CH') =>
    eventFacts({ ...EVENT, endsAt }, locale).when;
  expect(when(null)).toEqual(['Samstag, 12. Juni 2027', '18:00 Uhr']);
  expect(when(new Date('2027-06-12T21:00:00Z'))).toEqual([
    'Samstag, 12. Juni 2027',
    '18:00 bis 23:00 Uhr'
  ]);
  expect(when(new Date('2027-06-13T10:00:00Z'))).toEqual([
    'Samstag, 12. Juni 2027, 18:00 Uhr',
    'bis Sonntag, 13. Juni 2027, 12:00 Uhr'
  ]);
  expect(when(null, 'en-GB')[1]).toBe('18:00');
});

test('the live preview shows the same as the page that follows', () => {
  expect(liveFacts(VALUES, 30, 'en-GB')).toEqual({
    locale: 'de-CH',
    facts: eventFacts(EVENT, 'de-CH')
  });
});

test('the live preview of an unfinished form has placeholders', () => {
  const values = { ...VALUES, title: '', hostName: '', startTime: '', locale: '', timeZone: 'x' };
  const { facts, locale } = liveFacts(values, 30, 'en-GB');
  expect(locale).toBe('en-GB');
  expect(facts).toMatchObject({
    ...{ title: 'Title of your invitation', hostName: 'your name', when: ['Date and time'] },
    ...{ keptUntil: undefined, timeZone: 'Europe/Zurich' }
  });
  // An end that makes no sense yet is not shown.
  const early = { ...VALUES, endDate: '2027-06-11', endTime: '10:00' };
  expect(liveFacts(early, 30, 'de-CH').facts.when).toEqual(['Samstag, 12. Juni 2027', '18:00 Uhr']);
});
