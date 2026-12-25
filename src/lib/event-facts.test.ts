import { expect, test } from 'vitest';
import { eventFacts, liveFacts } from './event-facts.ts';
import type { EventValues } from './event.ts';

const EVENT = {
  title: 'Party',
  hostName: 'Lena',
  startsAt: new Date('2027-06-12T16:00:00Z'),
  endsAt: null as Date | null,
  timezone: 'Europe/Zurich',
  locationName: 'Garten',
  address: null,
  description: 'Kuchen',
  deleteAfter: new Date('2027-07-12T16:00:00Z'),
  highlight: null as string | null,
  rsvpDate: null as string | null,
  silenceMeans: 'open',
  late: false,
  maxCompanions: 3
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

test('the date comes in parts that make up the whole line', () => {
  for (const locale of ['de-CH', 'en-GB'] as const) {
    const { date, when } = eventFacts(EVENT, locale);
    expect(date?.map(({ text }) => text).join('')).toBe(when[0]);
    expect(date?.filter(({ part }) => part === 'weekday')).toHaveLength(1);
    expect(date?.filter(({ part }) => part === 'day')).toEqual([{ part: 'day', text: '12' }]);
    expect(date?.at(-1)?.part).toBe('month');
  }
  // Two whole dates have no parts.
  const { date } = eventFacts({ ...EVENT, endsAt: new Date('2027-06-13T10:00:00Z') }, 'de-CH');
  expect(date).toBeUndefined();
});

test('without a highlight, the day at the place of the event and the first letter stand for it', () => {
  // Already the next day in Tokyo.
  const facts = { ...EVENT, hostName: '\u200b élodie', timezone: 'Asia/Tokyo' };
  expect(eventFacts(facts, 'de-CH')).toMatchObject({ highlight: null, day: '13', initial: 'É' });
  expect(eventFacts({ ...EVENT, highlight: '40' }, 'de-CH').highlight).toBe('40');
  // The same where the database has one that no form would accept.
  for (const highlight of ['W'.repeat(100), '\u2800']) {
    expect(eventFacts({ ...EVENT, highlight }, 'de-CH').highlight).toBeNull();
  }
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
  expect([facts.day, facts.date]).toEqual([undefined, undefined]);
  expect(facts).toMatchObject({
    ...{ title: 'Title of your invitation', hostName: 'your name', when: ['Date and time'] },
    ...{ highlight: null, initial: 'Y' },
    ...{ keptUntil: undefined, timeZone: 'Europe/Zurich' }
  });
  // An end that makes no sense yet is not shown.
  const early = { ...VALUES, endDate: '2027-06-11', endTime: '10:00' };
  expect(liveFacts(early, 30, 'de-CH').facts.when).toEqual(['Samstag, 12. Juni 2027', '18:00 Uhr']);
});

test('the live preview shows the highlight as it would be stored', () => {
  const live = (highlight: string) => liveFacts({ ...VALUES, highlight }, 30, 'de-CH').facts;
  expect(live('40').highlight).toBe('40');
  expect(live('\u200b').highlight).toBeNull();
  // One that cannot be stored is not shown, the server explains it.
  expect(live('1234567').highlight).toBeNull();
});

test('the reply note names deadline, silence and an invitation for one', () => {
  const notes = (values: Partial<typeof EVENT>, locale: 'de-CH' | 'en-GB' = 'de-CH') =>
    eventFacts({ ...EVENT, ...values }, locale).reply;
  const rsvpDate = '2027-06-05';
  expect(notes({})).toEqual([]);
  expect(notes({ rsvpDate })).toEqual(['Bitte antworte bis 5. Juni.']);
  expect(notes({ rsvpDate, silenceMeans: 'no' })).toEqual([
    'Bitte antworte bis 5. Juni.',
    'Ohne Antwort rechnen wir nicht mit dir.'
  ]);
  expect(notes({ rsvpDate, silenceMeans: 'no', maxCompanions: 0 }, 'en-GB')).toEqual([
    'Please respond by 5 June.',
    'Without a response, we do not count on you.',
    'The invitation is for you alone.'
  ]);
  expect(notes({ rsvpDate: '2026-12-20' })).toEqual(['Bitte antworte bis 20. Dezember 2026.']);
  // Afterwards, silence is no longer a question, and a late answer is still welcome.
  expect(notes({ rsvpDate, silenceMeans: 'no', late: true })).toEqual([
    'Die Antwortfrist war am 5. Juni. Du kannst trotzdem noch antworten.'
  ]);
  expect(notes({ maxCompanions: 0 })).toEqual(['Die Einladung gilt für dich allein.']);
});

test('the live preview shows the same reply note as the page that follows', () => {
  const live = (values: Partial<EventValues>) =>
    liveFacts({ ...VALUES, ...values }, 30, 'de-CH').facts.reply;
  const settings = { rsvpDate: '2027-06-05', silenceMeans: 'no' };
  expect(live({ ...settings, maxCompanions: '0' })).toEqual(
    eventFacts({ ...EVENT, ...settings, maxCompanions: 0 }, 'de-CH').reply
  );
  expect(live({ rsvpDate: '2027-06-12' })).toEqual(['Bitte antworte bis 12. Juni.']);
  // What the server would reject is not part of the preview either.
  for (const rsvpDate of ['2027-06-13', '2027-02-30', 'soon', '']) {
    expect(live({ rsvpDate, silenceMeans: 'no' })).toEqual([]);
  }
  expect(live({ maxCompanions: 'x' })).toEqual([]);
  // Without a start, the year cannot be left out.
  expect(live({ startDate: '', rsvpDate: '2027-06-05' })).toEqual(['Bitte antworte bis 5. Juni.']);
});
