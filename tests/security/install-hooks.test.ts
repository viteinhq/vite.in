import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { isolatedEnv, useRepository } from './repository.ts';

const root = path.resolve(import.meta.dirname, '../..');
const versionedHook = readFileSync(path.join(root, '.githooks/pre-push'), 'utf8');
const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  scripts: { prepare: string };
};
const repo = useRepository();
const inRepo = (file: string) => path.join(repo.dir, file);

beforeEach(() => {
  for (const name of ['.githooks', 'scripts', 'package.json']) {
    cpSync(path.join(root, name), inRepo(name), { recursive: true });
  }
  repo.commitAll();
});

/** Runs the real prepare script, as pnpm install does. */
function prepare(cwd = repo.dir) {
  const result = spawnSync('/bin/sh', ['-c', scripts.prepare], {
    cwd,
    env: isolatedEnv,
    encoding: 'utf8'
  });
  expect(result.status, result.stderr).toBe(0);
  return result;
}

function expectInstalled() {
  const hook = inRepo('.git/hooks/pre-push');
  expect(readFileSync(hook, 'utf8')).toBe(versionedHook);
  expect(statSync(hook).mode & 0o111).not.toBe(0);
}

test('a hook in a foreign branch does not run when the branch is checked out', () => {
  repo.git('checkout', '--quiet', '-b', 'foreign');
  writeFileSync(inRepo('.githooks/post-checkout'), '#!/bin/sh\ntouch hook-ran\n');
  chmodSync(inRepo('.githooks/post-checkout'), 0o755);
  repo.commitAll();
  repo.git('checkout', '--quiet', 'main');

  prepare();
  repo.git('checkout', '--quiet', 'foreign');

  expect(existsSync(inRepo('.githooks/post-checkout'))).toBe(true);
  expect(existsSync(inRepo('hook-ran'))).toBe(false);
});

test('a foreign branch cannot replace the installed pre-push hook', () => {
  prepare();
  repo.git('checkout', '--quiet', '-b', 'foreign');
  writeFileSync(inRepo('.githooks/pre-push'), '#!/bin/sh\nexit 0\n');
  repo.commitAll();
  expectInstalled();
});

test('replaces the former setup that ran hooks from the working tree', () => {
  repo.git('config', 'core.hooksPath', '.githooks');
  prepare();
  expect(repo.git('config', '--default', '', '--get', 'core.hooksPath')).toBe('');
  expectInstalled();
});

test('is active even if hooks are configured elsewhere, for example globally', () => {
  repo.git('config', 'core.hooksPath', '/somewhere/else');
  prepare();
  const active = repo.git('rev-parse', '--path-format=absolute', '--git-path', 'hooks');
  expect(readFileSync(path.join(active, 'pre-push'), 'utf8')).toBe(versionedHook);
  expectInstalled();
});

test('works from a second worktree', () => {
  repo.git('worktree', 'add', '--quiet', 'second');
  prepare(inRepo('second'));
  expectInstalled();
});

test('keeps a copy of a different hook that was there before', () => {
  mkdirSync(inRepo('.git/hooks'), { recursive: true });
  writeFileSync(inRepo('.git/hooks/pre-push'), 'my own hook');
  prepare();
  prepare();
  expectInstalled();
  expect(readFileSync(inRepo('.git/hooks/pre-push.old'), 'utf8')).toBe('my own hook');
});
