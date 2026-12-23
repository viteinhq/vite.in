import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { parse } from 'yaml';

const settings = parse(
  readFileSync(path.resolve(import.meta.dirname, '../../pnpm-workspace.yaml'), 'utf8')
) as {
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
