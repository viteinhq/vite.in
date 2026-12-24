import { expect, test } from 'vitest';
import { designOf, parseVariant, THEMES, VARIANTS } from './themes.ts';

test('every known template and set of colours stays as it is', () => {
  for (const theme of THEMES) {
    for (const variant of VARIANTS) expect(designOf(theme, variant)).toEqual({ theme, variant });
  }
});

test.each([
  ['plain', 1],
  ['plain', 3],
  ['', 1],
  ['Plakat', 2],
  ['constructor', 1],
  ['briefkarte', 0],
  ['briefkarte', 4],
  ['briefkarte', -1],
  ['papiergarten', 1.5],
  ['papiergarten', NaN]
])('%j with the colours %d becomes the first design', (theme, variant) => {
  expect(designOf(theme, variant)).toEqual({ theme: 'plakat', variant: 1 });
});

test('a form can only name a set of colours in one way', () => {
  expect(['1', '2', '3'].map(parseVariant)).toEqual([1, 2, 3]);
  for (const value of ['', '0', '4', '01', '1.0', ' 1', '+1', '1e0', '１']) {
    expect(parseVariant(value)).toBeUndefined();
  }
});
