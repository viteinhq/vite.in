import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { connect } from 'node:net';
import path from 'node:path';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  announceFiles,
  changePicture,
  dropFiles,
  findOwnPicture,
  removePicture,
  storePicture
} from '#lib/server/db/pictures.ts';
import { deleteFiles } from '#lib/server/db/file-deletion.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import {
  fileNamesOf,
  newStorageKey,
  previewNameOf,
  writeFiles
} from '#lib/server/picture-files.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { DAY, inDays, ORIGIN, useParty, type Party } from '../party.ts';
import { encode, photo, upload } from '../pictures.ts';
import { useFolder } from '../folder.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// Which files exist, on a real file system. The app never lists its folder, so only the tests see
// what it would leave behind.

const NAMES = /[\da-f]{32}/;
const HOUR = 60 * 60 * 1000;

describe.each(POSTGRES_VERSIONS)('the list of files on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  const folder = useFolder();
  let pool: Pool;
  let db: NodePgDatabase;
  let log: string[];
  let right: Parameters<typeof storePicture>[1];
  let eventId: string;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });
  afterAll(() => pool.end());
  beforeEach(async () => {
    log = [];
    for (const method of ['log', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((text: string) => void log.push(text));
    }
    const token = newToken();
    const created = await createEventWithHostLink(
      db,
      {
        ...{ title: 'Party', theme: 'plakat', locale: 'de', hostName: 'Kim', status: 'published' },
        ...{ startsAt: inDays(7), timezone: 'Europe/Zurich' }
      },
      token,
      30
    );
    if (!created) throw new Error('The event was not created');
    eventId = created.id;
    right = { publicId: created.publicId, token, retentionDays: 30 };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await pool.query('delete from event');
    await pool.query('delete from file_deletion');
    for (const name of folder.files()) rmSync(path.join(folder.path, name), { recursive: true });
  });

  const content = new Uint8Array([1]);
  const list = async () =>
    (
      await pool.query<{ name: string; minutes: number }>(
        `select file_name as name, round(extract(epoch from not_before - now()) / 60)::int as minutes
         from file_deletion order by file_name`
      )
    ).rows;
  const newFiles = async () => {
    const storageKey = newStorageKey();
    const fileNames = fileNamesOf(storageKey);
    await announceFiles(db, fileNames);
    await writeFiles(
      folder.path,
      fileNames.map((fileName) => ({ fileName, content }))
    );
    return { storageKey, fileNames, alt: null, focus: 'center' as const };
  };

  test('new files are on it for an hour, until a picture uses them', async () => {
    const files = await newFiles();
    expect(await list()).toEqual(files.fileNames.map((name) => ({ name, minutes: 60 })));
    await deleteFiles(db, folder.path);
    expect(folder.files()).toEqual(files.fileNames);
    expect(await storePicture(db, right, files)).toMatchObject({ id: eventId });
    expect(await list()).toEqual([]);
    // Too late, they belong to a picture.
    await dropFiles(db, files.fileNames);
    await deleteFiles(db, folder.path);
    expect(folder.files()).toEqual(files.fileNames);
    expect(log).toEqual([]);
  });

  test('files that no picture uses go after an hour, with or without the files', async () => {
    const files = await newFiles();
    await announceFiles(db, fileNamesOf(newStorageKey()));
    await pool.query("update file_deletion set not_before = not_before - interval '1 hour'");
    await deleteFiles(db, folder.path);
    expect([folder.files(), await list()]).toEqual([[], []]);
    expect(await storePicture(db, right, files)).toBe('late');
    expect(await findOwnPicture(db, eventId)).toBeUndefined();
    expect(log).toEqual(['Files deleted: 4']);
  });

  test('an old picture that a new one replaces goes, the new one stays', async () => {
    const [first, second] = [await newFiles(), await newFiles()];
    await storePicture(db, right, first);
    // If the new one arrives too late, the old one stays.
    expect(
      await storePicture(db, right, { ...second, fileNames: fileNamesOf('f'.repeat(32)) })
    ).toBe('late');
    expect(await findOwnPicture(db, eventId)).toBeDefined();
    await storePicture(db, right, second);
    expect((await list()).map(({ name }) => name)).toEqual(first.fileNames);
    await deleteFiles(db, folder.path);
    expect(folder.files()).toEqual(second.fileNames);
  });

  test('a picture is only changed or removed by what the host has seen', async () => {
    await storePicture(db, right, await newFiles());
    const old = await findOwnPicture(db, eventId);
    await storePicture(db, right, await newFiles());
    const current = await findOwnPicture(db, eventId);
    const details = { alt: 'Cake', focus: 'top' } as const;
    expect(await changePicture(db, right, old?.id ?? '', details)).toBe('gone');
    expect(await removePicture(db, right, old?.id ?? '')).toMatchObject({ id: eventId });
    expect(await findOwnPicture(db, eventId)).toEqual(current);
    expect(await changePicture(db, right, current?.id ?? '', details)).toMatchObject({
      id: eventId
    });
    expect(await findOwnPicture(db, eventId)).toEqual({ id: current?.id, ...details });
  });

  test('an event that starts or is cancelled during the request keeps its picture', async () => {
    await storePicture(db, right, await newFiles());
    const picture = await findOwnPicture(db, eventId);
    for (const change of ["starts_at = now() - interval '1 second'", "status = 'cancelled'"]) {
      await pool.query(
        `update event set status = 'published', starts_at = now() + interval '7 days'`
      );
      await pool.query(`update event set ${change}`);
      const details = { alt: 'Other', focus: 'top' as const };
      expect(await changePicture(db, right, picture?.id ?? '', details)).toBe('closed');
      expect(await storePicture(db, right, await newFiles())).toBe('closed');
      expect(await findOwnPicture(db, eventId)).toEqual(picture);
    }
  });

  test('a file that cannot be deleted stays on it and keeps no other', async () => {
    const [blocked, other] = [await newFiles(), await newFiles()];
    // Nothing but a file can be deleted like a file.
    const [name = ''] = blocked.fileNames;
    rmSync(path.join(folder.path, name));
    mkdirSync(path.join(folder.path, name));
    await dropFiles(db, [...blocked.fileNames, ...other.fileNames]);
    await deleteFiles(db, folder.path);
    expect(folder.files()).toEqual([name]);
    expect(await list()).toEqual([{ name, minutes: 0 }]);
    expect(log).toHaveLength(2);
    expect(log[0]).toMatch(/^Files that could not be deleted: 1 \(code E[A-Z]+\)$/);
    expect(log[1]).toBe('Files deleted: 3');
    rmSync(path.join(folder.path, name), { recursive: true });
    await deleteFiles(db, folder.path);
    expect(await list()).toEqual([]);
  });

  test('all stay on it while there is no folder', async () => {
    const { fileNames } = await newFiles();
    await dropFiles(db, fileNames);
    await deleteFiles(db, path.join(folder.path, 'missing'));
    expect(await list()).toHaveLength(2);
    expect(log).toEqual(['Files that could not be deleted: 2 (code ENOENT)']);
  });

  test('a name that the app has not made leads to no file', async () => {
    writeFileSync(path.join(folder.path, 'other'), '');
    await pool.query(`insert into file_deletion (file_name) values ('other'), ('../other')`);
    await deleteFiles(db, folder.path);
    expect(folder.files()).toEqual(['other']);
    expect(log).toEqual(['Files that could not be deleted: 2 (code unknown)']);
  });

  test('several runs at once delete every file once', async () => {
    for (let index = 0; index < 10; index++) await dropFiles(db, (await newFiles()).fileNames);
    await Promise.all(Array.from({ length: 4 }, () => deleteFiles(db, folder.path)));
    expect([folder.files(), await list()]).toEqual([[], []]);
    const counts = log.map((line) => Number(/^Files deleted: (\d+)$/.exec(line)?.[1]));
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(20);
  });

  test('a run never takes the files of an upload that finishes at the same moment', async () => {
    for (let round = 0; round < 10; round++) {
      const files = await newFiles();
      await dropFiles(db, files.fileNames);
      const [stored] = await Promise.all([
        storePicture(db, right, files),
        deleteFiles(db, folder.path)
      ]);
      // The run may have come to only one of them. The app starts another one after every upload.
      if (stored === 'late') await deleteFiles(db, folder.path);
      const isThere = files.fileNames.map((name) => folder.files().includes(name));
      expect(isThere).toEqual(stored === 'late' ? [false, false] : [true, true]);
    }
    await deleteFiles(db, folder.path);
    const picture = await findOwnPicture(db, eventId);
    expect(folder.files()).toHaveLength(picture ? 2 : 0);
    expect(await list()).toEqual([]);
  });

  test('a database that is away is no reason to fail', async () => {
    const away = new Pool({ connectionString: `postgres://x@127.0.0.1:${await freePort()}/x` });
    await deleteFiles(drizzle({ client: away }), folder.path);
    await deleteFiles(drizzle({ client: away }), folder.path, AbortSignal.abort());
    expect(log).toEqual(['The files to delete could not be read (code ECONNREFUSED)']);
    await away.end();
  });
});

describe.each(POSTGRES_VERSIONS)(
  'pictures in the app with Postgres %i',
  { timeout: 120_000 },
  (version) => {
    const folder = useFolder();
    const app = useParty(version, () => ({ DATA_DIR: folder.path, BODY_SIZE_LIMIT: '12M' }));

    const send = async (party: Party, fields: Record<string, string> = {}, picture?: Buffer) =>
      upload(app.port(), party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, fields },
        ...{ picture: picture ?? (await photo()) }
      });
    const pictureOf = async ({ id }: { id: string }) =>
      (
        await app.query<{ id: string; storage_key: string; alt: string | null; focus: string }>(
          `select id, storage_key, alt, focus from asset where event_id = $1 and kind = 'picture'`,
          [id]
        )
      )[0];
    /** Every file that belongs to an event: its picture, and the one that chats show. */
    const filesOf = async ({ id }: Party) => {
      const all = await app.query<{ kind: string; storage_key: string }>(
        'select kind, storage_key from asset where event_id = $1',
        [id]
      );
      return all.flatMap(({ kind, storage_key }) =>
        kind === 'preview' ? [previewNameOf(storage_key)] : fileNamesOf(storage_key)
      );
    };
    const list = () => app.query<{ file_name: string }>('select file_name from file_deletion');
    const noneLeft = async (kept: string[] = []) => {
      await expect.poll(folder.files, { timeout: 60_000 }).toEqual([...kept].sort());
      await expect.poll(list, { timeout: 60_000 }).toEqual([]);
    };
    const remove = async (party: Party) =>
      app.post(
        `${party.address}/host/image?/remove`,
        { id: (await pictureOf(party))?.id ?? '' },
        party.cookie
      );
    const hoursLeft = async (party: Party) =>
      ((await app.readEvent(party)).deleteAfter.getTime() - Date.now()) / HOUR;
    const waiting = async () =>
      (
        await app.query<{ count: number }>(
          `select count(*)::int as count from pg_stat_activity
           where wait_event_type = 'Lock' and datname = current_database()`
        )
      )[0]?.count;

    afterEach(async () => {
      await app.query('delete from event');
      await app.query('delete from file_deletion');
      for (const name of folder.files()) rmSync(path.join(folder.path, name));
    });

    test('upload, replace, change and remove, with no file left behind', async () => {
      const party = await app.invite();
      const first = await send(party, { alt: 'Cake', focus: 'top' });
      expect(first.status).toBe(303);
      expect(first.headers.location).toBe(`${party.address}/host/image#picture`);
      const old = await filesOf(party);
      expect(old).toHaveLength(3);
      expect(await pictureOf(party)).toMatchObject({ alt: 'Cake', focus: 'top' });
      await noneLeft(old);

      expect((await send(party)).status).toBe(303);
      const current = await filesOf(party);
      expect(current.filter((name) => old.includes(name))).toEqual([]);
      expect(await pictureOf(party)).toMatchObject({ alt: null, focus: 'center' });
      await noneLeft(current);

      const { id = '' } = (await pictureOf(party)) ?? {};
      const changed = await upload(app.port(), party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, fields: { id, alt: 'Garden', focus: 'bottom' } }
      });
      expect(changed.status).toBe(303);
      expect(await pictureOf(party)).toMatchObject({ id, alt: 'Garden', focus: 'bottom' });
      // The files of the picture stay. The one for chats shows another part of it now.
      const same = await filesOf(party);
      expect(same.filter((name) => current.includes(name))).toHaveLength(2);
      await noneLeft(same);

      expect((await remove(party)).status).toBe(303);
      expect(await pictureOf(party)).toBeUndefined();
      const [preview = ''] = await filesOf(party);
      expect(same).not.toContain(preview);
      await noneLeft([preview]);
    });

    test('removing works after the start and when the event is cancelled, the rest does not', async () => {
      for (const over of [{ startsAt: inDays(-1) }, { status: 'cancelled' }] as const) {
        const party = await app.invite();
        await send(party);
        const { id = '' } = (await pictureOf(party)) ?? {};
        await app.set(party, over);
        expect((await send(party)).status).toBe(409);
        expect((await send(party, { id }, Buffer.alloc(0))).status).toBe(409);
        expect((await pictureOf(party))?.id).toBe(id);
        expect((await remove(party)).status).toBe(303);
        expect(await pictureOf(party)).toBeUndefined();
        await noneLeft(await filesOf(party));
        await app.query('delete from event');
        await app.query('delete from file_deletion');
        for (const name of folder.files()) rmSync(path.join(folder.path, name));
      }
    });

    test('each change gives a draft its 14 days again', async () => {
      const party = await app.invite({ status: 'draft' });
      const letPass = () => app.set(party, { deleteAfter: new Date(Date.now() + DAY) });
      await letPass();
      await send(party);
      expect(await hoursLeft(party)).toBeCloseTo(14 * 24, 0);
      // Replacing it does the same.
      await letPass();
      expect((await send(party)).status).toBe(303);
      expect(await hoursLeft(party)).toBeCloseTo(14 * 24, 0);
      await letPass();
      const { id = '' } = (await pictureOf(party)) ?? {};
      await upload(app.port(), party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, fields: { id, alt: 'Cake' } }
      });
      expect(await hoursLeft(party)).toBeCloseTo(14 * 24, 0);
      await letPass();
      await remove(party);
      expect(await hoursLeft(party)).toBeCloseTo(14 * 24, 0);
    });

    test('a host who deletes the event deletes the files with it', async () => {
      const [party, other] = [await app.invite(), await app.invite()];
      await send(party);
      await send(other);
      const kept = await filesOf(other);
      expect((await app.post(`${party.address}/host/delete`, {}, party.cookie)).status).toBe(303);
      await noneLeft(kept);
    });

    test('a host deletes the event while a picture and the guest list are on their way', async () => {
      const party = await app.invite({}, [{ label: 'How?' }, { label: 'When?' }]);
      await app.crowd(party);
      await send(party);
      // Reads nothing at first, so that the list is on its way for as long as this takes.
      const list = await new Promise<http.IncomingMessage>((resolve, reject) => {
        const path = `${party.address}/host/guests/export`;
        const options = { host: '127.0.0.1', port: app.port(), path, agent: false };
        http.get({ ...options, headers: { cookie: party.cookie } }, resolve).on('error', reject);
      });
      list.on('error', () => {});
      expect(list.statusCode).toBe(200);
      // Whichever comes first, nothing of the picture stays.
      const [sent, deleted] = await Promise.all([
        send(party),
        app.post(`${party.address}/host/delete`, {}, party.cookie)
      ]);
      expect(deleted.status).toBe(303);
      expect([303, 404]).toContain(sent.status);
      const closed = new Promise((resolve) => list.on('close', resolve));
      list.resume();
      await closed;
      expect(list.complete).toBe(false);
      expect(await app.query('select 1 from response where event_id = $1', [party.id])).toEqual([]);
      expect(await pictureOf(party)).toBeUndefined();
      await noneLeft();
      expect(app.output()).not.toContain(party.publicId);
    });

    test('the daily run deletes the files of expired events and drafts', async () => {
      const [party, draft, other] = [
        ...[await app.invite(), await app.invite({ status: 'draft' }), await app.invite()]
      ] as const;
      for (const one of [party, draft, other]) await send(one);
      const kept = await filesOf(other);
      for (const one of [party, draft]) await app.set(one, { deleteAfter: inDays(-1) });
      // The draft has none for chats.
      expect(folder.files()).toHaveLength(8);
      const planned = () =>
        app.query('select name from pgboss.schedule').then(
          (rows) => rows.length,
          () => 0
        );
      await expect.poll(planned, { timeout: 30_000 }).toBe(1);
      await app.query(`insert into pgboss.job (name) values ('delete-expired-events')`);
      await noneLeft(kept);
      expect(await pictureOf(other)).toBeDefined();
    });

    test('several uploads at once leave exactly one picture', async () => {
      const party = await app.invite();
      const answers = await Promise.all([send(party), send(party), send(party)]);
      expect(answers.map(({ status }) => status)).toEqual([303, 303, 303]);
      expect(
        await app.query('select kind from asset where event_id = $1 order by 1', [party.id])
      ).toEqual([{ kind: 'picture' }, { kind: 'preview' }]);
      await noneLeft(await filesOf(party));
    });

    test.each([
      ['deleted', 'delete from event where id = $1', 404],
      ['started', "update event set starts_at = now() - interval '1 day' where id = $1", 409],
      ['cancelled', "update event set status = 'cancelled' where id = $1", 409]
    ])(
      'an upload that finishes after the event was %s leaves nothing',
      async (_, change, status) => {
        const party = await app.invite();
        const other = await app.connect();
        try {
          await other.query('begin');
          await other.query(change, [party.id]);
          const sending = send(party);
          // Its files are written, and it now waits for the change.
          await expect.poll(waiting, { timeout: 30_000 }).toBe(1);
          expect(folder.files()).toHaveLength(2);
          await other.query('commit');
          expect((await sending).status).toBe(status);
        } finally {
          await other.query('rollback');
          other.release();
        }
        expect(await pictureOf(party)).toBeUndefined();
        await noneLeft();
      }
    );

    test('an error of the database between the files and the picture leaves nothing', async () => {
      const party = await app.invite();
      await app.query(`create function refuse() returns trigger language plpgsql as
        $$ begin raise exception 'Secret text'; end $$`);
      await app.query('create trigger refuse before insert on asset execute function refuse()');
      try {
        expect((await send(party, { alt: 'Secret cake' })).status).toBe(500);
      } finally {
        await app.query('drop function refuse cascade');
      }
      expect(await pictureOf(party)).toBeUndefined();
      await noneLeft();
      expect(app.output()).toContain('Unexpected error in /e/[public_id]/host/image');
      expect(app.output()).not.toContain('Secret');
      expect(app.output()).not.toMatch(NAMES);
    });

    test('no file is written before its name is on the list', async () => {
      const party = await app.invite();
      await app.query(`create function refuse() returns trigger language plpgsql as
        $$ begin raise exception 'not now'; end $$`);
      await app.query(
        'create trigger refuse before insert on file_deletion for each row execute function refuse()'
      );
      try {
        expect((await send(party)).status).toBe(500);
      } finally {
        await app.query('drop function refuse cascade');
      }
      expect(await list()).toEqual([]);
      expect(folder.files()).toEqual([]);
      expect(await pictureOf(party)).toBeUndefined();
    });

    test('a file that is already missing keeps nothing from being deleted', async () => {
      const party = await app.invite();
      await send(party);
      const [first = ''] = await filesOf(party);
      rmSync(path.join(folder.path, first));
      const { id = '' } = (await pictureOf(party)) ?? {};
      expect((await app.get(`${party.address}/image/${id}/1600`)).status).toBe(404);
      expect((await app.get(`${party.address}/image/${id}/800`)).status).toBe(200);
      expect((await app.get(party.address)).status).toBe(200);
      expect((await remove(party)).status).toBe(303);
      await noneLeft(await filesOf(party));
    });

    test('while nothing can be written, only the upload fails, and deleting is made up for', async () => {
      const [party, other] = [await app.invite(), await app.invite()];
      await send(party);
      const before = app.output().length;
      chmodSync(folder.path, 0o500);
      try {
        for (const one of [party, other]) {
          const answer = await send(one);
          expect(answer.status).toBe(503);
          expect(answer.body).toContain('Pictures cannot be stored at the moment');
        }
        expect((await app.get(party.address)).status).toBe(200);
        expect((await app.get('/healthz')).status).toBe(200);
        expect(
          (await app.post(other.address, { token: newToken(), name: 'Mia', status: 'yes' })).status
        ).toBe(303);
        // The picture is gone for everybody, its files follow.
        const { id = '' } = (await pictureOf(party)) ?? {};
        expect((await remove(party)).status).toBe(303);
        expect((await app.get(`${party.address}/image/${id}/800`)).status).toBe(404);
        await expect.poll(app.output).toContain('Files that could not be deleted: 3 (code EACCES)');
        expect(folder.files()).toHaveLength(3);
      } finally {
        chmodSync(folder.path, 0o700);
      }
      const lines = app.output().slice(before).split('\n');
      expect(lines.filter((line) => line.startsWith('Pictures cannot be stored'))).toHaveLength(1);
      expect(app.output()).not.toMatch(NAMES);
      expect((await send(other)).status).toBe(303);
      await noneLeft(await filesOf(other));
    });
  }
);

describe.each(POSTGRES_VERSIONS)(
  'an app that is killed, Postgres %i',
  { timeout: 120_000 },
  (version) => {
    const postgres = usePostgres(version);
    const folder = useFolder();
    const apps: ReturnType<typeof startApp>[] = [];
    let pool: Pool;
    let url: string;
    let party: { id: string; address: string; cookie: string };
    let port: number;
    let app: ReturnType<typeof startApp>;

    const start = async () => {
      port = await freePort();
      app = startApp({
        ...{ ORIGIN, PORT: String(port), DATABASE_URL: url, DATA_DIR: folder.path },
        BODY_SIZE_LIMIT: '12M'
      });
      apps.push(app);
      await app.listening;
    };
    beforeEach(async () => {
      url = await postgres.createDatabase();
      await start();
      pool = new Pool({ connectionString: url });
      const token = newToken();
      const created = await createEventWithHostLink(
        drizzle({ client: pool }),
        {
          ...{
            title: 'Party',
            theme: 'plakat',
            locale: 'de',
            hostName: 'Kim',
            status: 'published'
          },
          ...{ startsAt: inDays(7), timezone: 'Europe/Zurich' }
        },
        token,
        30
      );
      if (!created) throw new Error('The event was not created');
      party = {
        ...{ id: created.id, address: `/e/${created.publicId}`, cookie: `host_token=${token}` }
      };
    });
    afterEach(async () => {
      await pool.end();
      await Promise.all(apps.splice(0).map((app) => app.stop()));
      for (const name of folder.files()) rmSync(path.join(folder.path, name));
    });

    const kill = async () => {
      app.signal('SIGKILL');
      await app.ended();
    };
    const send = async (picture?: Buffer) =>
      upload(port, party.address, {
        ...{ cookie: party.cookie, origin: ORIGIN, picture: picture ?? (await photo()) }
      });
    const count = async (query: string) =>
      (await pool.query<{ count: number }>(`select count(*)::int as count from ${query}`)).rows[0]
        ?.count;
    const waiting = (event: string) =>
      count(`pg_stat_activity where ${event} and datname = current_database()`);
    /** The processes for pictures of this app. */
    const processes = () => {
      const lines = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' });
      return lines.split('\n').flatMap((line) => {
        const [pid, parent, ...args] = line.trim().split(/\s+/);
        const isOne = parent === String(app.pid) && args.join(' ').includes('module-typescript');
        return isOne ? [Number(pid)] : [];
      });
    };
    const isRunning = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const letPass = () =>
      pool.query("update file_deletion set not_before = not_before - interval '1 hour'");

    test('while it reads the picture has written nothing', async () => {
      const { body, type } = await encode({ picture: await photo() });
      const socket = connect(port, '127.0.0.1');
      socket.on('error', () => {});
      const head = [
        `POST ${party.address}/host/image?/upload HTTP/1.1`,
        ...['Host: party.example', `Origin: ${ORIGIN}`, `Cookie: ${party.cookie}`],
        ...[`Content-Type: ${type}`, `Content-Length: ${body.length}`, '', '']
      ];
      socket.write(head.join('\r\n'));
      socket.write(body.subarray(0, 1000));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await kill();
      socket.destroy();
      expect(folder.files()).toEqual([]);
      expect(await count('file_deletion')).toBe(0);
    });

    test('while it processes the picture leaves no process and no file', async () => {
      const sending = send(await photo(6000, 6000)).catch(() => 'ended');
      await expect.poll(processes, { interval: 10, timeout: 30_000 }).toHaveLength(1);
      const [child = 0] = processes();
      await kill();
      expect(await sending).toBe('ended');
      await expect.poll(() => isRunning(child), { timeout: 30_000 }).toBe(false);
      expect([folder.files(), await count('file_deletion'), await count('asset')]).toEqual([
        [],
        0,
        0
      ]);
    });

    test('after the files are written keeps them for an hour, then they go', async () => {
      const other = await pool.connect();
      try {
        await other.query('begin');
        await other.query('select 1 from event where id = $1 for update', [party.id]);
        const sending = send().catch(() => 'ended');
        await expect.poll(() => waiting("wait_event_type = 'Lock'"), { timeout: 30_000 }).toBe(1);
        await kill();
        expect(await sending).toBe('ended');
      } finally {
        await other.query('rollback');
        other.release();
      }
      // The connection of the app that was killed gets nothing done any more.
      await expect.poll(() => count('asset')).toBe(0);
      expect(folder.files()).toHaveLength(2);
      expect(await count('file_deletion where not_before > now()')).toBe(2);

      await start();
      await expect.poll(app.output).toContain('Expired events deleted: 0');
      expect(folder.files()).toHaveLength(2);
      await kill();
      await letPass();
      await start();
      await expect.poll(folder.files, { timeout: 30_000 }).toEqual([]);
      await expect.poll(() => count('file_deletion')).toBe(0);
    });

    test('between the two files leaves the first one only for an hour', async () => {
      // What this moment leaves behind: both names on the list, one file, and that one cut off.
      const [first = '', second = ''] = fileNamesOf(newStorageKey());
      await announceFiles(drizzle({ client: pool }), [first, second]);
      writeFileSync(path.join(folder.path, first), 'RIFF');
      await kill();
      await letPass();
      await start();
      await expect.poll(folder.files, { timeout: 30_000 }).toEqual([]);
      await expect.poll(() => count('file_deletion')).toBe(0);
    });

    test('while it deletes a file finishes that at the next start', async () => {
      expect((await send()).status).toBe(303);
      await pool.query(`create function wait() returns trigger language plpgsql as
      $$ begin perform pg_sleep(60); return old; end $$`);
      await pool.query(
        'create trigger wait before delete on file_deletion for each row execute function wait()'
      );
      await pool.query('delete from event');
      await kill();
      await start();
      // The first file is gone, its entry is about to go.
      await expect.poll(() => readdirSync(folder.path).length, { timeout: 30_000 }).toBe(2);
      await expect.poll(() => waiting("wait_event = 'PgSleep'")).toBe(1);
      await kill();
      await pool.query(`select pg_terminate_backend(pid) from pg_stat_activity
      where wait_event = 'PgSleep' and datname = current_database()`);
      await pool.query('drop function wait cascade');
      expect(await count('file_deletion')).toBe(3);
      await start();
      await expect.poll(folder.files, { timeout: 30_000 }).toEqual([]);
      await expect.poll(() => count('file_deletion')).toBe(0);
    });
  }
);
