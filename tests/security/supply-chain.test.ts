import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { parseAllDocuments } from 'yaml';

const read = (name: string): unknown => {
  const text = readFileSync(path.resolve(import.meta.dirname, '../..', name), 'utf8');
  // The lockfile begins with a part about pnpm itself.
  return parseAllDocuments(text).at(-1)?.toJS();
};
const settings = read('pnpm-workspace.yaml') as {
  minimumReleaseAge?: number;
  minimumReleaseAgeStrict?: boolean;
  minimumReleaseAgeIgnoreMissingTime?: boolean;
  minimumReleaseAgeExclude?: string[];
  strictDepBuilds?: boolean;
  allowBuilds?: Record<string, boolean>;
};

test('new versions of dependencies wait at least seven days', () => {
  expect(settings.minimumReleaseAge).toBeGreaterThanOrEqual(7 * 24 * 60);
  expect(settings.minimumReleaseAgeStrict).toBe(true);
  expect(settings.minimumReleaseAgeIgnoreMissingTime).toBe(false);
});

test('only exact versions may skip the wait', () => {
  for (const entry of settings.minimumReleaseAgeExclude ?? []) {
    expect(entry).toMatch(/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+[\w.+-]*$/);
  }
  expect(settings).toBeTypeOf('object');
});

test('no dependency runs an install script', () => {
  expect(settings.strictDepBuilds).toBe(true);
  expect(Object.values(settings.allowBuilds ?? {})).not.toContain(true);
});

test('the libraries for pictures come from the lockfile, for both kinds of computers', () => {
  const { packages } = read('pnpm-lock.yaml') as {
    packages: Record<string, { resolution: { integrity?: string } }>;
  };
  for (const name of ['sharp', 'sharp-libvips']) {
    for (const processor of ['x64', 'arm64']) {
      const found = Object.entries(packages).filter(([id]) =>
        id.startsWith(`@img/${name}-linux-${processor}@`)
      );
      expect(found, `${name}, ${processor}`).toHaveLength(1);
      expect(found[0]?.[1].resolution.integrity).toMatch(/^sha512-/);
    }
  }
});
