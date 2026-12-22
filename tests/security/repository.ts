import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';

/** The developer's own Git settings, such as signing or global hooks, must not affect the tests. */
export const isolatedEnv: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.org',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.org'
};

/** Gives every test of a file its own empty Git repository in a temporary folder. */
export function useRepository() {
  const repo = {
    dir: '',
    git: (...args: string[]) =>
      execFileSync('git', args, {
        cwd: repo.dir,
        env: isolatedEnv,
        encoding: 'utf8',
        stdio: 'pipe'
      }).trim(),
    commitAll: () => {
      repo.git('add', '--all');
      repo.git('commit', '--quiet', '--message', 'test');
    }
  };
  beforeEach(() => {
    repo.dir = mkdtempSync(path.join(tmpdir(), 'vitein-repo-'));
    repo.git('init', '--quiet', '--initial-branch=main');
  });
  afterEach(() => {
    rmSync(repo.dir, { recursive: true, force: true });
  });
  return repo;
}
