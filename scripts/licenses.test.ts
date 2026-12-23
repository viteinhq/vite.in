import { expect, test } from 'vitest';
import { isAllowedDependency, isAllowedLicense } from './licenses.ts';

test.each([
  'MIT',
  'Apache-2.0',
  '(MIT OR GPL-2.0-only)',
  'MIT AND ISC',
  'Apache-2.0 WITH LLVM-exception',
  '(Apache-2.0 WITH LLVM-exception)',
  'GPL-2.0-only OR Apache-2.0 WITH LLVM-exception',
  '(Apache-2.0 WITH LLVM-exception OR GPL-2.0-only)',
  'MIT AND Apache-2.0 WITH LLVM-exception',
  '(Apache-2.0 WITH LLVM-exception AND MIT)'
])('allows %s', (license) => {
  expect(isAllowedLicense(license)).toBe(true);
});

test.each([
  'GPL-2.0-only',
  'BUSL-1.1',
  'SSPL-1.0',
  'MIT AND BUSL-1.1',
  'MIT OR ISC AND BUSL-1.1',
  'Apache-2.0 WITH LLVM-exception AND BUSL-1.1',
  'MIT OR ISC AND Apache-2.0 WITH LLVM-exception',
  'Apache-2.0 WITH Classpath-exception-2.0',
  '(Apache-2.0 WITH Classpath-exception-2.0)',
  'MIT WITH LLVM-exception',
  'BUSL-1.1 WITH LLVM-exception',
  'Unknown WITH LLVM-exception',
  'LLVM-exception',
  'Apache-2.0 WITH',
  'WITH LLVM-exception',
  'Apache-2.0 LLVM-exception',
  'Apache-2.0 WITH LLVM-exception WITH LLVM-exception',
  '(Apache-2.0 WITH LLVM-exception',
  'Apache-2.0 WITH LLVM-exception)',
  'Unknown',
  'SEE LICENSE IN LICENSE.md',
  ''
])('rejects "%s"', (license) => {
  expect(isAllowedLicense(license)).toBe(false);
});

test.each([
  '@fontsource-variable/archivo',
  '@fontsource-variable/bodoni-moda',
  '@fontsource-variable/bricolage-grotesque',
  '@fontsource-variable/instrument-sans'
])('allows the font license for %s', (name) => {
  expect(isAllowedDependency(name, 'OFL-1.1')).toBe(true);
  expect(isAllowedDependency(name, 'MIT')).toBe(true);
  expect(isAllowedDependency(name, 'OFL-1.0')).toBe(false);
  expect(isAllowedDependency(name, 'OFL-1.1 AND BUSL-1.1')).toBe(false);
});

test.each(['@fontsource-variable/inter', '@fontsource/archivo', 'archivo', 'svelte'])(
  'rejects the font license for %s',
  (name) => {
    expect(isAllowedDependency(name, 'OFL-1.1')).toBe(false);
    expect(isAllowedDependency(name, 'MIT')).toBe(true);
  }
);
