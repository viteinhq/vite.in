import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort } from '../app.ts';
import { request } from '../http.ts';
import { photo, upload } from '../pictures.ts';
import { waitFor } from './docker.ts';

// Runs the commands of docs/betrieb.md as they are written there, only in other folders. An
// assertion that fails prints its values. So none of them contains a token.

const root = path.resolve(import.meta.dirname, '../..');
const guide = readFileSync(path.join(root, 'docs/betrieb.md'), 'utf8');
const ORIGIN = 'https://party.example';
const run = promisify(execFile);

let folder: string;
let port: number;
let env: NodeJS.ProcessEnv;

/**
 * The block of commands in the guide that contains this text. Its folders are variables, so that no
 * path ever becomes a part of a command.
 */
function commands(part: string): string {
  const blocks = [...guide.matchAll(/^```sh\n([\s\S]*?)^```$/gm)].map(([, block]) => block ?? '');
  const found = blocks.filter((block) => block.includes(part));
  if (found.length !== 1) throw new Error(`${found.length} blocks in the guide contain ${part}`);
  return (found[0] ?? '')
    .replaceAll('/opt/vitein', '$TEST_PROJECT')
    .replaceAll('/var/backups/vitein', '$TEST_FOLDER/backups')
    .replaceAll('/usr/local/sbin/', '$TEST_FOLDER/bin/')
    .replaceAll('/etc/cron.d/', '$TEST_FOLDER/cron/')
    .replaceAll('/root/', '$TEST_FOLDER/')
    .replaceAll('/etc/caddy', '$TEST_FOLDER/caddy')
    .replaceAll('/tmp/caddy-root.crt', '$TEST_FOLDER/caddy-root.crt');
}

const shell = async (script: string, more: NodeJS.ProcessEnv = {}, cwd = root) => {
  const { stdout } = await run('sh', ['-c', script], { env: { ...env, ...more }, cwd });
  return stdout;
};
const backups = () => readdirSync(path.join(folder, 'backups')).sort();

beforeAll(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'vitein-backup-'));
  for (const name of ['bin', 'cron']) mkdirSync(path.join(folder, name));
  port = await freePort();
  env = {
    ...process.env,
    PATH: `${folder}/bin:${process.env.PATH}`,
    ...{ TEST_FOLDER: folder, TEST_PROJECT: root },
    COMPOSE_FILE: path.join(root, 'compose.yaml'),
    COMPOSE_PROJECT_NAME: `vitein-backup-${randomBytes(4).toString('hex')}`,
    // Never the .env file of the developer.
    COMPOSE_ENV_FILES: '/dev/null',
    ORIGIN,
    PORT: String(port),
    POSTGRES_PASSWORD: randomBytes(16).toString('hex'),
    ...{ CREATE_CODE: '', OPERATOR_CONTACT: '', POWERED_BY: '' },
    ...{ RETENTION_DAYS: '', BODY_SIZE_LIMIT: '' }
  };
  await shell(commands('docker compose logs app'));
}, 600_000);

afterAll(async () => {
  await shell('docker compose down --volumes --rmi local --timeout 5');
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

const sql = (command: string) =>
  shell(
    'docker compose exec -T db psql --username=vitein --dbname=vitein --tuples-only --no-align --command "$SQL"',
    { SQL: command }
  );
/** The address of the picture on the invitation, as a guest finds it. */
const pictureOn = async (invitation: string) => {
  const { body } = await request(port, { path: invitation });
  return /\/e\/party\/image\/[0-9a-f-]+\/800/.exec(body)?.[0] ?? '';
};

test('a backup of the guide brings back events and pictures that belong to the app', async () => {
  const token = newToken();
  await sql(
    `with party as (
       insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after)
       values ('party', 'Party', 'plakat', 'en-GB', now() + interval '5 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '9 days')
       returning id
     ) insert into host_link (event_id, token_hash) select id, '${hashToken(token)}' from party`
  );
  const sent = await upload(port, '/e/party', {
    ...{ cookie: `host_token=${token}`, origin: ORIGIN, picture: await photo() }
  });
  expect(sent.status).toBe(303);
  const picture = await pictureOn('/e/party');
  const before = await request(port, { path: picture });
  expect(before.status).toBe(200);

  expect(await shell(commands('cat > /usr/local/sbin/vitein-backup'))).toContain('Backup complete');
  const files = backups();
  expect(files).toHaveLength(3);
  for (const file of files) {
    expect(file).toMatch(/^vitein-\d{8}-\d{6}\.(dump|sha256|tar)$/);
    expect(statSync(path.join(folder, 'backups', file)).mode & 0o777).toBe(0o600);
  }

  // Everything that happens afterwards is gone, also the event itself.
  await sql('delete from event');
  expect((await request(port, { path: '/e/party' })).status).toBe(404);
  const restore = commands('pg_restore --username=vitein');
  const name = path.join(folder, 'backups', files[0]?.replace('.dump', '') ?? '');

  // A backup that cannot be read changes nothing.
  await sql('create table still_here ()');
  await expect(shell(restore, { backup: `${name}-missing` })).rejects.toThrow();
  expect((await sql(`select to_regclass('still_here')`)).trim()).toBe('still_here');

  const owners = await shell(restore, { backup: name });
  const pictures = owners.split('\n').filter((line) => line.includes('.webp'));
  expect(pictures).toHaveLength(2);
  for (const line of owners.trim().split('\n')) expect(line).toContain(' 65532/65532 ');

  expect(await pictureOn('/e/party')).toBe(picture);
  const after = await request(port, { path: picture });
  expect(after.status).toBe(200);
  expect(after.body === before.body).toBe(true);
  // The app can also write to its folder again.
  const again = await upload(port, '/e/party', {
    ...{ cookie: `host_token=${token}`, origin: ORIGIN, picture: await photo() }
  });
  expect(again.status).toBe(303);
}, 600_000);

test('a backup that is not complete changes nothing', async () => {
  const restore = commands('pg_restore --username=vitein');
  const name = path.join(folder, 'backups', backups()[0]?.replace('.dump', '') ?? '');
  const [dump, tar, sums] = ['dump', 'tar', 'sha256'].map((type) =>
    readFileSync(`${name}.${type}`)
  ) as [Buffer, Buffer, Buffer];
  const whole = { dump, tar };
  // The first file of the archive begins after the entry of the folder, and ends with a block.
  const size = parseInt(tar.subarray(512 + 124, 512 + 135).toString(), 8);
  const firstFile = 512 + 512 + Math.ceil(size / 512) * 512;
  expect(firstFile).toBeLessThan(tar.length - 1024);
  const parts = [
    ...[0, 0.25, 0.5, 0.75, 0.95].map((part) => ({
      ...whole,
      dump: dump.subarray(0, Math.floor(dump.length * part))
    })),
    { ...whole, dump: dump.subarray(0, -1) },
    ...[0, 512, firstFile, firstFile + 700, tar.length - 1024, tar.length - 1].map((length) => ({
      ...whole,
      tar: tar.subarray(0, length)
    }))
  ];
  await sql('create table still_here ()');
  const attempt = async (backup = name) => {
    const result = await shell(restore, { backup }).then(
      () => 'restored',
      () => 'stopped'
    );
    return { result, there: (await sql(`select to_regclass('still_here')`)).trim() };
  };
  const untouched = { result: 'stopped', there: 'still_here' };
  for (const [index, part] of parts.entries()) {
    writeFileSync(`${name}.dump`, part.dump);
    writeFileSync(`${name}.tar`, part.tar);
    expect({ index, ...(await attempt()) }).toEqual({ index, ...untouched });
    // Also when the checksums are those of the incomplete files: a dump is read to its end.
    if (part.tar !== whole.tar) continue;
    await shell('(sha256sum < "$backup.dump"; sha256sum < "$backup.tar") > "$backup.sha256"', {
      backup: name
    });
    expect({ index, ...(await attempt()) }).toEqual({ index, ...untouched });
    writeFileSync(`${name}.sha256`, sums);
  }
  for (const [type, content] of Object.entries(whole)) writeFileSync(`${name}.${type}`, content);
  rmSync(`${name}.sha256`);
  expect(await attempt()).toEqual(untouched);

  // Damaged checksums prove nothing about the files.
  const [first = '', second = ''] = sums.toString().split(/(?<=\n)/);
  for (const damaged of ['', first, second, second + first, `${first}x${second}`, `${first}\n`]) {
    writeFileSync(`${name}.sha256`, damaged);
    expect(await attempt()).toEqual(untouched);
  }
  writeFileSync(`${name}.sha256`, sums);

  // Files of two backups, each of them complete.
  await shell('tar -cf "$backup.tar" -C "$TEST_FOLDER/cron" .', { backup: name });
  expect(await attempt()).toEqual(untouched);
  writeFileSync(`${name}.tar`, tar);

  // The same under another name, beside the complete backup that it comes from.
  const moved = path.join(folder, 'moved');
  for (const type of ['dump', 'tar', 'sha256']) copyFileSync(`${name}.${type}`, `${moved}.${type}`);
  writeFileSync(`${moved}.tar`, tar.subarray(0, firstFile));
  expect(await attempt(moved)).toEqual(untouched);
  expect((await request(port, { path: await pictureOn('/e/party') })).status).toBe(200);

  // Complete, it may have any name. It also comes back after an attempt that has ended in the middle.
  writeFileSync(`${moved}.tar`, tar);
  // Until then, nothing incomplete becomes a backup.
  const before = backups();
  const halfway = restore.replace(/docker compose cp - .* &&/, 'false &&');
  expect(halfway).not.toBe(restore);
  await expect(shell(halfway, { backup: moved })).rejects.toThrow();
  await expect(shell('vitein-backup')).rejects.toThrow('restore');
  expect(backups()).toEqual(before);
  expect(await attempt(moved)).toEqual({ result: 'restored', there: '' });
  expect((await request(port, { path: await pictureOn('/e/party') })).status).toBe(200);
  expect(await shell('vitein-backup')).toContain('Backup complete');
}, 300_000);

test('no backup stays longer than seven days, and one that fails leaves nothing behind', async () => {
  const lines = readFileSync(path.join(folder, 'cron/vitein'), 'utf8').split('\n');
  const clean = lines.find((line) => line.includes('-delete')) ?? '';
  // Every hour. So the age in the command plus one hour is the longest time.
  expect(clean).toMatch(/^0 \* \* \* \* root find /);
  const minutes = Number(/-mmin \+(\d+)/.exec(clean)?.[1]);
  expect(minutes + 60).toBeLessThanOrEqual(7 * 24 * 60);

  const [old, recent, ...others] = backups().map((file) => path.join(folder, 'backups', file));
  for (const file of others) rmSync(file);
  if (!old || !recent) throw new Error('The backup is missing');
  const age = (file: string, more: number) => {
    const time = new Date(Date.now() - (minutes + more) * 60_000);
    utimesSync(file, time, time);
  };
  age(old, 2);
  age(recent, -2);
  // What is left of files that somebody has copied to the server.
  const hidden = path.join(folder, 'backups/.vitein-old.tar.Xy12Zz');
  writeFileSync(hidden, '');
  age(hidden, 2);
  await shell(clean.replace(/^.* root /, '').replace(/ 2>&1.*$/, ''));
  expect(backups()).toEqual([path.basename(recent)]);

  await shell('docker compose stop db');
  await expect(shell('vitein-backup')).rejects.toThrow();
  expect(backups()).toEqual([path.basename(recent)]);
}, 120_000);

/** Commands that do nothing but this. */
function pretend(names: string[], script = 'exit 0'): NodeJS.ProcessEnv {
  const bin = mkdtempSync(path.join(folder, 'pretend-'));
  for (const name of names) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  return { HOME: bin, PATH: `${bin}:${env.PATH}` };
}

test('a copy on another computer stays as long, also when the server does not answer', async () => {
  const away = pretend(
    ['rsync'],
    // Keeps what it was called with, and what was in the folder then. Leaves a part of a file. A
    // slow one goes on until somebody lets it, and then gives its file the final name.
    `if [ "$SLOW" ]; then
  touch "$HOME/vitein-backup/.vitein-large.tar.Ef56Gh" "$HOME/started"
  while [ ! -e "$HOME/finish" ]; do sleep 0.1; done
  exec mv "$HOME/vitein-backup/.vitein-large.tar.Ef56Gh" "$HOME/vitein-backup/vitein-large.tar"
fi
printf '%s\\n' "$@" > "$HOME/arguments"
ls -A "$HOME/vitein-backup" > "$HOME/during"
touch "$HOME/vitein-backup/.vitein-next.tar.Ab34Cd"
exit 30`
  );
  const home = away.HOME ?? '';
  writeFileSync(
    path.join(home, 'crontab'),
    `#!/bin/sh
if [ "$1" = -l ]; then exec cat "$HOME/jobs"; fi
jobs=$(cat)
echo "$jobs" > "$HOME/jobs"
`,
    { mode: 0o755 }
  );
  const jobs = () => readFileSync(path.join(home, 'jobs'), 'utf8');
  await shell(commands('vitein-backup-copy'), away);
  expect(jobs()).toBe('10 * * * * "$HOME/vitein-backup-copy"\n');
  // Once more, for a new version of the script, and beside another job.
  writeFileSync(path.join(home, 'jobs'), `0 1 * * * other\n${jobs()}`);
  await shell(commands('vitein-backup-copy'), away);
  expect(jobs()).toBe('0 1 * * * other\n10 * * * * "$HOME/vitein-backup-copy"\n');
  const copy = path.join(home, 'vitein-backup');
  expect(statSync(copy).mode & 0o777).toBe(0o700);
  for (const [name, minutes] of [
    ['vitein-old.dump', 7 * 24 * 60 - 58],
    ['vitein-new.dump', 7 * 24 * 60 - 62],
    // What is left of a transfer that has been interrupted, and a file that is still growing.
    ['.vitein-new.tar.Xy12Zz', 62],
    ['.vitein-new.dump.Ij78Kl', 5]
  ] as const) {
    const time = new Date(Date.now() - minutes * 60_000);
    writeFileSync(path.join(copy, name), '');
    utimesSync(path.join(copy, name), time, time);
  }
  await shell('"$HOME/vitein-backup-copy"', away);
  const lines = (name: string) => readFileSync(path.join(home, name), 'utf8').trim().split('\n');
  // Everything old is gone before the server is asked, so nothing waits for its answer.
  expect(lines('during').sort()).toEqual(['.vitein-new.dump.Ij78Kl', 'vitein-new.dump']);
  expect(readdirSync(copy).sort()).toEqual([
    ...['.vitein-new.dump.Ij78Kl', '.vitein-next.tar.Ab34Cd', 'vitein-new.dump']
  ]);
  expect(lines('arguments')).toEqual([
    '--archive',
    '--timeout=300',
    '--rsh=ssh -o ConnectTimeout=30',
    '--exclude=*.part',
    `root@fest.example.com:${folder}/backups/`,
    `${copy}/`
  ]);

  // A large file needs longer than an hour. The next run leaves it alone.
  const slow = shell('"$HOME/vitein-backup-copy"', { ...away, SLOW: 'yes' });
  await waitFor('the slow run', () => Promise.resolve(existsSync(path.join(home, 'started'))), 10);
  await shell('"$HOME/vitein-backup-copy"', away);
  writeFileSync(path.join(home, 'finish'), '');
  await slow;
  expect(readdirSync(copy)).toContain('vitein-large.tar');
}, 30_000);

test('an update names the version that ran before, also after a return to an older one', async () => {
  const [origin, project] = [path.join(folder, 'origin'), path.join(folder, 'project')];
  const tools: NodeJS.ProcessEnv = {
    ...pretend(['docker', 'vitein-backup']),
    TEST_PROJECT: project
  };
  const identity = ['user.name=Kim', 'user.email=kim@example.com', 'commit.gpgsign=false'];
  const git = async (cwd: string, ...args: string[]) => {
    const { stdout } = await run('git', [...identity.flatMap((one) => ['-c', one]), ...args], {
      cwd
    });
    return stdout.trim();
  };
  const head = (cwd: string) => git(cwd, 'rev-parse', 'HEAD');
  const publish = async () => {
    await git(origin, 'commit', '--quiet', '--allow-empty', '--message=Version');
    return head(origin);
  };
  const previous = () => readFileSync(path.join(folder, 'vitein-previous'), 'utf8').trim();
  const update = () => shell(commands('git pull'), tools, project);
  /** What the guide says about an update that has stopped. */
  const [, again = ''] = /^- [^\n]*Abbruch[^\n]*`(git checkout [^`]*)`/m.exec(guide) ?? [];
  const calls = path.join(folder, 'calls');

  mkdirSync(origin);
  await git(origin, 'init', '--quiet', '--initial-branch=main');
  const first = await publish();
  await git(folder, 'clone', '--quiet', origin, project);
  const second = await publish();
  await update();
  expect({ now: await head(project), before: previous() }).toEqual({ now: second, before: first });

  await shell(commands('git checkout --detach'), tools, project);
  expect(await head(project)).toBe(first);
  const third = await publish();
  await update();
  expect({ now: await head(project), before: previous() }).toEqual({ now: third, before: first });
  expect(await git(project, 'branch', '--show-current')).toBe('main');

  // Whatever stops the next one, trying again still names the version that runs.
  const stopped = {
    'git switch': () => writeFileSync(path.join(project, '.git/index.lock'), ''),
    'git pull': () => renameSync(origin, `${origin}-away`),
    'docker compose build': () => writeFileSync(path.join(folder, 'no-docker'), '')
  };
  const repair = () => {
    rmSync(path.join(project, '.git/index.lock'), { force: true });
    rmSync(path.join(folder, 'no-docker'), { force: true });
    if (existsSync(`${origin}-away`)) renameSync(`${origin}-away`, origin);
  };
  writeFileSync(
    path.join(tools.HOME ?? '', 'docker'),
    '#!/bin/sh\necho "$(git rev-parse HEAD) $*" >> "$TEST_FOLDER/calls"\n[ ! -e "$TEST_FOLDER/no-docker" ]\n',
    { mode: 0o755 }
  );
  for (const [step, stop] of Object.entries(stopped)) {
    // A version that somebody has returned to.
    await git(project, 'checkout', '--quiet', '--detach', first);
    const next = await publish();
    stop();
    await expect(update()).rejects.toThrow();
    repair();
    rmSync(calls, { force: true });
    await shell(again.replace('/root/', '$TEST_FOLDER/'), tools, project);
    expect({ step, now: await head(project) }).toEqual({ step, now: first });
    // The image is the one of this version again, whenever somebody starts it.
    expect(readFileSync(calls, 'utf8')).toBe(`${first} compose build\n`);
    await update();
    expect({ step, now: await head(project), before: previous() }).toEqual({
      ...{ step, now: next, before: first }
    });
  }
}, 30_000);

test('cleaning up keeps the settings while the data is still there', async () => {
  const project = path.join(folder, 'trial');
  mkdirSync(project);
  writeFileSync(path.join(project, '.env'), '');
  for (const name of ['caddy', 'backups']) {
    mkdirSync(path.join(folder, name), { recursive: true });
  }
  for (const name of ['bin/vitein-backup', 'cron/vitein']) {
    writeFileSync(path.join(folder, name), '');
  }
  const script = commands('docker volume rm');
  // Nothing outside of the folder of this test.
  expect(script).not.toMatch(/\s\/\S/);
  const left = async (docker: string) => {
    const tools = { ...pretend(['docker'], docker), TEST_PROJECT: project };
    await shell(script, tools).catch(() => undefined);
    return ['trial/.env', 'caddy', 'backups', 'bin/vitein-backup', 'cron/vitein'].filter((name) =>
      existsSync(path.join(folder, name))
    );
  };
  const everything = await left('exit 1');
  expect(everything).toHaveLength(5);
  // Docker keeps a volume that something else uses, and only says so. Only the folder gives the
  // project its name, so this is the one in the guide.
  const volumes = 'volume ls --quiet --filter label=com.docker.compose.project=vitein';
  expect(await left(`if [ "$*" = "${volumes}" ]; then echo vitein_files; fi`)).toEqual(everything);
  expect(await left('[ "$1 $2" != "volume ls" ]')).toEqual(everything);

  expect(await left('exit 0')).toEqual([]);
}, 30_000);
