import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { isolatedEnv, useRepository } from './repository.ts';

const hook = path.resolve(import.meta.dirname, '../../.claude/hooks/protect-migrations.sh');
const repo = useRepository();
let worktree: string;

function edit(file: string, cwd = repo.dir) {
  return spawnSync('/bin/bash', [hook], {
    cwd,
    input: JSON.stringify({ cwd, tool_input: { file_path: file } }),
    env: { ...isolatedEnv, CLAUDE_PROJECT_DIR: repo.dir },
    encoding: 'utf8'
  });
}

beforeEach(() => {
  mkdirSync(path.join(repo.dir, 'drizzle/0000_first'), { recursive: true });
  writeFileSync(path.join(repo.dir, 'drizzle/0000_first/migration.sql'), 'select 1;\n');
  repo.commitAll();
  worktree = path.join(realpathSync(repo.dir), '.claude/worktrees/agent');
  repo.git('worktree', 'add', '--quiet', '-b', 'agent', worktree);
});

test('a committed migration cannot be edited, neither in the main folder nor in a worktree', () => {
  const file = 'drizzle/0000_first/migration.sql';
  for (const root of [repo.dir, worktree]) {
    for (const spelling of [path.join(root, file), file, `${root}/drizzle/../${file}`]) {
      const { status, stderr } = edit(spelling, root);
      expect({ spelling, status }).toEqual({ spelling, status: 2 });
      expect(stderr).toContain(`${file} is already committed`);
    }
  }
});

test('new migrations and other files can be edited in a worktree', () => {
  writeFileSync(path.join(worktree, 'drizzle/0000_first/new.sql'), '');
  for (const file of [
    'drizzle/0000_first/new.sql',
    'drizzle/0001_next/migration.sql',
    'src/a.ts'
  ]) {
    expect({ file, status: edit(path.join(worktree, file)).status }).toEqual({ file, status: 0 });
  }
});
