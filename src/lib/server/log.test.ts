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

/** Errors whose fields cannot be read or turned into text. */
const unreadable = () => {
  const refuse = () => {
    throw new Error('Ada');
  };
  return [
    Object.defineProperty(new Error('Ada'), 'code', { get: refuse }),
    Object.defineProperty(new Error('Ada'), 'cause', { get: refuse }),
    Object.assign(new Error('Ada'), { code: Object.create(null) as unknown }),
    Object.assign(new Error('a\n    at Ada (secret)'), { message: /Error/ }),
    Object.assign(new Error('a\n    at Ada (secret)'), { message: { toString: () => 'Error' } }),
    new Proxy(new Error('Ada'), { get: refuse }),
    new Proxy(new Error('Ada'), { getPrototypeOf: refuse })
  ];
};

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

test.each([
  ['a\n    at Ada (secret)', 'a'],
  ['a\n    at Ada (secret:1:2)', 'a'],
  ['a\n    at Ada (secret)\nb', 'b'],
  ['a\n    at /srv/Ada.js:1:2', ''],
  ['a\n    at /srv/Ada.js:1:2', 'E'],
  ['a\n    at /srv/Ada.js:1:2\nb', 'a'],
  ['Ada', 'something else']
])('leaves out all places when the message has changed (%#)', (before, after) => {
  const error = new Error(before);
  expect(error.stack).toContain(before);
  error.message = after;
  expect(describeError(error)).toBe('Error');
});

test('keeps the places of errors from Node and of calls without a file', async () => {
  const caught = await Promise.all([
    Promise.reject(new Error('Ada')).catch((error: unknown) => error),
    new Promise(() => new URL('Ada')).catch((error: unknown) => error),
    new Promise(() => [1].map(() => decodeURIComponent('%'))).catch((error: unknown) => error)
  ]);
  const [plain, fromNode, nested] = caught.map(describeError);
  expect(plain).toMatch(/^Error\n +at .*log\.test\.ts:\d+:\d+\)?/);
  expect(fromNode).toMatch(/^TypeError \(code ERR_INVALID_URL\)\n +at new URL \(node:/);
  expect(nested).toContain('at Array.map (<anonymous>)');
  // Node adds a colon even if there is no message.
  const empty = new Error('');
  empty.stack = 'AggregateError [ECONNREFUSED]: \n    at connect (node:net:1:2)';
  expect(describeError(empty)).toBe('Error\n    at connect (node:net:1:2)');
});

test('survives errors that refer to themselves', () => {
  const error = new Error('Ada');
  error.cause = error;
  expect(describeError(error)).toMatch(/^Error\n/);
});

test('ends even if every cause has another cause', () => {
  class Endless extends Error {
    override get cause() {
      return new Endless('Ada');
    }
  }
  const text = describeError(new Endless('Ada'));
  expect(text).toMatch(/^Endless\n/);
  expect(text).not.toContain('Ada');
});

// SvelteKit logs the original error when the description fails.
test.each([
  'Ada',
  null,
  undefined,
  { detail: 'Ada' },
  Object.assign(new Error('Ada'), { stack: 1 }),
  ...unreadable()
])('never fails and never shows the value (%#)', (error) => {
  expect(describeError(error)).toMatch(/^(Error|Unknown error)$/);
});
