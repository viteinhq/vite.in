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
import { COMPLETE, freePort, startApp } from '../app.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

const MIGRATIONS = (await readdir('drizzle')).sort();
const TABLES = [
  ...[
    'answer',
    'asset',
    'companion',
    'event',
    'file_deletion',
    'guest_link',
    'host_link',
    'household',
    'invitee'
  ],
  ...['question', 'response']
];

/** What an event from before has in the columns for changes. */
const UNCHANGED = {
  ...{ previous_details: null, details_changed_at: null, rescheduled_at: null },
  ...{ reinstated_at: null, cancel_message: null, calendar_sequence: 0 },
  open_replies: true
};
/** The same for a response. The moment of the update, so that no change before it counts. */
const CONFIRMED = {
  confirmed_at: expect.any(Date) as Date,
  // Nobody has assigned it yet.
  ...{ household_id: null, not_on_list: false },
  ...{ via_household_id: null, invitee_id: null }
};

describe.each(POSTGRES_VERSIONS)(
  'starting the app with Postgres %i',
  { timeout: 60_000 },
  (version) => {
    const postgres = usePostgres(version);
    const apps: ReturnType<typeof startApp>[] = [];
    const start = async (url: string) => {
      const port = await freePort();
      const app = startApp({
        ...COMPLETE,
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

    /** The same without what differs between two databases, and with the triggers. */
    const schema = async (url: string) => {
      const { columns, constraints, indexes } = await state(url);
      return {
        ...{ columns, indexes },
        constraints: constraints
          .map(({ conname, pg_get_constraintdef }) => ({ conname, pg_get_constraintdef }))
          .sort((one, other) => String(one.conname).localeCompare(String(other.conname))),
        triggers: await rows(
          url,
          'select pg_get_triggerdef(oid) as trigger, pg_get_functiondef(tgfoid) as function from pg_trigger where not tgisinternal order by 1'
        )
      };
    };

    /** Creates the schema as an earlier version of the app has left it. */
    const migrateFirst = async (url: string, count: number) => {
      const folder = await mkdtemp(path.join(tmpdir(), 'migrations-'));
      const client = new Client({ connectionString: url });
      try {
        for (const name of MIGRATIONS.slice(0, count)) {
          await cp(path.join('drizzle', name), path.join(folder, name), { recursive: true });
        }
        await client.connect();
        await migrate(drizzle({ client }), { migrationsFolder: folder });
      } finally {
        await client.end();
        await rm(folder, { recursive: true });
      }
    };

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
      await migrateFirst(url, 1);
      await postgres.run(
        url,
        "insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, delete_after) values ('one', 'Party', 'plakat', 'de', now(), 'Europe/Zurich', 'Kim', now() + interval '1 day'), ('two', 'Party', 'plain', 'de', now(), 'Europe/Zurich', 'Kim', now() + interval '1 day')"
      );
      const before = await rows(url, 'select * from event order by public_id');
      expect(before).toHaveLength(2);
      expect(Object.keys(before[0] ?? {})).not.toContain('highlight');

      await migrateDatabase(url);
      expect(await rows(url, 'select * from event order by public_id')).toEqual(
        before.map((row) => ({
          ...{ ...row, theme_variant: 1, highlight: null },
          ...{ allow_maybe: true, rsvp_date: null, responses_closed_at: null, ...UNCHANGED }
        }))
      );
    });

    test('responses from before the questions keep everything, and count from their first day', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(url, 2);
      // As the app has written them until then.
      const newEvent = (id: string) =>
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, max_companions, delete_after) values ('${id}', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', 2, now() + interval '39 days')`;
      const newResponse = (hash: string, age: string) =>
        `insert into response (event_id, guest_name, status, edit_token_hash, created_at, updated_at) select id, 'Ada', 'maybe', '${hash}', now() - interval '${age}', now() from event where public_id = 'one'`;
      await postgres.run(url, newEvent('one'));
      await postgres.run(url, newResponse('a', '5 days'));
      await postgres.run(url, newResponse('b', '1 hour'));
      const read = () => rows(url, 'select * from response order by edit_token_hash');
      const before = await read();
      expect(before).toHaveLength(2);

      await migrateDatabase(url);
      expect(await read()).toEqual(
        before.map((row) => ({
          ...{ ...row, guest_status_at: row.created_at },
          ...{ added_by_host: false, changed_by_host_at: null, entry_key: null, ...CONFIRMED }
        }))
      );
      expect(
        await rows(url, 'select allow_maybe, rsvp_date, rsvp_deadline, silence_means from event')
      ).toEqual([
        { allow_maybe: true, rsvp_date: null, rsvp_deadline: null, silence_means: 'open' }
      ]);

      // Another container may still run the version before, which knows nothing of all this.
      await postgres.run(url, newEvent('two'));
      await postgres.run(url, newResponse('c', '0 days'));
      await postgres.run(url, "update response set status = 'no' where edit_token_hash = 'a'");
      const [late] = await rows(
        url,
        "select guest_status_at = created_at as same from response where edit_token_hash = 'c'"
      );
      expect(late).toEqual({ same: true });
      await postgres.run(url, 'delete from event');
      expect(await read()).toEqual([]);
    });

    test('events from before the pictures keep everything, and the version before still works', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(
        url,
        MIGRATIONS.findIndex((name) => name.endsWith('_pictures'))
      );
      const newEvent = (id: string) =>
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ('${id}', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '39 days')`;
      await postgres.run(url, newEvent('one'));
      await postgres.run(
        url,
        "insert into response (event_id, guest_name, status, edit_token_hash) select id, 'Ada', 'yes', 'a' from event"
      );
      await postgres.run(
        url,
        "insert into response (event_id, guest_name, status, added_by_host, entry_key) select id, 'Rosa', 'no', true, gen_random_uuid() from event"
      );
      await postgres.run(
        url,
        "insert into companion (response_id, name, is_child) select id, 'Max', true from response where guest_name = 'Ada'"
      );
      const read = async () => ({
        events: await rows(url, 'select * from event order by created_at'),
        responses: await rows(url, 'select * from response order by guest_name'),
        companions: await rows(url, 'select * from companion')
      });
      const before = await read();
      expect(Object.values(before).map((list) => list.length)).toEqual([1, 2, 1]);

      await migrateDatabase(url);
      expect(await read()).toEqual({
        ...before,
        events: before.events.map((row) => ({ ...row, ...UNCHANGED })),
        responses: before.responses.map((row) => ({ ...row, ...CONFIRMED })),
        companions: before.companions.map((row) => ({ ...row, invitee_id: null }))
      });
      const empty = await postgres.createDatabase();
      await migrateDatabase(empty);
      expect(await schema(url)).toEqual(await schema(empty));
      expect(await rows(url, 'select * from asset')).toEqual([]);
      expect(await rows(url, 'select * from file_deletion')).toEqual([]);

      // Another container may still run the version before. It deletes an event with a picture of
      // which it knows nothing, and the files are on the list all the same.
      await postgres.run(url, newEvent('two'));
      const key = 'a'.repeat(32);
      await postgres.run(
        url,
        `insert into asset (event_id, kind, storage_key) select id, 'picture', '${key}' from event where public_id = 'two'`
      );
      await postgres.run(url, 'delete from event');
      expect(await rows(url, 'select * from asset')).toEqual([]);
      expect(
        await rows(
          url,
          'select file_name, not_before <= now() as is_due from file_deletion order by 1'
        )
      ).toEqual([
        { file_name: `${key}-1600.webp`, is_due: true },
        { file_name: `${key}-800.webp`, is_due: true }
      ]);
    });

    test('responses from before the guest list keep everything, next to those without a link', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(
        url,
        MIGRATIONS.findIndex((name) => name.endsWith('_guest_overview'))
      );
      await postgres.run(
        url,
        "insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ('one', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '39 days')"
      );
      // As the version before writes and reads them. It may still run in another container.
      const newResponse = (hash: string) =>
        `insert into response (event_id, guest_name, status, edit_token_hash) select id, 'Ada', 'yes', '${hash}' from event`;
      const find = (hash: string) =>
        rows(url, `select guest_name from response where edit_token_hash = '${hash}'`);
      await postgres.run(url, newResponse('a'));
      const read = () => rows(url, 'select * from response order by edit_token_hash');
      const before = await read();

      await migrateDatabase(url);
      expect(await read()).toEqual(
        before.map((row) => ({
          ...{ ...row, added_by_host: false, changed_by_host_at: null, entry_key: null },
          ...CONFIRMED
        }))
      );
      await postgres.run(
        url,
        "insert into response (event_id, guest_name, status, added_by_host, entry_key) select id, 'Rosa', 'yes', true, gen_random_uuid() from event"
      );
      await postgres.run(url, newResponse('b'));
      await postgres.run(url, "update response set status = 'no' where edit_token_hash = 'a'");
      expect(await find('a')).toEqual([{ guest_name: 'Ada' }]);
      expect(await find('')).toEqual([]);
      expect((await read()).map((row) => row.status)).toEqual(['no', 'yes', 'yes']);
      await postgres.run(url, 'delete from event');
      expect(await read()).toEqual([]);
    });

    test('the version from before the confirmations still works next to this one', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(
        url,
        MIGRATIONS.findIndex((name) => name.endsWith('_confirmation'))
      );
      const newEvent = (id: string) =>
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ('${id}', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '39 days')`;
      const newResponse = (hash: string) =>
        `insert into response (event_id, guest_name, status, edit_token_hash) select id, 'Ada', 'yes', '${hash}' from event where public_id = 'one'`;
      await postgres.run(url, newEvent('one'));
      await postgres.run(url, newResponse('a'));
      await migrateDatabase(url);
      const unconfirmed = () =>
        rows(
          url,
          `select edit_token_hash as hash from response join event on event.id = event_id
           where confirmed_at <= greatest(rescheduled_at, reinstated_at) order by 1`
        );
      // Responses from before the update count, and so do those that the older version stores.
      expect(await unconfirmed()).toEqual([]);
      await postgres.run(url, 'update event set rescheduled_at = clock_timestamp()');
      expect(await unconfirmed()).toEqual([{ hash: 'a' }]);
      await postgres.run(url, newResponse('b'));
      await postgres.run(url, newEvent('two'));
      expect(await unconfirmed()).toEqual([{ hash: 'a' }]);
      // It knows no confirmation. So what it changes stays open until the guest is asked.
      await postgres.run(url, "update response set note = 'Cake' where edit_token_hash = 'a'");
      expect(await unconfirmed()).toEqual([{ hash: 'a' }]);
      await postgres.run(url, 'delete from event');
      expect(await rows(url, 'select * from response')).toEqual([]);
    });

    test('the version from before the calendar still works next to this one', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(
        url,
        MIGRATIONS.findIndex((name) => name.endsWith('_calendar'))
      );
      // As the version before writes, which does not know the new column.
      const newEvent = (id: string) =>
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ('${id}', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '39 days')`;
      await postgres.run(url, newEvent('one'));
      const [before] = await rows(url, 'select * from event');
      await migrateDatabase(url);
      expect(await rows(url, 'select * from event')).toEqual([
        { ...before, calendar_sequence: 0, open_replies: true }
      ]);
      await postgres.run(url, newEvent('two'));
      await postgres.run(url, "update event set status = 'cancelled', cancel_message = 'Sorry'");
      expect(await rows(url, 'select calendar_sequence from event')).toEqual([
        ...[{ calendar_sequence: 0 }, { calendar_sequence: 0 }]
      ]);
    });

    test('the version from before the personal links still works next to this one', async () => {
      const url = await postgres.createDatabase();
      await migrateFirst(
        url,
        MIGRATIONS.findIndex((name) => name.endsWith('_personal_links'))
      );
      const newEvent = (id: string) =>
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, status, delete_after) values ('${id}', 'Party', 'plakat', 'de', now() + interval '9 days', 'Europe/Zurich', 'Kim', 'published', now() + interval '39 days')`;
      const newResponse = (hash: string) =>
        `insert into response (event_id, guest_name, status, edit_token_hash, household_id) select event.id, 'Ada', 'yes', '${hash}', household.id from event join household on event_id = event.id`;
      await postgres.run(url, newEvent('one'));
      await postgres.run(url, 'insert into household (event_id, position) select id, 1 from event');
      await postgres.run(url, newResponse('a'));
      await migrateDatabase(url);
      // What the host has assigned did not come over a personal link, before and after the update.
      await postgres.run(url, newResponse('b'));
      expect(
        await rows(url, 'select via_household_id, household_id is null as loose from response')
      ).toEqual([
        { via_household_id: null, loose: false },
        { via_household_id: null, loose: false }
      ]);
      await postgres.run(url, 'delete from household');
      expect(await rows(url, 'select household_id from response')).toEqual([
        ...[{ household_id: null }, { household_id: null }]
      ]);
      expect(await rows(url, 'select open_replies from event')).toEqual([{ open_replies: true }]);
      await postgres.run(url, 'delete from event');
      expect(await rows(url, 'select * from response')).toEqual([]);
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
