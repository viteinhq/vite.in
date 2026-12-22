import { expect, test } from 'vitest';
import { isAllowedLicense } from './licenses.ts';

test.each(['MIT', 'Apache-2.0', '(MIT OR GPL-2.0-only)', 'MIT AND ISC'])('allows %s', (license) => {
  expect(isAllowedLicense(license)).toBe(true);
});

test.each([
  'GPL-2.0-only',
  'BUSL-1.1',
  'SSPL-1.0',
  'MIT AND BUSL-1.1',
  'MIT OR ISC AND BUSL-1.1',
  'Unknown',
  'SEE LICENSE IN LICENSE.md',
  ''
])('rejects "%s"', (license) => {
  expect(isAllowedLicense(license)).toBe(false);
});
