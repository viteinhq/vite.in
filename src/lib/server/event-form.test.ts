import { expect, test } from 'vitest';
import { eventValues, movingDeadline, readEvent, timeZones } from '#lib/server/event-form.ts';

const NOW = new Date('2027-01-10T12:00:00Z');
const VALID = {
  title: ' Party ',
  host_name: 'Ada',
  start_date: '2027-06-12',
  start_time: '18:00',
  end_date: '2027-06-13',
  end_time: '02:00',
  time_zone: 'Europe/Zurich',
  location: 'Garden',
  address: 'Musterweg 1\r\n8000 Zürich',
  description: 'Cake\r\n\r\nand <b>tea</b>, see https://party.example',
  locale: 'de-CH',
  max_companions: '3',
  theme: 'papiergarten',
  theme_variant: '2',
  highlight: ' JA! ',
  rsvp_date: '2027-06-05',
  silence_means: 'no',
  allow_maybe: 'no'
};
const read = (fields: Record<string, string | Blob> = {}, now = NOW) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...VALID, ...fields })) form.set(name, value);
  return readEvent(form, now);
};

test('reads an event', () => {
  expect(read()).toMatchObject({
    input: {
      title: 'Party',
      hostName: 'Ada',
      startsAt: new Date('2027-06-12T16:00:00Z'),
      endsAt: new Date('2027-06-13T00:00:00Z'),
      timezone: 'Europe/Zurich',
      locationName: 'Garden',
      address: 'Musterweg 1\n8000 Zürich',
      description: 'Cake\n\nand <b>tea</b>, see https://party.example',
      locale: 'de-CH',
      maxCompanions: 3,
      theme: 'papiergarten',
      themeVariant: 2,
      highlight: 'JA!',
      rsvpDate: '2027-06-05',
      silenceMeans: 'no',
      allowMaybe: false
    },
    problems: {}
  });
});

test('everything that is optional may be left out', () => {
  const nothing = {
    ...{ end_date: '', end_time: '', location: ' ', address: '\n', description: ' ' },
    ...{ highlight: ' ', rsvp_date: ' ', silence_means: 'open' }
  };
  expect(read({ ...nothing, max_companions: '' }).input).toMatchObject({
    ...{ endsAt: null, locationName: null, address: null, description: null, maxCompanions: 0 },
    ...{ highlight: null, rsvpDate: null, silenceMeans: 'open' }
  });
});

test('an event that is read from the form comes back to it with the same values', () => {
  const short: Record<string, string> = {
    end_date: '',
    end_time: '',
    address: '',
    description: ''
  };
  for (const fields of [{}, short]) {
    const { input, values } = read(fields);
    expect(input && eventValues(input)).toEqual(values);
  }
  const { input } = read();
  // A language without a translation has to be chosen again.
  expect(input && eventValues({ ...input, locale: 'fr' }).locale).toBe('');
  // A design that no longer exists is the first one, as on every other page.
  for (const old of [{ theme: 'plain' }, { theme: 'briefkarte', themeVariant: 7 }]) {
    expect(input && eventValues({ ...input, ...old })).toMatchObject({
      theme: 'plakat',
      themeVariant: '1'
    });
  }
});

test('a form from before an update says nothing about the fields that are new', () => {
  const form = new FormData();
  const added = [
    ...['theme', 'theme_variant', 'highlight'],
    ...['rsvp_date', 'silence_means', 'allow_maybe']
  ];
  for (const [name, value] of Object.entries(VALID)) {
    if (!added.includes(name)) form.set(name, value);
  }
  const { input, values, problems } = readEvent(form, NOW);
  expect(problems).toEqual({});
  // Undefined leaves a stored event as it is, and gives a new one the defaults.
  const names = [
    ...(['theme', 'themeVariant', 'highlight'] as const),
    ...(['rsvpDate', 'silenceMeans', 'allowMaybe'] as const)
  ];
  for (const name of names) {
    expect(input).toHaveProperty(name, undefined);
    expect(values).toHaveProperty(name, undefined);
  }
});

test('a highlight has one line and something to see', () => {
  const highlight = (text: string) => read({ highlight: text }).input?.highlight;
  expect(highlight('4\r\n0')).toBe('40');
  expect(highlight('A\u2028\u00a0 B')).toBe('A B');
  expect(highlight(`A${' '.repeat(300)}B`)).toBe('A B');
  for (const nothing of ['', ' ', '\u200b', '\u2060\u200d']) expect(highlight(nothing)).toBeNull();
  expect(highlight('🎉'.repeat(6))).toBe('🎉'.repeat(6));
  expect(highlight('<b>1</')).toBe('<b>1</');
});

test('an empty form names every field that is needed', () => {
  expect(readEvent(new FormData(), NOW).problems).toEqual({
    title: true,
    hostName: true,
    start: 'missing',
    timeZone: true,
    locale: true
  });
  const file = new Blob(['x']);
  const files = Object.fromEntries(Object.keys(VALID).map((name) => [name, file]));
  expect(read(files).input).toBeUndefined();
  expect(read(files).problems).toMatchObject({ theme: true, themeVariant: true });
});

test.each<[string, Record<string, string>, object]>([
  ['a title that is too long', { title: 'x'.repeat(121) }, { title: true }],
  ['a title nobody can read', { title: '\u200b' }, { title: true }],
  ['a name that is too long', { host_name: 'x'.repeat(81) }, { hostName: true }],
  ['a place that is too long', { location: 'x'.repeat(81) }, { location: true }],
  ['an address that is too long', { address: '🎉'.repeat(501) }, { address: true }],
  ['a description that is too long', { description: '🎉'.repeat(4001) }, { description: true }],
  ['a language without translation', { locale: 'fr' }, { locale: true }],
  ['too many companions', { max_companions: '11' }, { maxCompanions: true }],
  ['fewer than none', { max_companions: '-1' }, { maxCompanions: true }],
  ['half a companion', { max_companions: '1.5' }, { maxCompanions: true }],
  ['an unknown template', { theme: 'plain' }, { theme: true }],
  ['no template', { theme: '' }, { theme: true }],
  ['unknown colours', { theme_variant: '4' }, { themeVariant: true }],
  ['colours in another way', { theme_variant: '1.0' }, { themeVariant: true }],
  ['a highlight that is too long', { highlight: '1234567' }, { highlight: 'long' }],
  [
    'a highlight with too many parts',
    { highlight: `a${'\u0301'.repeat(100)}` },
    { highlight: 'complex' }
  ],
  ['an endless highlight', { highlight: `a${'\u0301'.repeat(50_000)}` }, { highlight: 'complex' }],
  ['an unknown time zone', { time_zone: 'Mars/Phobos' }, { timeZone: true }],
  ['an offset as time zone', { time_zone: '+01:00' }, { timeZone: true }],
  ['no time', { start_time: '' }, { start: 'missing' }],
  ['a day that does not exist', { start_date: '2027-02-30' }, { start: 'missing' }],
  ['a skipped start', { start_date: '2027-03-28', start_time: '02:30' }, { start: 'skipped' }],
  ['a skipped end', { end_date: '2028-03-26', end_time: '02:30' }, { end: 'skipped' }],
  ['only the date of the end', { end_time: '' }, { end: 'incomplete' }],
  ['only the time of the end', { end_date: '' }, { end: 'incomplete' }],
  ['an end before the start', { end_date: '2027-06-12', end_time: '17:59' }, { end: 'early' }],
  ['an end after 30 days', { end_date: '2027-07-12', end_time: '18:01' }, { end: 'late' }]
])('rejects %s and keeps the values', (_, fields, problems) => {
  const result = read(fields);
  expect(result.problems).toEqual(problems);
  expect(result.input).toBeUndefined();
  expect(result.values).toMatchObject({ startDate: fields.start_date ?? VALID.start_date });
});

test('the start is in the future, two years ahead at most', () => {
  const at = (now: string) =>
    read({ end_date: '', end_time: '', rsvp_date: '', silence_means: 'open' }, new Date(now))
      .problems;
  expect(at('2027-06-12T15:59:59Z')).toEqual({});
  expect(at('2027-06-12T16:00:00Z')).toEqual({ start: 'past' });
  expect(at('2025-06-12T16:00:00Z')).toEqual({});
  expect(at('2025-06-12T15:59:59Z')).toEqual({ start: 'late' });
});

test('the end may be equal to the start and exactly 30 days later', () => {
  expect(read({ end_date: '2027-06-12', end_time: '18:00' }).problems).toEqual({});
  expect(read({ end_date: '2027-07-12', end_time: '18:00' }).problems).toEqual({});
});

test('a time that exists twice is the first one', () => {
  const { input } = read({
    start_date: '2027-10-31',
    start_time: '02:30',
    end_date: '',
    end_time: ''
  });
  expect(input?.startsAt).toEqual(new Date('2027-10-31T00:30:00Z'));
});

test('gives back at most twice the maximum', () => {
  const long = '🎉'.repeat(1000);
  const { values } = read(Object.fromEntries(Object.keys(VALID).map((name) => [name, long])));
  expect(values.title).toBe('🎉'.repeat(240));
  expect(values.hostName).toBe('🎉'.repeat(160));
  expect([...values.startDate]).toHaveLength(64);
  expect([...(values.highlight ?? '')]).toHaveLength(200);
  expect([...(values.theme ?? '')]).toHaveLength(64);
  expect([...values.maxCompanions]).toHaveLength(20);
});

test('gives back a number as it was entered', () => {
  for (const max_companions of ['1.5', '-1', '1000', 'two', '']) {
    expect(read({ max_companions, title: '' }).values.maxCompanions).toBe(max_companions);
  }
});

test('the list of time zones contains every name that was chosen', () => {
  expect(timeZones()).toEqual(expect.arrayContaining(['Europe/Zurich', 'UTC']));
  expect(timeZones()).not.toContain('Europe/Kyiv');
  expect(timeZones('Europe/Kyiv')).toContain('Europe/Kyiv');
  expect(timeZones('Mars/Phobos')).toEqual(timeZones());
  for (const zone of timeZones()) expect(read({ time_zone: zone }).problems).toEqual({});
});

test('a checkbox that is off differs from one that is missing', () => {
  const allowMaybe = (...sent: string[]) => {
    const form = new FormData();
    for (const value of sent) form.append('allow_maybe', value);
    return readEvent(form, NOW).values.allowMaybe;
  };
  expect(allowMaybe('no', 'yes')).toBe(true);
  expect(allowMaybe('no')).toBe(false);
  expect(allowMaybe('')).toBe(false);
  expect(allowMaybe()).toBeUndefined();
});

test.each([
  // The start is on 12 June in Zurich, and today is 10 January.
  ['2027-06-12', undefined],
  ['2027-06-13', 'late'],
  ['2027-01-10', undefined],
  ['2027-01-09', 'past'],
  ['2027-02-30', 'invalid'],
  ['05.06.2027', 'invalid'],
  ['2027-06-05T10:00', 'invalid']
])('the deadline %s has the problem %s', (rsvp_date, problem) => {
  expect(read({ rsvp_date }).problems.rsvpDate).toBe(problem);
});

test('today and the day of the start are those at the place of the event', () => {
  const problem = (rsvp_date: string, time_zone: string, start_time = '18:00') =>
    read({ rsvp_date, time_zone, start_time }, new Date('2027-01-10T10:30:00Z')).problems.rsvpDate;
  // Already 11 January there, or still 9 January.
  expect(problem('2027-01-10', 'Pacific/Kiritimati')).toBe('past');
  expect(problem('2027-01-11', 'Pacific/Kiritimati')).toBeUndefined();
  expect(problem('2027-01-09', 'Pacific/Pago_Pago')).toBeUndefined();
  for (const zone of ['Pacific/Kiritimati', 'America/St_Johns', 'Pacific/Pago_Pago']) {
    for (const time of ['00:00', '23:59']) {
      expect(problem('2027-06-12', zone, time)).toBeUndefined();
      expect(problem('2027-06-13', zone, time)).toBe('late');
    }
  }
});

test('a deadline that has passed may stay, but not become another one that has', () => {
  const problem = (rsvp_date: string) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...VALID, rsvp_date })) form.set(name, value);
    const start = { startsAt: new Date('2027-06-12T16:00:00Z'), timezone: 'Europe/Zurich' };
    return readEvent(form, NOW, { ...start, rsvpDate: '2027-01-05' }).problems.rsvpDate;
  };
  expect(problem('2027-01-05')).toBeUndefined();
  expect(problem('2027-01-06')).toBe('past');
});

test('a deadline on the day of the start moves with it, and only that one', () => {
  const stored = {
    ...{ startsAt: new Date('2027-06-12T16:00:00Z'), timezone: 'Europe/Zurich' }
  };
  const move = (rsvp_date: string, start_date: string, moving_deadline = '') => {
    const form = new FormData();
    const fields = { ...VALID, end_date: '', end_time: '', rsvp_date, start_date, moving_deadline };
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const { input, problems } = readEvent(form, NOW, { ...stored, rsvpDate: '2027-06-12' });
    return input?.rsvpDate ?? problems.rsvpDate;
  };
  expect(move('2027-06-12', '2027-06-19', '2027-06-12')).toBe('2027-06-19');
  expect(move('2027-06-12', '2027-06-05', '2027-06-12')).toBe('2027-06-05');
  expect(move('2027-06-01', '2027-06-19')).toBe('2027-06-01');
  // An earlier one that now lies after the start needs another date.
  expect(move('2027-06-10', '2027-06-05')).toBe('late');
  // Only the form says that it moves, and not that the same day is stored.
  expect(move('2027-06-12', '2027-06-19')).toBe('2027-06-12');
  expect(move('2027-06-12', '2027-06-05')).toBe('late');
});

test('a deadline that was on the day of the start follows it, whatever is stored by now', () => {
  const stored = {
    ...{ startsAt: new Date('2027-06-05T16:00:00Z'), timezone: 'Europe/Zurich' },
    rsvpDate: '2027-06-05'
  };
  const read = (start_date: string, rsvp_date: string, moving?: string) => {
    const form = new FormData();
    const fields = { ...VALID, end_date: '', end_time: '', start_date, rsvp_date };
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    if (moving !== undefined) form.set('moving_deadline', moving);
    const { input, problems, movingDeadline } = readEvent(form, NOW, stored);
    return [input?.rsvpDate ?? problems.rsvpDate, movingDeadline];
  };
  expect(read('2027-06-05', '2027-06-12', '2027-06-12')).toEqual(['2027-06-05', '2027-06-05']);
  expect(read('2027-06-19', '2027-06-12', '2027-06-12')).toEqual(['2027-06-19', '2027-06-19']);
  // The host has chosen another one.
  expect(read('2027-06-19', '2027-06-08', '2027-06-12')).toEqual(['2027-06-08', '']);
  // With another problem, the corrected form moves it, but only if it did so before.
  expect(read('', '2027-06-12', '2027-06-12')[1]).toBe('2027-06-12');
  expect(read('', '2027-06-08', '2027-06-12')[1]).toBe('');
  expect(read('', '', '2027-06-12')[1]).toBe('');
  // Without a valid value, it stands for itself.
  for (const moving of [undefined, '', '2027-06-31', '<b>', '2027-06-11']) {
    expect(read('2027-06-05', '2027-06-12', moving)[0]).toBe('late');
  }
});

test('a form knows whether its deadline is on the day of the start', () => {
  expect(movingDeadline({ startDate: '2027-06-05', rsvpDate: '2027-06-05' })).toBe('2027-06-05');
  expect(movingDeadline({ startDate: '2027-06-05', rsvpDate: '2027-06-03' })).toBe('');
  expect(movingDeadline({ startDate: '2027-06-05', rsvpDate: '' })).toBe('');
  expect(movingDeadline({ startDate: '', rsvpDate: '' })).toBe('');
});

test('silence means something only together with a deadline', () => {
  const problem = (silence_means: string, rsvp_date: string) =>
    read({ silence_means, rsvp_date }).problems.silenceMeans;
  expect(problem('no', '')).toBe('alone');
  expect(problem('no', '2027-06-05')).toBeUndefined();
  expect(problem('open', '')).toBeUndefined();
  // One message is enough.
  expect(problem('no', '2027-07-05')).toBeUndefined();
  for (const unknown of ['', 'yes', 'No', 'constructor']) {
    expect(problem(unknown, '2027-06-05')).toBe('unknown');
  }
});
