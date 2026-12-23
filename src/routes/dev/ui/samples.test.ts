import { expect, test } from 'vitest';
import { LONG_TITLE } from './samples.ts';

test('the long title has the 120 characters that a title may have', () => {
  expect(LONG_TITLE).toHaveLength(120);
});
