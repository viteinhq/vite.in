import { DrizzleQueryError } from 'drizzle-orm/errors';
import { expect, test } from 'vitest';
import { describeDatabaseError } from '#lib/server/db/migrate.ts';

test('names code, table and constraint, but no guest data', () => {
  const cause = Object.assign(new Error('Ada'), {
    code: '23505',
    table: 'response',
    constraint: 'response_edit_token_hash_key',
    detail: 'Key (edit_token_hash)=(secret) already exists.'
  });
  const error = new DrizzleQueryError('insert', ['Ada', 'secret'], cause);
  expect(describeDatabaseError(error)).toBe(
    'code 23505, table response, constraint response_edit_token_hash_key'
  );
});

const refuse = () => {
  throw new Error('Ada');
};

test.each([
  new Error('Ada'),
  'Ada',
  null,
  undefined,
  Object.defineProperty(new Error('Ada'), 'cause', { get: refuse }),
  Object.defineProperty(new Error('Ada'), 'code', { get: refuse }),
  Object.assign(new Error('Ada'), { code: Object.create(null) as unknown }),
  new Error('Ada', { cause: new Proxy(new Error('Ada'), { get: refuse }) }),
  new Proxy(new Error('Ada'), { getPrototypeOf: refuse })
])('hides an unknown error (%#)', (error) => {
  expect(describeDatabaseError(error)).toBe('unknown error');
});
