import { expect, test } from 'vitest';
import { hashToken, isToken, newToken } from '#lib/server/token.ts';

test('a token has 256 random bits, written in base64url', () => {
  const tokens = Array.from({ length: 100 }, newToken);
  expect(new Set(tokens).size).toBe(100);
  expect(tokens.every(isToken)).toBe(true);
  expect(tokens.every((token) => Buffer.from(token, 'base64url').length === 32)).toBe(true);
});

test('the hash is SHA-256', () => {
  // The test vector of the standard.
  expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test.each([
  undefined,
  null,
  '',
  'x'.repeat(42),
  'x'.repeat(44),
  `${'x'.repeat(42)}+`,
  `${'x'.repeat(42)}=`,
  `${'x'.repeat(43)}\n`,
  ['x'.repeat(43)]
])('%j is not a token', (value) => {
  expect(isToken(value)).toBe(false);
});
