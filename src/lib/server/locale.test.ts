import { expect, test } from 'vitest';
import { preferredLocale } from '#lib/server/locale.ts';

test.each([
  ['de-DE,de;q=0.9,en;q=0.8', 'de-CH'],
  ['en-US,en;q=0.9,de;q=0.8', 'en-GB'],
  ['en;q=0.5, de;q=0.9', 'de-CH'],
  ['fr-CH, fr;q=0.9, de;q=0.7, en;q=0.3', 'de-CH'],
  ['de;q=0, en;q=0.1', 'en-GB'],
  ['de;q=nonsense, en;q=0.1', 'en-GB'],
  ['fr, *;q=0.5', undefined],
  ['', undefined],
  [null, undefined]
])('a browser that sends %j prefers %s', (header, locale) => {
  expect(preferredLocale(header)).toBe(locale);
});
