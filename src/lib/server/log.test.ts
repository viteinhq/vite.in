import { DrizzleQueryError } from 'drizzle-orm/errors';
import { expect, test } from 'vitest';
import { describeError } from '#lib/server/log.ts';

const databaseError = () =>
  Object.assign(new Error('Ada'), {
    code: '23514',
    table: 'event',
    constraint: 'event_max_companions_check',
    detail: 'Failing row contains (Ada, secret).',
    where: 'Ada'
  });

test.each([
  ['directly', databaseError()],
  ['from Drizzle', new DrizzleQueryError('insert Ada', ['Ada', 'secret'], databaseError())],
  ['wrapped twice', new Error('Ada', { cause: new Error('secret', { cause: databaseError() }) })]
])('describes a database error %s without any data', (_, error) => {
  const text = describeError(error);
  expect(text).toContain('(code 23514, table event, constraint event_max_companions_check)');
  expect(text).toContain('log.test.ts');
  expect(text).not.toMatch(/Ada|secret/);
});

test('names kind and place of any other error, but not its message', () => {
  let error: unknown;
  try {
    JSON.parse('Ada');
  } catch (caught) {
    error = caught;
  }
  const text = describeError(error);
  expect(text).toMatch(/^SyntaxError\n +at /);
  expect(text).not.toContain('Ada');
});

test('a message that looks like a stack trace is left out as well', () => {
  expect(describeError(new Error('a\n    at Ada (secret)'))).not.toMatch(/Ada|secret/);
  // The stack still contains the first message when somebody changes it later.
  const changed = new Error('something else');
  changed.stack = 'Error: a\n    at Ada (secret)';
  expect(describeError(changed)).toBe('Error');
});

test('survives errors that refer to themselves', () => {
  const error = new Error('Ada');
  error.cause = error;
  expect(describeError(error)).toMatch(/^Error\n/);
});

// SvelteKit logs the original error when the description fails.
test.each([
  'Ada',
  null,
  undefined,
  { detail: 'Ada' },
  Object.assign(new Error('Ada'), { stack: 1 })
])('never fails and never shows the value (%#)', (error) => {
  expect(describeError(error)).toMatch(/^(Error|Unknown error)$/);
});
