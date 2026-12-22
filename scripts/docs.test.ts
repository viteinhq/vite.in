import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { findBrokenLinks, findEnvVariables, isDocumented } from './docs.ts';

test.each([
  ['process.env.ORIGIN', 'a.ts'],
  ["process.env['ORIGIN']", 'a.ts'],
  ['function load(env: Env) { return env.ORIGIN; }', 'a.ts'],
  ['const { ORIGIN: origin } = process.env;', 'a.ts'],
  ["import { ORIGIN } from '$app/env/private';", 'a.ts'],
  ["import { ORIGIN as origin } from '$env/static/private';", 'a.ts'],
  ['export const variables = defineEnvVars({ ORIGIN: {} });', 'env.ts'],
  [
    '<p>Hi</p>\n<script lang="ts">\n  import { ORIGIN } from \'$app/env/public\';\n</script>',
    'a.svelte'
  ]
])('finds the variable in %s', (source, file) => {
  expect(findEnvVariables(source, file)).toEqual({ names: ['ORIGIN'], dynamic: [] });
});

test.each(['// process.env.ORIGIN', 'import.meta.env.DEV', 'config.ORIGIN', 'process.env'])(
  'finds no variable in %s',
  (source) => {
    expect(findEnvVariables(source, 'a.ts')).toEqual({ names: [], dynamic: [] });
  }
);

test('reports computed names, because they cannot be checked', () => {
  expect(findEnvVariables('process.env[name]', 'a.ts').dynamic).toEqual(['process.env[name]']);
});

test('a variable is documented only under its full name', () => {
  expect(isDocumented('PORT', '| `PORT` | nein |')).toBe(true);
  expect(isDocumented('PORT', '| `SMTP_PORT` | nein |')).toBe(false);
});

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'vitein-docs-'));
  mkdirSync(path.join(root, 'docs'));
  writeFileSync(
    path.join(root, 'docs/other.md'),
    '# Für Gäste & Co.\n\n## Zweimal\n\n## Zweimal\n'
  );
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test.each([
  ['[a](other.md)', []],
  ['[a](/docs/other.md)', []],
  ['[a](other.md#für-gäste--co)', []],
  ['[a](other.md#zweimal-1)', []],
  ['[a](https://example.org/x)', []],
  ['`[a](missing.md)`', []],
  ['```\n[a](missing.md)\n```', []],
  ['[a](missing.md)', ['missing.md']],
  ['![a](missing.png "title")', ['missing.png']],
  ['[a]: missing.md', ['missing.md']],
  ['[a](other.md#missing)', ['other.md#missing']],
  ['[a](#missing)', ['#missing']]
])('checks the link %j', (markdown, broken) => {
  const file = path.join(root, 'docs/page.md');
  writeFileSync(file, markdown);
  expect(findBrokenLinks(file, root)).toEqual(broken);
});
