import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { hashToken, newToken } from '#lib/server/token.ts';
import { freePort } from '../app.ts';
import { request } from '../http.ts';
import { photo, upload } from '../pictures.ts';

// Runs the commands of docs/betrieb.md as they are written there, only in other folders. An
// assertion that fails prints its values. So none of them contains a token.

const root = path.resolve(import.meta.dirname, '../..');
const guide = readFileSync(path.join(root, 'docs/betrieb.md'), 'utf8');
const ORIGIN = 'https://party.example';
const run = promisify(execFile);

let folder: string;
let port: number;
let env: NodeJS.ProcessEnv;

/** The block of commands in the guide that contains this text. */
function commands(part: string): string {
  const blocks = [...guide.matchAll(/^```sh\n([\s\S]*?)^```$/gm)].map(([, block]) => block ?? '');
  const found = blocks.filter((block) => block.includes(part));
  if (found.length !== 1) throw new Error(`${found.length} blocks in the guide contain ${part}`);
  return (found[0] ?? '')
    .replaceAll('/opt/vitein', root)
    .replaceAll('/var/backups/vitein', path.join(folder, 'backups'))
    .replaceAll('/usr/local/sbin/', `${folder}/bin/`)
    .replaceAll('/etc/cron.d/', `${folder}/cron/`);
}

const shell = async (script: string) => {
  const { stdout } = await run('sh', ['-c', script], { env, cwd: root });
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
    `docker compose exec -T db psql --username=vitein --dbname=vitein --tuples-only --no-align --command "${command}"`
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
  expect(files).toHaveLength(2);
  for (const file of files) {
    expect(file).toMatch(/^vitein-\d{8}-\d{6}\.(dump|tar)$/);
    expect(statSync(path.join(folder, 'backups', file)).mode & 0o777).toBe(0o600);
  }

  // Everything that happens afterwards is gone, also the event itself.
  await sql('delete from event');
  expect((await request(port, { path: '/e/party' })).status).toBe(404);
  const restore = commands('pg_restore --username=vitein');
  const name = path.join(folder, 'backups', files[0]?.replace('.dump', '') ?? '');

  // A backup that cannot be read changes nothing.
  await sql('create table still_here ()');
  await expect(shell(`backup=${name}-missing\n${restore}`)).rejects.toThrow();
  expect((await sql(`select to_regclass('still_here')`)).trim()).toBe('still_here');

  const owners = await shell(`backup=${name}\n${restore}`);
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

test('no backup stays longer than seven days, and one that fails leaves nothing behind', async () => {
  const lines = readFileSync(path.join(folder, 'cron/vitein'), 'utf8').split('\n');
  const clean = lines.find((line) => line.includes('-delete')) ?? '';
  // Every hour. So the age in the command plus one hour is the longest time.
  expect(clean).toMatch(/^0 \* \* \* \* root find /);
  const minutes = Number(/-mmin \+(\d+)/.exec(clean)?.[1]);
  expect(minutes + 60).toBeLessThanOrEqual(7 * 24 * 60);

  const [old, recent] = backups().map((file) => path.join(folder, 'backups', file));
  if (!old || !recent) throw new Error('The backup is missing');
  const age = (file: string, more: number) => {
    const time = new Date(Date.now() - (minutes + more) * 60_000);
    utimesSync(file, time, time);
  };
  age(old, 2);
  age(recent, -2);
  await shell(clean.replace(/^.* root /, '').replace(/ 2>&1.*$/, ''));
  expect(backups()).toEqual([path.basename(recent)]);

  await shell('docker compose stop db');
  await expect(shell('vitein-backup')).rejects.toThrow();
  expect(backups()).toEqual([path.basename(recent)]);
}, 120_000);
