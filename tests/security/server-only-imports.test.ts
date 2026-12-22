import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
let project: string;

beforeEach(() => {
  project = mkdtempSync(path.join(tmpdir(), 'vitein-'));
  for (const name of [
    'messages',
    'package.json',
    'project.inlang',
    'src',
    'tsconfig.json',
    'vite.config.ts'
  ]) {
    cpSync(path.join(root, name), path.join(project, name), { recursive: true });
  }
  symlinkSync(path.join(root, 'node_modules'), path.join(project, 'node_modules'));
  mkdirSync(path.join(project, 'src/lib/server'), { recursive: true });
  writeFileSync(path.join(project, 'src/lib/server/probe.ts'), "export const probe = 'probe';\n");
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

function build() {
  // SvelteKit turns the import guard off when it sees a test environment.
  const env = { ...process.env };
  for (const name of ['TEST', 'VITEST', 'NODE_ENV']) delete env[name];
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  const result = spawnSync(process.execPath, [vite, 'build'], {
    cwd: project,
    env,
    encoding: 'utf8'
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

test('server code may be imported by a server load function', () => {
  writeFileSync(
    path.join(project, 'src/routes/+page.server.ts'),
    "import { probe } from '#lib/server/probe.ts';\nexport const load = () => ({ length: probe.length });\n"
  );
  const { status, output } = build();
  expect(status, output).toBe(0);
});

test('the build fails when browser code imports server code', () => {
  writeFileSync(
    path.join(project, 'src/routes/+page.svelte'),
    '<script lang="ts">\n  import { probe } from \'#lib/server/probe.ts\';\n</script>\n\n{probe}\n'
  );
  const { status, output } = build();
  expect(status).not.toBe(0);
  expect(output).toContain('server_only_import');
  expect(output).toContain('#lib/server/probe.ts');
});
