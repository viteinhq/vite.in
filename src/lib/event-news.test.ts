import { expect, test } from 'vitest';
import { eventNews } from './event-news.ts';

const before = {
  ...{ startsAt: '2027-06-05T16:00:00.000Z', endsAt: null, timezone: 'Europe/Zurich' },
  ...{ locationName: 'Barn', address: 'Lane 1' }
};
const event = {
  ...{ startsAt: new Date('2027-06-05T16:00:00Z'), endsAt: null, timezone: 'Europe/Zurich' },
  ...{ locationName: 'Barn', address: 'Lane 1', cancelMessage: null, phase: 'open' as const },
  ...{ previousDetails: before, detailsChangedAt: new Date('2027-05-01T10:00:00Z') }
};
type Values = Partial<Parameters<typeof eventNews>[0]>;
const differences = (values: Values) => {
  const news = eventNews({ ...event, ...values }, 'en-GB');
  return news?.kind === 'changed' ? news.differences : undefined;
};

test('an event without an important change has no news', () => {
  expect(eventNews({ ...event, previousDetails: null, detailsChangedAt: null }, 'en-GB')).toBe(
    undefined
  );
});

test('only what has changed is named, with the old and the new value', () => {
  expect(differences({ startsAt: new Date('2027-06-12T16:00:00Z') })).toEqual([
    {
      what: 'when',
      before: ['Saturday, 5 June 2027', '18:00'],
      now: ['Saturday, 12 June 2027', '18:00']
    }
  ]);
  expect(differences({ locationName: 'Garden', address: null })).toEqual([
    { what: 'place', before: ['Barn'], now: ['Garden'] },
    { what: 'address', before: ['Lane 1'], now: [] }
  ]);
});

test('an end after midnight, and one that was removed, are named', () => {
  const endsAt = new Date('2027-06-06T00:00:00Z');
  const [added] = differences({ endsAt }) ?? [];
  expect(added?.before.join(' ')).not.toContain('02:00');
  expect(added?.now.join(' ')).toMatch(/6 June.*02:00/);
  const [removed] =
    differences({ previousDetails: { ...before, endsAt: endsAt.toISOString() } }) ?? [];
  expect(removed?.before.join(' ')).toMatch(/6 June.*02:00/);
  expect(removed?.now).toEqual(['Saturday, 5 June 2027', '18:00']);
});

test('two time zones with the same moment differ in the zone only', () => {
  expect(differences({ timezone: 'Europe/Berlin' })).toEqual([
    { what: 'zone', before: ['Europe/Zurich'], now: ['Europe/Berlin'] }
  ]);
  // The old time is the one of the old zone, also when the clocks change in between.
  expect(
    differences({ timezone: 'America/New_York', startsAt: new Date('2027-11-10T17:00:00Z') })
  ).toEqual([
    {
      what: 'when',
      before: ['Saturday, 5 June 2027', '18:00'],
      now: ['Wednesday, 10 November 2027', '12:00']
    },
    { what: 'zone', before: ['Europe/Zurich'], now: ['America/New York'] }
  ]);
});

test('the day of the change is the one at the place of the event, in the language of the page', () => {
  const detailsChangedAt = new Date('2027-05-01T22:30:00Z');
  const changed = { ...event, detailsChangedAt, locationName: 'Garden' };
  expect(eventNews(changed, 'en-GB')).toMatchObject({
    at: expect.stringContaining('2 May') as string
  });
  expect(eventNews(changed, 'de-CH')).toMatchObject({
    at: expect.stringMatching(/2\. ?(Mai|05|5)/) as string
  });
});

test('a cancellation comes before a change', () => {
  const news = eventNews({ ...event, phase: 'cancelled', cancelMessage: 'Sorry' }, 'en-GB');
  expect(news).toEqual({ kind: 'cancelled', message: 'Sorry' });
});
