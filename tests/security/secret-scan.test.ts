import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { parse } from 'yaml';
import { isolatedEnv, useRepository } from './repository.ts';

// These tests run the real gitleaks on real commits. A missing gitleaks fails them on purpose.
const root = path.resolve(import.meta.dirname, '../..');
const repo = useRepository();

// Looks like a GitHub token. Computed, so that the scan of this repository does not find it here.
const secret = `ghp_${createHash('sha256').update('not a real token').digest('hex').slice(0, 36)}`;

function runHook(sha = repo.git('rev-parse', 'HEAD')) {
  return spawnSync('/bin/bash', [path.join(root, '.githooks/pre-push'), 'origin', 'url'], {
    cwd: repo.dir,
    input: `refs/heads/x ${sha} refs/heads/x ${'0'.repeat(40)}\n`,
    env: isolatedEnv,
    encoding: 'utf8'
  });
}

/** Runs the command exactly as it stands in security.yml. */
function runWorkflowStep() {
  const workflow = parse(
    readFileSync(path.join(root, '.github/workflows/security.yml'), 'utf8')
  ) as { jobs: { secrets: { steps: { name?: string; run?: string }[] } } };
  const step = workflow.jobs.secrets.steps.find(({ name }) => name === 'Search all commits');
  return spawnSync('/bin/bash', ['-e', '-c', step?.run ?? 'exit 99'], {
    cwd: repo.dir,
    env: isolatedEnv,
    encoding: 'utf8'
  });
}

function commitFile(content: string) {
  writeFileSync(path.join(repo.dir, 'config.txt'), content);
  repo.commitAll();
}

beforeEach(() => {
  const { error } = spawnSync('gitleaks', ['version']);
  if (error) throw new Error('gitleaks is not installed, see README.md', { cause: error });
  commitFile('nothing to see\n');
});

const scans: [string, () => ReturnType<typeof runHook>][] = [
  ['pre-push hook', () => runHook()],
  ['workflow', runWorkflowStep]
];

test.each(scans.flatMap(([name, scan]) => ['ui', 'diff'].map((key) => [name, key, scan] as const)))(
  'the %s finds a secret although color.%s is always on',
  (_name, key, scan) => {
    repo.git('config', `color.${key}`, 'always');
    commitFile(`${secret}\n`);
    expect(scan().status).toBe(1);
  }
);

test('the pre-push hook stops when Git cannot read the commits', () => {
  const { status, stderr } = runHook('a'.repeat(40));
  expect(status).toBe(1);
  expect(stderr).toContain('Git could not read the commits');
});

test.each(scans)(
  'the %s finds a secret in a commit, even if a later one removes it',
  (_name, scan) => {
    const clean = scan();
    expect(clean.status, clean.stderr).toBe(0);

    commitFile(`${secret}\n`);
    const added = scan();
    expect(added.status).toBe(1);

    rmSync(path.join(repo.dir, 'config.txt'));
    repo.commitAll();
    const removed = scan();
    expect(removed.status).toBe(1);

    for (const { stdout, stderr } of [added, removed]) {
      expect(stdout + stderr).toContain('github-pat');
      expect(stdout + stderr).not.toContain(secret);
    }
  }
);
