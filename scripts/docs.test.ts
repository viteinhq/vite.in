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

test.each([
  ['const e = process.env; e.ORIGIN;', 'a.ts'],
  ['const e = process.env as Env; const f = e; f.ORIGIN;', 'a.ts'],
  ['let e; e = process.env; e.ORIGIN;', 'a.ts'],
  ["const { ORIGIN } = process['env'];", 'a.ts'],
  ["process['env'].ORIGIN", 'a.ts'],
  ['const { env: e } = process; e.ORIGIN;', 'a.ts'],
  ['const { env: { ORIGIN } } = process;', 'a.ts'],
  ['const { NODE, ...rest } = config; const { ...e } = process.env; e.ORIGIN;', 'a.ts'],
  ['function load({ ORIGIN } = process.env) {}', 'a.ts'],
  ["const { ['ORIGIN']: origin } = process.env;", 'a.ts'],
  ["import * as e from '$app/env/private'; e.ORIGIN;", 'a.ts'],
  ["import { env as e } from '$env/dynamic/private'; e.ORIGIN;", 'a.ts'],
  ["import { env as e } from 'node:process'; e.ORIGIN;", 'a.ts'],
  ['<p>{env.ORIGIN}</p>', 'a.svelte'],
  ['<a href="x{env.ORIGIN}">a</a>', 'a.svelte'],
  ['{#if a}{@const { ORIGIN } = env}{ORIGIN}{/if}', 'a.svelte'],
  ['<script lang="ts"></script>{#snippet row(a: string = env.ORIGIN)}{a}{/snippet}', 'a.svelte'],
  ['<script lang="ts">const e = process.env;</script>\n<p>{e.ORIGIN as string}</p>', 'a.svelte'],
  ["<script module>import * as e from '$app/env/public';</script>\n<p>{e.ORIGIN}</p>", 'a.svelte'],
  ['const e = process.env ?? {}; e.ORIGIN;', 'a.ts'],
  ['(process.env || {}).ORIGIN', 'a.ts'],
  ['const e = test ? {} : process.env; e.ORIGIN;', 'a.ts'],
  ['let origin; ({ ORIGIN: origin } = process.env);', 'a.ts'],
  ['let ORIGIN; ({ ORIGIN } = process.env);', 'a.ts'],
  ["let origin; ({ ['ORIGIN']: origin = '' } = process.env);", 'a.ts'],
  ['let e; ({ ...e } = process.env); e.ORIGIN;', 'a.ts'],
  ["export { ORIGIN as origin } from '$env/static/private';", 'a.ts']
])('finds the variable behind another spelling in %s', (source, file) => {
  expect(findEnvVariables(source, file)).toEqual({ names: ['ORIGIN'], dynamic: [] });
});

test.each([
  '// process.env.ORIGIN',
  'import.meta.env.DEV',
  "import.meta['env'].DEV",
  'foo(import.meta.env)',
  'spawn(command, { env: process.env })',
  'const options = { env };',
  'function load(env: Env = process.env) {}',
  'export const env = process.env;',
  'type Env = typeof process.env;',
  "export { building } from '$app/environment';",
  'config.ORIGIN',
  'process.env'
])('finds no variable in %s', (source) => {
  expect(findEnvVariables(source, 'a.ts')).toEqual({ names: [], dynamic: [] });
});

test('reports computed names, because they cannot be checked', () => {
  expect(findEnvVariables('process.env[name]', 'a.ts').dynamic).toEqual(['process.env[name]']);
});

test.each([
  ['const { [k]: v } = process.env;', 'a.ts', '[k]: v'],
  ['const e = process.env; e[name];', 'a.ts', 'e[name]'],
  ["process['env'][name]", 'a.ts', "process['env'][name]"],
  ['<p>{env[name]}</p>', 'a.svelte', 'env[name]']
])('reports the computed name in %s', (source, file, access) => {
  expect(findEnvVariables(source, file)).toEqual({ names: [], dynamic: [access] });
});

test.each([
  ['load(process.env)', 'process.env'],
  ['const e = process.env; load(e);', 'e'],
  ['schema.parse(process.env as Env)', 'process.env'],
  ['load(process.env ?? {})', 'process.env'],
  ['new Config(process.env)', 'process.env'],
  ['const e = { ...process.env };', 'process.env'],
  ['const options = { settings: process.env };', 'process.env'],
  ['const settings = process.env; const options = { settings };', 'settings'],
  ['const load = () => process.env;', 'process.env'],
  ['function load() { return process.env; }', 'process.env'],
  ['this.settings = process.env;', 'process.env'],
  ['export default process.env;', 'process.env'],
  ['export const settings = process.env;', 'process.env'],
  ['const settings = process.env; export { settings };', 'settings'],
  ['let v; ({ [k]: v } = process.env);', '[k]: v'],
  ["export * from '$env/static/private';", "export * from '$env/static/private';"],
  ["const e = await import('$env/static/private');", "import('$env/static/private')"]
])('reports that the environment leaves the check in %s', (source, access) => {
  expect(findEnvVariables(source, 'a.ts')).toEqual({ names: [], dynamic: [access] });
});

test('markup without environment access yields nothing', () => {
  const source = '<script>let a = 1;</script>\n<p title="env.ORIGIN">{a} env.ORIGIN</p>';
  expect(findEnvVariables(source, 'a.svelte')).toEqual({ names: [], dynamic: [] });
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
