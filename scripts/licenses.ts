/** SPDX licenses that may be combined with AGPL-3.0 code. Everything else is rejected. */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  '0BSD',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'Apache-2.0',
  // The exception only grants additional permission. Other exceptions need their own decision.
  'Apache-2.0 WITH LLVM-exception',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'ISC',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'Python-2.0',
  'Unlicense',
  'Zlib'
]);

/**
 * Checks an SPDX expression. With OR one allowed license is enough, with AND all must be allowed.
 * Mixed or unknown expressions are rejected, so that a person looks at them.
 */
export function isAllowedLicense(expression: string): boolean {
  const plain = expression.trim().replace(/^\((.*)\)$/, '$1');
  const any = plain.split(' OR ');
  const all = plain.split(' AND ');
  if (any.length > 1 && all.length > 1) return false;
  return any.length > 1
    ? any.some((id) => ALLOWED_LICENSES.has(id))
    : all.every((id) => ALLOWED_LICENSES.has(id));
}

/** The fonts of the app. Their license covers font files, so it is allowed for them alone. */
const FONT_PACKAGES: ReadonlySet<string> = new Set([
  '@fontsource-variable/archivo',
  '@fontsource-variable/bodoni-moda',
  '@fontsource-variable/bricolage-grotesque',
  '@fontsource-variable/instrument-sans'
]);

export const isAllowedDependency = (name: string, license: string): boolean =>
  isAllowedLicense(license) || (license === 'OFL-1.1' && FONT_PACKAGES.has(name));
