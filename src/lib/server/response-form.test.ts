import { expect, test } from 'vitest';
import { readResponse } from '#lib/server/response-form.ts';

const read = (fields: Record<string, string | Blob>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return readResponse(form);
};

/** An adult without companions, as when the form has no such fields. */
const alone = { age: 'adult', companionAdults: 0, companionChildren: 0 };
const aloneInput = { isChild: false, companionAdults: 0, companionChildren: 0 };

test('reads a response', () => {
  expect(read({ name: ' Ada ', status: 'yes', note: 'one\r\ntwo ' })).toEqual({
    input: { ...aloneInput, guestName: 'Ada', status: 'yes', note: 'one\ntwo' },
    values: { ...alone, name: 'Ada', status: 'yes', note: 'one\ntwo' },
    problems: {}
  });
});

test('an empty note is no note', () => {
  expect(read({ name: 'Ada', status: 'no', note: ' \n' }).input?.note).toBeNull();
  expect(read({ name: 'Ada', status: 'maybe' }).input?.note).toBeNull();
});

test('counts characters the way Postgres does', () => {
  const fields = { name: '🎉'.repeat(80), status: 'yes', note: '🎉'.repeat(500) };
  expect(read(fields).problems).toEqual({});
  expect(read({ ...fields, name: '🎉'.repeat(81) }).problems).toEqual({ name: true });
  expect(read({ ...fields, note: '🎉'.repeat(501) }).problems).toEqual({ note: true });
});

test('leaves out control characters, which Postgres cannot store', () => {
  expect(read({ name: 'A\0d\u0007a\n', status: 'yes', note: '\0a\tb\nc\u001b' }).input).toEqual({
    ...aloneInput,
    guestName: 'Ada',
    status: 'yes',
    note: 'a\tb\nc'
  });
});

test('names every missing or invalid field and keeps the values', () => {
  expect(read({ name: ' ', status: 'late', note: 'x' })).toEqual({
    values: { ...alone, name: '', status: undefined, note: 'x' },
    problems: { name: true, status: true }
  });
  const file = new Blob(['Ada']);
  expect(read({ name: file, status: file, note: file })).toEqual({
    values: { ...alone, name: '', status: undefined, note: '' },
    problems: { name: true, status: true }
  });
});

test.each([
  '\u200b',
  '\u200d\ufeff',
  '\u2060 \u00ad',
  '\u3164',
  '\u115f',
  '\u2800',
  '\u202e',
  '\ufe0f'
])('a name without a visible character is missing (%#)', (name) => {
  expect(read({ name, status: 'yes' }).problems).toEqual({ name: true });
});

test.each([
  'Zoë',
  '李小龙',
  'محمد',
  'שרה',
  // Persian and Hindi use joiners inside of words.
  'علی\u200cرضا',
  'क्\u200dष',
  '👩\u200d🚀',
  '김민준',
  'Ὀδυσσεύς',
  '7'
])('%s is a name and stays as it is', (name) => {
  expect(read({ name, status: 'yes' }).input?.guestName).toBe(name);
});

test('gives back a value that is too long, but at most twice its maximum', () => {
  const { problems, values } = read({
    name: '🎉'.repeat(81),
    status: 'yes',
    note: 'x'.repeat(501)
  });
  expect(problems).toEqual({ name: true, note: true });
  expect(values).toEqual({ ...alone, name: '🎉'.repeat(81), status: 'yes', note: 'x'.repeat(501) });

  const cut = read({ name: '🎉'.repeat(500), status: 'yes', note: '🎉'.repeat(5_000) });
  expect(cut.problems).toEqual({ name: true, note: true });
  expect(cut.values).toEqual({
    ...alone,
    name: '🎉'.repeat(160),
    status: 'yes',
    note: '🎉'.repeat(1_000)
  });
});

test('reads who comes', () => {
  const fields = { name: 'Ada', status: 'maybe', age: 'child', companion_adults: '2' };
  expect(read({ ...fields, companion_children: ' 1 ' }).input).toMatchObject({
    isChild: true,
    companionAdults: 2,
    companionChildren: 1
  });
  expect(read({ ...fields, companion_children: '' }).input?.companionChildren).toBe(0);
});

test('nobody comes with a guest who does not come', () => {
  for (const companion_adults of ['3', '99', 'x']) {
    const { input, problems } = read({ name: 'Ada', status: 'no', companion_adults });
    expect(problems).toEqual({});
    expect(input).toMatchObject({ companionAdults: 0, companionChildren: 0 });
  }
});

test.each([
  ['-1', '0', null, 0],
  ['1.5', '0', null, 0],
  ['1e1', '0', null, 0],
  ['0', 'two', 0, null],
  ['0', '11', 0, 11],
  ['6', '5', 6, 5],
  ['9999', '0', null, 0]
])('%s adults and %s children are rejected', (adults, children, first, second) => {
  const fields = { name: 'Ada', status: 'yes', companion_adults: adults };
  const { input, values, problems } = read({ ...fields, companion_children: children });
  expect(problems).toEqual({ companions: true });
  expect(input).toBeUndefined();
  expect(values).toMatchObject({ companionAdults: first, companionChildren: second });
});

test('an unknown age is a problem', () => {
  const { problems, values } = read({ name: 'Ada', status: 'yes', age: 'old' });
  expect(problems).toEqual({ age: true });
  expect(values.age).toBeUndefined();
});
