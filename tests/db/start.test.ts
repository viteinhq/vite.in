import { once } from 'node:events';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterEach, describe, expect, test } from 'vitest';
import { Client } from 'pg';
import { MIGRATION_LOCK, migrateDatabase } from '#lib/server/db/migrate.ts';
import { freePort, startApp } from '../app.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

const MIGRATIONS = (await readdir('drizzle')).sort();
const TABLES = ['companion', 'event', 'host_link', 'response'];

describe.each(POSTGRES_VERSIONS)(
  'starting the app with Postgres %i',
  { timeout: 60_000 },
  (version) => {
    const postgres = usePostgres(version);
    const apps: ReturnType<typeof startApp>[] = [];
    const start = async (url: string) => {
      const port = await freePort();
      const app = startApp({
        ORIGIN: `http://localhost:${port}`,
        PORT: String(port),
        DATABASE_URL: url
      });
      apps.push(app);
      return app;
    };

    afterEach(async () => {
      await Promise.all(apps.splice(0).map((app) => app.stop()));
    });

    const rows = async (url: string, query: string) => (await postgres.run(url, query)).rows;
    const tables = async (url: string) =>
      (
        await rows(
          url,
          "select table_name from information_schema.tables where table_schema = 'public' order by 1"
        )
      ).map((row) => row.table_name);
    const migrations = (url: string) => rows(url, 'select * from drizzle.__drizzle_migrations');
    /** Everything that a migration could change: columns, constraints, indexes and the history. */
    const state = async (url: string) => ({
      columns: await rows(
        url,
        "select table_name, column_name, data_type, column_default, is_nullable, character_maximum_length from information_schema.columns where table_schema = 'public' order by 1, 2"
      ),
      constraints: await rows(
        url,
        "select oid, conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace order by oid"
      ),
      indexes: await rows(
        url,
        "select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1"
      ),
      migrations: await migrations(url),
      events: await rows(url, 'select * from event')
    });

    test('an empty database gets the schema, a second start changes nothing', async () => {
      const url = await postgres.createDatabase();
      const first = await start(url);
      await first.listening;
      await first.stop();
      expect(await tables(url)).toEqual(TABLES);

      await postgres.run(
        url,
        "insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, delete_after) values ('id', 'Party', 'plain', 'de', now(), 'Europe/Zurich', 'Kim', now() + interval '1 day')"
      );
      const before = await state(url);
      expect(before.migrations).toHaveLength(MIGRATIONS.length);
      expect(before.events).toHaveLength(1);

      await (
        await start(url)
      ).listening;
      expect(await state(url)).toEqual(before);
    });

    test('an event from before the designs keeps its values and shows the first design', async () => {
      const url = await postgres.createDatabase();
      const [first = ''] = MIGRATIONS;
      const folder = await mkdtemp(path.join(tmpdir(), 'migrations-'));
      const client = new Client({ connectionString: url });
      try {
        await cp(path.join('drizzle', first), path.join(folder, first), { recursive: true });
        await client.connect();
        await migrate(drizzle({ client }), { migrationsFolder: folder });
      } finally {
        await client.end();
        await rm(folder, { recursive: true });
      }
      await postgres.run(
        url,
        "insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, delete_after) values ('one', 'Party', 'plakat', 'de', now(), 'Europe/Zurich', 'Kim', now() + interval '1 day'), ('two', 'Party', 'plain', 'de', now(), 'Europe/Zurich', 'Kim', now() + interval '1 day')"
      );
      const before = await rows(url, 'select * from event order by public_id');
      expect(before).toHaveLength(2);
      expect(Object.keys(before[0] ?? {})).not.toContain('highlight');

      await migrateDatabase(url);
      expect(await rows(url, 'select * from event order by public_id')).toEqual(
        before.map((row) => ({ ...row, theme_variant: 1, highlight: null }))
      );
    });

    test('two apps that start at the same time migrate exactly once', async () => {
      const url = await postgres.createDatabase();
      const blocker = new Client({ connectionString: url });
      await blocker.connect();
      try {
        // Holding the lock makes sure that both apps really arrive at the same time.
        await blocker.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
        const both = [await start(url), await start(url)];
        await expect
          .poll(
            () =>
              rows(
                url,
                "select count(*)::int as waiting from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())"
              ),
            { timeout: 30_000 }
          )
          .toEqual([{ waiting: 2 }]);
        expect(await tables(url)).toEqual([]);

        await blocker.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]);
        await Promise.all(both.map((app) => app.listening));
      } finally {
        await blocker.end();
      }
      expect(await tables(url)).toEqual(TABLES);
      expect(await migrations(url)).toHaveLength(MIGRATIONS.length);
    });

    test.each([
      ['breaks', 'the connection was lost'],
      ['is ended by Postgres', 'code 57P01']
    ])('a connection that %s during the migration is reported', async (how, reason) => {
      const url = await postgres.createDatabase();
      // Stands between the app and Postgres, so that the test can break the connection.
      const sockets: Socket[] = [];
      const proxy = createServer((incoming) => {
        const outgoing = connect(Number(new URL(url).port), new URL(url).hostname);
        for (const socket of [incoming, outgoing]) sockets.push(socket.on('error', () => {}));
        incoming.pipe(outgoing).pipe(incoming);
      });
      await once(proxy.listen(0, '127.0.0.1'), 'listening');
      const proxied = new URL(url);
      proxied.hostname = '127.0.0.1';
      proxied.port = String((proxy.address() as AddressInfo).port);

      const blocker = new Client({ connectionString: url });
      await blocker.connect();
      try {
        await blocker.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
        const app = await start(proxied.href);
        const waiting =
          "from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())";
        await expect
          .poll(() => rows(url, `select 1 ${waiting}`), { timeout: 30_000 })
          .toHaveLength(1);
        if (how === 'breaks') for (const socket of sockets) socket.destroy();
        else await rows(url, `select pg_terminate_backend(pid) ${waiting}`);

        expect(await app.ended()).toBe(1);
        expect(app.output()).toBe(`The database could not be migrated (${reason})\n`);
        expect(await tables(url)).toEqual([]);
      } finally {
        await blocker.end();
        for (const socket of sockets) socket.destroy();
        proxy.close();
      }
    });

    test('a failed migration keeps the app from starting and leaves nothing half done', async () => {
      const url = await postgres.createDatabase();
      // The migration creates the tables in alphabetical order, so "companion" succeeds first.
      await postgres.run(url, 'create table event (id int)');
      const app = await start(url);

      expect(await app.ended()).toBe(1);
      expect(app.output()).not.toContain('Listening on');
      expect(app.output()).toContain('The database could not be migrated (code 42P07)');
      expect(await tables(url)).toEqual(['event']);
      expect(await migrations(url)).toEqual([]);
    });
  }
);
