import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';

// Copies the hook into the Git folder instead of pointing Git at .githooks. Otherwise the
// checked-out branch would decide which code runs on this machine, even a foreign one.

/** Recognises our own hook, including older versions of it. */
const OURS = '# Searches the commits about to be pushed for secrets.';

const source = path.resolve(import.meta.dirname, '../.githooks/pre-push');
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const configuredFolder = () =>
  spawnSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8' }).stdout.trim();

const folder = path.resolve(git('rev-parse', '--git-common-dir'), 'hooks');
const target = path.join(folder, 'pre-push');

mkdirSync(folder, { recursive: true });
if (existsSync(target) && !readFileSync(target, 'utf8').includes(OURS)) {
  renameSync(target, `${target}.old`);
  console.log(`Kept the previous hook as ${target}.old`);
}
copyFileSync(source, target);
chmodSync(target, 0o755);

// Earlier versions of this project set the path to .githooks.
if (configuredFolder() === '.githooks') git('config', '--local', '--unset-all', 'core.hooksPath');
// Any other value, such as a global one, would hide the hook.
if (configuredFolder()) git('config', '--local', 'core.hooksPath', folder);
