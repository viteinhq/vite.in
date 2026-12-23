import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { isolatedEnv, useRepository } from './repository.ts';

const hooks = path.resolve(import.meta.dirname, '../../.claude/hooks');
const migration = 'drizzle/0000_first/migration.sql';
const repo = useRepository();
let worktree: string;
let outside: string;

/** Runs a hook the way Claude Code does: started in the main folder, `cwd` names the worktree. */
function run(hook: string, cwd: string, file?: string, env: NodeJS.ProcessEnv = {}) {
  return spawnSync('/bin/bash', [path.join(hooks, hook)], {
    cwd: repo.dir,
    input: JSON.stringify({ cwd, tool_input: { file_path: file } }),
    env: { ...isolatedEnv, CLAUDE_PROJECT_DIR: repo.dir, ...env },
    encoding: 'utf8'
  });
}

/** A Prettier that only leaves a mark, to see whether and where it was started. */
function fakePrettier(root: string) {
  const bin = path.join(root, 'node_modules/.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, 'prettier'), '#!/bin/sh\npwd -P > ran-in\n', { mode: 0o755 });
}

beforeEach(() => {
  outside = realpathSync(mkdtempSync(path.join(tmpdir(), 'vitein-outside-')));
  mkdirSync(path.join(repo.dir, 'drizzle/0000_first'), { recursive: true });
  writeFileSync(path.join(repo.dir, migration), 'select 1;\n');
  repo.commitAll();
  worktree = path.join(realpathSync(repo.dir), '.claude/worktrees/agent');
  repo.git('worktree', 'add', '--quiet', '-b', 'agent', worktree);
});

afterEach(() => {
  rmSync(outside, { recursive: true, force: true });
});

const blocked = (root: string, file: string) => {
  const { status, stderr } = run('protect-migrations.sh', root, file);
  expect({ file, status }).toEqual({ file, status: 2 });
  expect(stderr).toContain('already committed');
};

test('a committed migration cannot be edited, neither in the main folder nor in a worktree', () => {
  for (const root of [repo.dir, worktree]) {
    blocked(root, path.join(root, migration));
    blocked(root, `${root}/drizzle/../${migration}`);
    blocked(root, `${root}/Drizzle/0000_First/MIGRATION.sql`);
    symlinkSync(path.join(root, migration), path.join(root, 'link.sql'));
    blocked(root, path.join(root, 'link.sql'));
  }
});

test('a relative path belongs to the folder in which the agent works', () => {
  // Only the worktree still has the migration in its last commit.
  repo.git('rm', '--quiet', '-r', 'drizzle');
  repo.commitAll();
  blocked(worktree, migration);
  expect(run('protect-migrations.sh', repo.dir, migration).status).toBe(0);
});

test('a committed migration cannot be written again after it was deleted', () => {
  for (const root of [repo.dir, worktree]) {
    rmSync(path.join(root, migration));
    blocked(root, path.join(root, migration));
    rmSync(path.join(root, 'drizzle'), { recursive: true });
    blocked(root, path.join(root, migration));
    blocked(root, migration);
  }
});

test('the protection holds for many migrations and for unusual names', () => {
  const names = ['0000_größe', '0000_a "quoted" name', '0000_a+b [c]'];
  const many = Array.from({ length: 1500 }, (_, i) => `${1000 + i}_a_rather_long_name`);
  for (const name of [...names, ...many]) {
    mkdirSync(path.join(repo.dir, 'drizzle', name));
    writeFileSync(path.join(repo.dir, 'drizzle', name, 'migration.sql'), '');
  }
  repo.commitAll();
  blocked(repo.dir, migration);
  for (const name of names) blocked(repo.dir, `drizzle/${name}/migration.sql`);
});

test('a path that leaves a missing folder again is refused', () => {
  const { status, stderr } = run('protect-migrations.sh', repo.dir, `missing/../${migration}`);
  expect(status).toBe(2);
  expect(stderr).toContain("without '..'");
});

test('new migrations and other files can be edited in a worktree', () => {
  writeFileSync(path.join(worktree, 'drizzle/0000_first/new.sql'), '');
  for (const file of [
    'drizzle/0000_first/new.sql',
    'drizzle/0001_next/migration.sql',
    // Resembles a committed name: a part of it, and a match for it as a regular expression.
    'drizzle/0000_first/migration',
    'drizzle/0000_first/migration.sq.',
    'src/a.ts'
  ]) {
    const { status } = run('protect-migrations.sh', worktree, path.join(worktree, file));
    expect({ file, status }).toEqual({ file, status: 0 });
  }
});

test('a changed file is formatted from the root of its own checkout', () => {
  fakePrettier(worktree);
  run('format.sh', worktree, path.join(worktree, 'src/a.ts'));
  expect(readFileSync(path.join(worktree, 'ran-in'), 'utf8').trim()).toBe(worktree);
});

test('no code from another repository runs', () => {
  repo.git('init', '--quiet', outside);
  fakePrettier(outside);
  run('format.sh', worktree, path.join(outside, 'a.ts'));
  expect(existsSync(path.join(outside, 'ran-in'))).toBe(false);
});

test.each([0, 1])('the check before the end runs in the worktree (pnpm ends with %i)', (code) => {
  mkdirSync(path.join(worktree, 'node_modules'));
  const pnpm = `#!/bin/sh\necho "$(pwd -P) $*"\nexit ${code}\n`;
  writeFileSync(path.join(outside, 'pnpm'), pnpm, { mode: 0o755 });
  const { status, stderr } = run('check-before-stop.sh', worktree, undefined, {
    PATH: `${outside}:${process.env.PATH}`
  });
  expect(stderr).toContain(`${worktree} check:quick`);
  expect(status).toBe(code === 0 ? 0 : 2);
});
