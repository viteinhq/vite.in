import { expect, test } from 'vitest';
import { readResponse } from '#lib/server/response-form.ts';

const read = (fields: Record<string, string | Blob>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return readResponse(form);
};

test('reads a response', () => {
  expect(read({ name: ' Ada ', status: 'yes', note: 'one\r\ntwo ' })).toEqual({
    input: { guestName: 'Ada', status: 'yes', note: 'one\ntwo' },
    values: { name: 'Ada', status: 'yes', note: 'one\ntwo' },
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
    guestName: 'Ada',
    status: 'yes',
    note: 'a\tb\nc'
  });
});

test('names every missing or invalid field and keeps the values', () => {
  expect(read({ name: ' ', status: 'late', note: 'x' })).toEqual({
    values: { name: '', status: undefined, note: 'x' },
    problems: { name: true, status: true }
  });
  const file = new Blob(['Ada']);
  expect(read({ name: file, status: file, note: file })).toEqual({
    values: { name: '', status: undefined, note: '' },
    problems: { name: true, status: true }
  });
});
