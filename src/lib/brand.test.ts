import { expect, test } from 'vitest';
import { BRAND_NAME } from '#lib/brand.ts';

test('the brand name keeps its dot and stays lowercase', () => {
  expect(BRAND_NAME).toMatch(/^[a-z]+\.[a-z]+$/);
});
