import { describe, expect, test } from 'vitest';
import { toInstant } from '#lib/event-time.ts';
import { readCalendar } from '../../../tests/calendar.ts';
import { calendarFile } from './calendar.ts';

const ORIGIN = 'https://party.example';
type Event = Parameters<typeof calendarFile>[0];
const EVENT: Event = {
  publicId: 'Ab3_-xyz',
  title: 'Sommerfest',
  hostName: 'Lena Muster',
  locale: 'de-CH',
  startsAt: new Date('2027-06-12T16:00:00Z'),
  endsAt: new Date('2027-06-12T21:00:00Z'),
  locationName: 'Alte Scheune',
  address: 'Beispielweg 1\n8000 Musterstadt',
  status: 'published',
  calendarSequence: 0,
  updatedAt: new Date('2027-01-02T03:04:05.678Z')
};
const write = (changes: Partial<Event> = {}) => calendarFile({ ...EVENT, ...changes }, ORIGIN);
const read = (changes: Partial<Event> = {}) => readCalendar(write(changes));

test('the file says what the event is, and nothing else', () => {
  expect(read()).toEqual({
    uid: 'invitation-Ab3_-xyz',
    sequence: 0,
    changed: '2027-01-02T03:04:05.000Z',
    start: '2027-06-12T16:00:00.000Z',
    end: '2027-06-12T21:00:00.000Z',
    status: 'CONFIRMED',
    title: 'Sommerfest',
    location: 'Alte Scheune, Beispielweg 1, 8000 Musterstadt',
    description: 'Es lädt ein: Lena Muster\nhttps://party.example/e/Ab3_-xyz',
    url: 'https://party.example/e/Ab3_-xyz'
  });
});

test('nothing in it asks a calendar to invite, to answer or to remind', () => {
  for (const status of ['published', 'cancelled'] as const) {
    expect(write({ status })).not.toMatch(/^(METHOD|ORGANIZER|ATTENDEE|BEGIN:VALARM)/m);
  }
});

test('its texts have the language of the event', () => {
  expect(read({ locale: 'en-GB' }).description).toMatch(/^Hosted by Lena Muster\n/);
  // Unknown to the app, for example after a language was removed.
  expect(read({ locale: 'xx' }).description).toMatch(/^Hosted by Lena Muster\n/);
});

test('without a place, the file names none', () => {
  const place = (locationName: string | null, address: string | null) =>
    read({ locationName, address }).location;
  expect(place(null, null)).toBeUndefined();
  expect(place('', ' \n ')).toBeUndefined();
  expect(place('Barn', null)).toBe('Barn');
  expect(place(null, 'Lane 1\n\n  8000 Town ')).toBe('Lane 1, 8000 Town');
});

describe('the moments in UTC, as written down by hand', () => {
  test.each([
    // In Zurich, summer time begins on 28 March 2027 and ends on 31 October 2027.
    ['Europe/Zurich', '2027-03-27', '18:00', '2027-03-27T17:00:00.000Z'],
    ['Europe/Zurich', '2027-03-28', '18:00', '2027-03-28T16:00:00.000Z'],
    ['Europe/Zurich', '2027-10-30', '18:00', '2027-10-30T16:00:00.000Z'],
    ['Europe/Zurich', '2027-10-31', '18:00', '2027-10-31T17:00:00.000Z'],
    // In New York, it begins on 14 March 2027 and ends on 7 November 2027.
    ['America/New_York', '2027-03-13', '18:00', '2027-03-13T23:00:00.000Z'],
    ['America/New_York', '2027-03-14', '18:00', '2027-03-14T22:00:00.000Z'],
    ['America/New_York', '2027-11-06', '18:00', '2027-11-06T22:00:00.000Z'],
    ['America/New_York', '2027-11-07', '18:00', '2027-11-07T23:00:00.000Z'],
    ['America/New_York', '2027-06-12', '21:30', '2027-06-13T01:30:00.000Z']
  ])('%s, %s, %s', (zone, date, time, expected) => {
    const startsAt = toInstant(date, time, zone) as Date;
    expect(read({ startsAt, endsAt: null }).start).toBe(expected);
  });

  test('a party goes on while the clocks change', () => {
    const at = (date: string, time: string) => toInstant(date, time, 'Europe/Zurich') as Date;
    expect(
      read({ startsAt: at('2027-03-27', '22:00'), endsAt: at('2027-03-28', '04:00') })
    ).toMatchObject({ start: '2027-03-27T21:00:00.000Z', end: '2027-03-28T02:00:00.000Z' });
    // Without an end, it takes three hours, whatever the clock on the wall says.
    expect(read({ startsAt: at('2027-10-31', '01:00'), endsAt: null })).toMatchObject({
      ...{ start: '2027-10-30T23:00:00.000Z', end: '2027-10-31T02:00:00.000Z' }
    });
  });
});

test('without an end, the entry takes three hours, and no text calls that the end', () => {
  const [open, given] = [read({ endsAt: null }), read()];
  expect(open.end).toBe('2027-06-12T19:00:00.000Z');
  expect({ ...open, end: given.end }).toEqual(given);
});

test('an event that ends when it begins has no end, because one has to be later', () => {
  expect(read({ endsAt: EVENT.startsAt }).end).toBeUndefined();
});

test('a new version has the same identifier and its own number, on any domain', () => {
  const next = { ...EVENT, title: 'Party', startsAt: new Date('2027-06-13T16:00:00Z') };
  const other = readCalendar(
    calendarFile({ ...next, endsAt: null, calendarSequence: 7 }, 'http://localhost:3000')
  );
  expect(other).toMatchObject({ uid: read().uid, sequence: 7 });
  expect(read({ publicId: 'another' }).uid).not.toBe(other.uid);
});

test('a cancelled event says so twice, for calendars that ignore the first', () => {
  expect(read({ status: 'cancelled' })).toMatchObject({
    ...{ status: 'CANCELLED', title: 'Abgesagt: Sommerfest' }
  });
  expect(read({ status: 'cancelled', locale: 'en-GB' }).title).toBe('Cancelled: Sommerfest');
});

const FIELDS = ['title', 'hostName', 'locationName', 'address'] as const;
/** Where the text of each field arrives. */
const shown = (field: (typeof FIELDS)[number], text: string) => {
  const found = read({ [field]: text });
  if (field === 'title') return found.title;
  if (field === 'hostName') return found.description;
  return found.location;
};

describe.each(FIELDS)('whatever stands in %s', (field) => {
  test.each([
    [
      'comma, semicolon and backslash',
      'a, b; c \\ d \\n \\, "e": f',
      'a, b; c \\ d \\n \\, "e": f'
    ],
    ['emojis', '🎉 40! 👩‍👩‍👧‍👦 🇨🇭', '🎉 40! 👩‍👩‍👧‍👦 🇨🇭'],
    ['another entry', 'x\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:y', undefined],
    ['another property', 'x\nATTENDEE:mailto:a@a.example\rMETHOD:CANCEL', undefined],
    [
      'the other signs for a new line',
      'x\u0085URL:a\u2028URL:b\u2029URL:c\vURL:d\fURL:e',
      undefined
    ],
    ['a parameter', ';VALUE=DATE:20270101', ';VALUE=DATE:20270101'],
    ['something that looks folded', 'x\r\n y\n\tz', undefined],
    ['control characters', 'a\u0000b\u0007c\u001b\u007f\u009fd', 'abcd'],
    ['half characters', 'a\ud83cb\udf89c', 'a\ufffdb\ufffdc'],
    ['marks that turn the direction of all that follows', 'a\u202e\u2066b\u2069\u202c', 'ab'],
    ['Hebrew with a mark for its direction', 'שלום\u200f!', 'שלום\u200f!'],
    ['a zero byte in front', '\u0000BEGIN:VEVENT', 'BEGIN:VEVENT']
  ])('the file has one entry with its own properties: %s', (_, text, expected) => {
    const value = shown(field, text);
    expect(value).toBeDefined();
    if (expected !== undefined) expect(value).toContain(expected);
  });

  test.each([1, 2, 3])('a long text of characters is folded between them, moved by %i', (moved) => {
    const text = 'x'.repeat(moved) + '🎉ä—'.repeat(25);
    expect(shown(field, text)).toContain(text);
  });

  test('a secret link is not in the file', () => {
    const token = 'Ab3_-'.repeat(8) + 'xyz';
    for (const link of [
      `https://party.example/h/${token}`,
      `Come! https://party.example/r/${token}?a=b`,
      `https://party.example/h/${token}`.split('').join('\u200b'),
      `https://party.example/r/${token.slice(0, 20)}\n${token.slice(20)}`,
      encodeURIComponent(`https://party.example/h/${token}`),
      `https://party.example/h/${token}\u202eabc`
    ]) {
      const file = write({ [field]: link });
      const found = readCalendar(file);
      const all = Object.values(found)
        .join(' ')
        .replace(/[^\w-]/g, '');
      expect(all.includes(token)).toBe(false);
      expect(Object.values(found).join(' ')).not.toMatch(/\/[hpr]\/|%2F/);
      // Everything else is still there.
      expect(found).toMatchObject({ start: read().start, url: read().url });
    }
  });
});

test('a title that cannot stand there is replaced, and a cancelled event still says so', () => {
  const title = `https://party.example/h/${'z'.repeat(43)}`;
  expect(read({ title }).title).toBe('Einladung');
  expect(read({ title, locale: 'en-GB', status: 'cancelled' }).title).toBe('Cancelled: Invitation');
  expect(read({ title: '\u0000\u202e' }).title).toBe('Einladung');
});

test('a link in one part of the place leaves the other part', () => {
  const link = `https://party.example/h/${'z'.repeat(43)}`;
  expect(read({ locationName: link }).location).toBe('Beispielweg 1, 8000 Musterstadt');
  expect(read({ address: link }).location).toBe('Alte Scheune');
  expect(read({ hostName: link }).description).toBe('https://party.example/e/Ab3_-xyz');
  // Half of it in each.
  const [first, second] = [link.slice(0, 40), link.slice(40)];
  expect(read({ locationName: first, address: second }).location).toBeUndefined();
});

describe.each([
  ['title', 'hostName'],
  ['title', 'locationName'],
  ['title', 'address'],
  ['hostName', 'locationName'],
  ['hostName', 'address'],
  ['locationName', 'address']
] as const)('a link over %s and %s', (one, other) => {
  const link = `https://party.example/h/${'Ab3_-'.repeat(8)}xyz`;
  test.each([
    [one, other],
    [other, one]
  ])('that begins in %s is not in the file as a whole', (first, second) => {
    const [begin, end] = [link.slice(0, 44), link.slice(44)];
    const found = Object.values(read({ [first]: begin, [second]: end })).join(' ');
    expect([begin, end].filter((part) => found.includes(part)).length).toBeLessThan(2);
    expect(read({ [first]: begin, [second]: end }).url).toBe(read().url);
  });
});

test('usual texts stay in the file, also with an address in each', () => {
  const found = read({
    title: 'Fest, siehe https://maps.example/r/short',
    hostName: 'Lena',
    locationName: 'https://maps.example/a/garden'
  });
  expect(found.title).toBe('Fest, siehe https://maps.example/r/short');
  expect(found.description).toContain('Lena');
  expect(found.location).toBe('https://maps.example/a/garden, Beispielweg 1, 8000 Musterstadt');
});
