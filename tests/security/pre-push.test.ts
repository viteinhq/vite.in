import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const hook = path.resolve(import.meta.dirname, '../../.githooks/pre-push');
const local = 'a'.repeat(40);
const none = '0'.repeat(40);
let bin: string;

beforeEach(() => {
  bin = mkdtempSync(path.join(tmpdir(), 'vitein-hook-'));
  fakeGit(0);
});

afterEach(() => {
  rmSync(bin, { recursive: true, force: true });
});

/** Stands in for gitleaks, so that the tests do not need it. It records how it was called. */
function fakeGitleaks(exitCode: number) {
  const script = `#!/bin/sh\necho "$@" >> "${bin}/calls"\nexit ${exitCode}\n`;
  writeFileSync(path.join(bin, 'gitleaks'), script, { mode: 0o755 });
}

/** Stands in for Git, which the hook asks for the commits before it starts gitleaks. */
function fakeGit(exitCode: number, warning = '') {
  const script = `#!/bin/sh\nprintf '%s' "${warning}" >&2\nexit ${exitCode}\n`;
  writeFileSync(path.join(bin, 'git'), script, { mode: 0o755 });
}

function push(...hashes: string[]) {
  const input = hashes.map((sha) => `refs/heads/x ${sha} refs/heads/x ${none}\n`).join('');
  const result = spawnSync('/bin/bash', [hook, 'origin', 'url'], {
    input,
    env: { PATH: bin },
    encoding: 'utf8'
  });
  const calls = path.join(bin, 'calls');
  return { ...result, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
}

test('stops the push when gitleaks is missing', () => {
  const { status, stderr } = push(local);
  expect(status).toBe(1);
  expect(stderr).toContain('gitleaks is not installed');
});

test('stops the push when gitleaks reports a finding', () => {
  fakeGitleaks(1);
  expect(push(local).status).toBe(1);
});

// gitleaks skips the commits in both cases, but still reports success.
test.each([
  ['fails', 128, 'fatal: unrecognized argument'],
  ['fails silently', 128, ''],
  ['only warns', 0, 'warning: something is wrong']
])('stops the push when Git %s', (_, exitCode, message) => {
  fakeGitleaks(0);
  fakeGit(exitCode, message);
  const { status, stderr } = push(local);
  expect(status).toBe(1);
  expect(stderr).toContain('Git could not read the commits');
  expect(stderr).toContain(message);
});

test('scans every pushed branch with redacted output', () => {
  fakeGitleaks(0);
  const other = 'b'.repeat(40);
  const { status, calls } = push(local, other);
  expect(status).toBe(0);
  expect(calls).toContain('--redact');
  expect(calls).toContain(`${local} --not --remotes=origin`);
  expect(calls).toContain(`${other} --not --remotes=origin`);
});

test('ignores deleted branches', () => {
  fakeGitleaks(1);
  expect(push(none).status).toBe(0);
});
