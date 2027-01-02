import { randomUUID } from 'node:crypto';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { updateEvent, type NewEvent } from '#lib/server/db/events.ts';
import { deleteExpiredEvents } from '#lib/server/db/expired-events.ts';
import { createEventWithHostLink } from '#lib/server/db/host-links.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { event, guestLink, household, invitee, question, response } from '#lib/server/db/schema.ts';
import { newToken } from '#lib/server/token.ts';
import { freePort, startApp } from '../app.ts';
import { request } from '../http.ts';
import { newResponseInput, respondTo, changeAsHost } from '../response.ts';
import { DUMP, POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

const DAY = 24 * 60 * 60 * 1000;
const SECRET = /Secret (title|host|guest|note|companion|question|option|answer|invitee|link)/;

/**
 * Creates an event with a question, a guest, companions, an answer and somebody who is expected, to
 * whose household the response belongs. `due` events should already be deleted.
 */
async function newEvent(db: NodePgDatabase, due: boolean, values: Partial<NewEvent> = {}) {
  const created = await createEventWithHostLink(
    db,
    {
      title: 'Secret title',
      theme: 'plain',
      locale: 'de',
      startsAt: new Date(Date.now() + 7 * DAY),
      timezone: 'Europe/Zurich',
      hostName: 'Secret host',
      status: 'published',
      maxCompanions: 3,
      ...values
    },
    newToken(),
    30
  );
  if (!created) throw new Error('The event was not created');
  const [asked] = await db
    .insert(question)
    .values({
      ...{ eventId: created.id, label: 'Secret question', type: 'choice', position: 1 },
      options: ['Secret answer', 'Secret option']
    })
    .returning();
  const input = newResponseInput({
    guestName: 'Secret guest',
    note: 'Secret note',
    companionAdults: 1,
    companionChildren: 2,
    adultNames: ['Secret companion'],
    answers: { [asked?.id ?? '']: 'Secret answer' }
  });
  const stored = await respondTo(db, created.publicId, newToken(), input);
  if (typeof stored !== 'object') throw new Error('The response was not created');
  const [expected] = await db
    .insert(household)
    .values({ eventId: created.id, position: 1, remindedAt: new Date() })
    .returning();
  await db
    .insert(invitee)
    .values({ householdId: expected?.id ?? '', name: 'Secret invitee', position: 1 });
  await db.insert(guestLink).values([
    { eventId: created.id, householdId: expected?.id, tokenHash: `Secret link ${randomUUID()}` },
    { eventId: created.id, responseId: stored.id, tokenHash: `Secret link ${randomUUID()}` }
  ]);
  await db
    .update(response)
    .set({ householdId: expected?.id, viaHouseholdId: expected?.id })
    .where(eq(response.id, stored.id));
  if (due) {
    await db
      .update(event)
      .set({ deleteAfter: sql`now() - interval '1 second'` })
      .where(eq(event.id, created.id));
  }
  return created.id;
}

describe.each(POSTGRES_VERSIONS)('deleting expired events on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let url: string;
  let pool: Pool;
  let db: NodePgDatabase;

  beforeEach(async () => {
    url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });

  afterEach(() => pool.end());

  const idsOf = async () => (await db.select({ id: event.id }).from(event)).map(({ id }) => id);
  const dump = async () => {
    const { rows } = await pool.query<{ name: string; content: string }>(DUMP);
    return rows;
  };
  const waiting = async () => {
    const { rows } = await pool.query<{ count: number }>(
      `select count(*)::int as count from pg_stat_activity
       where wait_event_type = 'Lock' and datname = current_database()`
    );
    return rows[0]?.count;
  };

  describe('one run', () => {
    let log: string[];

    beforeEach(() => {
      log = [];
      for (const method of ['log', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((text: string) => void log.push(text));
      }
    });
    afterEach(() => void vi.restoreAllMocks());

    test('deletes what is due with everything that belongs to it, and nothing else', async () => {
      await newEvent(db, true);
      await newEvent(db, true, { title: 'Secret title 2' });
      const kept = await newEvent(db, false, { title: 'Kept', hostName: 'Kept' });
      const before = await dump();
      expect(before.map(({ content }) => content).join()).toMatch(/Secret title 2/);
      await deleteExpiredEvents(db);
      expect(await idsOf()).toEqual([kept]);
      for (const [table, count] of [
        ['host_link', 1],
        ['response', 1],
        ['companion', 3],
        ['question', 1],
        ['answer', 1],
        ['household', 1],
        ['invitee', 1]
      ] as const) {
        const { rowCount } = await pool.query(`select 1 from ${table}`);
        expect(rowCount, table).toBe(count);
      }
      expect(log).toEqual(['Expired events deleted: 2']);
    });

    test('deletes a draft that nobody has changed for 14 days, but not one changed yesterday', async () => {
      const draft = async () => {
        const token = newToken();
        const input = {
          ...{ title: 'Secret title', hostName: 'Secret host', description: null, locale: 'de' },
          ...{ startsAt: new Date(Date.now() + 90 * DAY), endsAt: null, timezone: 'Europe/Zurich' },
          ...{ locationName: null, address: null, maxCompanions: 0 }
        };
        const values = { ...input, theme: 'plakat', status: 'draft' as const };
        const created = await createEventWithHostLink(db, values, token, 30);
        if (!created) throw new Error('The draft was not created');
        return { ...created, token, input };
      };
      const letPass = (days: number) =>
        pool.query('update event set delete_after = delete_after - make_interval(days => $1)', [
          days
        ]);
      const [unchanged, edited, sentAgain] = [await draft(), await draft(), await draft()];
      await letPass(13);
      const { publicId, token, input } = edited;
      await changeAsHost(db, publicId, token, input, 'draft', 30);
      await createEventWithHostLink(
        ...([db, { ...sentAgain.input, theme: 'plakat', status: 'draft' }] as const),
        ...([sentAgain.token, 30] as const)
      );
      await deleteExpiredEvents(db);
      expect(await idsOf()).toHaveLength(3);
      await letPass(1);
      await deleteExpiredEvents(db);
      expect((await idsOf()).sort()).toEqual([edited.id, sentAgain.id].sort());
      expect(await idsOf()).not.toContain(unchanged.id);
      await letPass(13);
      await deleteExpiredEvents(db);
      expect(await idsOf()).toEqual([]);
    });

    test('keeps an event that its host moves at the same moment', async () => {
      const moved = await newEvent(db, true);
      const renamed = await newEvent(db, true);
      let run: Promise<void> | undefined;
      await db.transaction(async (tx) => {
        const startsAt = new Date(Date.now() + 100 * DAY);
        await updateEvent(tx, moved, { startsAt }, 30);
        await tx.update(event).set({ title: 'Other' }).where(eq(event.id, renamed));
        run = deleteExpiredEvents(db);
        // The run has already found the event and now waits for the host.
        await expect.poll(waiting).toBe(1);
      });
      await run;
      expect(await idsOf()).toEqual([moved]);
      expect(log).toEqual(['Expired events deleted: 1']);
    });

    test('deletes an event whose host gives up moving it', async () => {
      const id = await newEvent(db, true);
      let run: Promise<void> | undefined;
      const moving = db.transaction(async (tx) => {
        await updateEvent(tx, id, { startsAt: new Date(Date.now() + 100 * DAY) }, 30);
        run = deleteExpiredEvents(db);
        await expect.poll(waiting).toBe(1);
        tx.rollback();
      });
      await expect(moving).rejects.toThrow('Rollback');
      await run;
      expect(await idsOf()).toEqual([]);
    });

    test.each([
      ['more than five minutes ahead', 5 * 60 + 5, false],
      ['more than five minutes behind', -5 * 60 - 5, false],
      ['a year ahead', 365 * 24 * 60 * 60, false],
      ['a little ahead', 5 * 60 - 5, true],
      ['a little behind', -5 * 60 + 5, true]
    ])('with a clock that is %s', async (_, seconds, deletes) => {
      const id = await newEvent(db, true);
      const now = Date.now.bind(Date);
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + seconds * 1000);
      await deleteExpiredEvents(db);
      clock.mockRestore();
      expect(await idsOf()).toEqual(deletes ? [] : [id]);
      expect(log).toEqual([
        deletes ? 'Expired events deleted: 1' : expect.stringContaining('more than five minutes')
      ]);
    });

    test('without a readable clock deletes nothing', async () => {
      const id = await newEvent(db, true);
      const clock = vi.spyOn(Date, 'now').mockReturnValue(NaN);
      await deleteExpiredEvents(db);
      clock.mockRestore();
      expect(await idsOf()).toEqual([id]);
      expect(log).toEqual([expect.stringContaining('No expired events were deleted')]);
    });

    /** Adds expired events and makes some of them impossible to delete. */
    const refuse = async (count: number, places: number[], code = 'P0001') => {
      await pool.query(
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, delete_after)
         select 'id-' || n, 'Secret title', 'plain', 'de', now(), 'Europe/Zurich', 'Secret host', now()
         from generate_series(1, $1::int) n`,
        [count]
      );
      await pool.query(`
        create table refused (id uuid);
        create function refuse() returns trigger language plpgsql as $$ begin
          if exists (select from refused where id = old.id) then
            raise exception 'Secret title' using errcode = '${code}';
          end if;
          return old;
        end $$;
        create trigger refuse before delete on event for each row execute function refuse()`);
      const { rows } = await pool.query<{ id: string }>(
        `insert into refused
         select id from (select id, row_number() over (order by id) as place from event) as all_events
         where place = any($1) returning id`,
        [places]
      );
      return rows.map(({ id }) => id).sort();
    };

    test('leaves only the events that cannot be deleted, and then ends', async () => {
      const refused = await refuse(1200, [1, 700, 701, 1200]);
      expect(refused).toHaveLength(4);
      await deleteExpiredEvents(db);
      expect((await idsOf()).sort()).toEqual(refused);
      expect(log).toEqual([
        'Expired events that could not be deleted: 4 (code P0001)',
        'Expired events deleted: 1196'
      ]);

      await pool.query('drop trigger refuse on event');
      await deleteExpiredEvents(db);
      expect(await idsOf()).toEqual([]);
    });

    test('ends when no event at all can be deleted', async () => {
      const all = Array.from({ length: 100 }, (_, index) => index + 1);
      await refuse(100, all);
      const query = vi.spyOn(Pool.prototype, 'query');
      await deleteExpiredEvents(db);
      expect(await idsOf()).toHaveLength(100);
      expect(log).toEqual([
        'Expired events that could not be deleted: 100 (code P0001)',
        'Expired events deleted: 0'
      ]);
      // Twice as many statements as events at most, however they fail.
      expect(query.mock.calls.length).toBeGreaterThan(100);
      expect(query.mock.calls.length).toBeLessThan(210);
    });

    test('divides a package that takes too long, too', async () => {
      // The code of a statement that Postgres ends after its time.
      const refused = await refuse(600, [300], '57014');
      await deleteExpiredEvents(db);
      expect(await idsOf()).toEqual(refused);
      expect(log[0]).toBe('Expired events that could not be deleted: 1 (code 57014)');
    });

    test('stops to divide after five minutes, but still tries every package', async () => {
      const all = Array.from({ length: 1200 }, (_, index) => index + 1);
      await refuse(1200, all);
      const query = vi.spyOn(Pool.prototype, 'query');
      const now = performance.now.bind(performance);
      // The time is over after the clock, the list and the first two packages.
      vi.spyOn(performance, 'now').mockImplementation(
        () => now() + (query.mock.calls.length > 3 ? 5 * 60 * 1000 : 0)
      );
      await deleteExpiredEvents(db);
      // The first package was divided into two. After the time, nothing is divided any more.
      expect(query).toHaveBeenCalledTimes(7);
      expect(log).toEqual([
        'Expired events that could not be deleted: 1200 (code P0001)',
        'Expired events deleted: 0'
      ]);
    });

    test.each([
      ['a database that only allows to read', '25006'],
      ['a missing right', '42501'],
      ['a missing table', '42P01'],
      ['a failed connection', '08006'],
      ['too many connections', '53300']
    ])('does not repeat packages because of %s', async (_, code) => {
      await refuse(
        1200,
        Array.from({ length: 1200 }, (_, index) => index + 1),
        code
      );
      const query = vi.spyOn(Pool.prototype, 'query');
      await deleteExpiredEvents(db);
      expect(query).toHaveBeenCalledTimes(5);
      expect(log[0]).toBe(`Expired events that could not be deleted: 1200 (code ${code})`);
    });

    test('does not repeat packages when the connection is lost', async () => {
      await refuse(1200, []);
      await pool.query(`
        create or replace function refuse() returns trigger language plpgsql as
          $$ begin perform pg_terminate_backend(pg_backend_pid()); return old; end $$`);
      pool.on('error', () => {});
      const query = vi.spyOn(Pool.prototype, 'query');
      await deleteExpiredEvents(db);
      // The clock, the list and one attempt for each of the three packages.
      expect(query).toHaveBeenCalledTimes(5);
      expect(log[0]).toMatch(/^Expired events that could not be deleted: 1200 \(/);
      expect(log).toHaveLength(2);
    });

    test('does not repeat packages because of an error that is not from Postgres', async () => {
      await refuse(1200, []);
      const send = pool.query.bind(pool) as (...values: unknown[]) => unknown;
      const query = vi.spyOn(pool, 'query');
      const answer = (...values: unknown[]) =>
        JSON.stringify(values[0]).includes('delete from')
          ? Promise.reject(new Error('Query read timeout'))
          : send(...values);
      query.mockImplementation(answer);
      await deleteExpiredEvents(db);
      expect(query).toHaveBeenCalledTimes(5);
      expect(log[0]).toMatch(/^Expired events that could not be deleted: 1200 \(/);
      expect(await idsOf()).toHaveLength(1200);
    });

    test('several at once delete everything without an error', async () => {
      await pool.query(
        `insert into event (public_id, title, theme, locale, starts_at, timezone, host_name, delete_after)
         select 'id-' || n, 'Party', 'plain', 'de', now(), 'Europe/Zurich', 'Kim', now()
         from generate_series(1, 1700) n`
      );
      await Promise.all(Array.from({ length: 4 }, () => deleteExpiredEvents(db)));
      expect(await idsOf()).toEqual([]);
      const counts = log.map((line) => Number(/^Expired events deleted: (\d+)$/.exec(line)?.[1]));
      expect(counts).toHaveLength(4);
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(1700);
    });

    test('never fails when the database is away', async () => {
      const away = new Pool({ connectionString: `postgres://x@127.0.0.1:${await freePort()}/x` });
      await deleteExpiredEvents(drizzle({ client: away }));
      expect(log).toEqual(['The expired events could not be read (code ECONNREFUSED)']);
      await away.end();
    });

    test('stops when the app ends', async () => {
      const id = await newEvent(db, true);
      await deleteExpiredEvents(db, AbortSignal.abort());
      expect(await idsOf()).toEqual([id]);
    });
  });

  describe('the app', { timeout: 180_000 }, () => {
    const apps: ReturnType<typeof startApp>[] = [];
    afterEach(async () => {
      await Promise.all(apps.splice(0).map((app) => app.stop()));
    });
    const start = async (probe?: URL) => {
      const port = await freePort();
      const app = startApp(
        { ORIGIN: `http://localhost:${port}`, PORT: String(port), DATABASE_URL: url },
        probe
      );
      apps.push(app);
      await app.listening;
      return { ...app, health: () => request(port, { path: '/healthz' }) };
    };
    const jobs = async () => {
      const { rows } = await pool.query<{ state: string; data: unknown; output: unknown }>(
        "select state, data, output from pgboss.job where name = 'delete-expired-events'"
      );
      return rows;
    };
    const isPlanned = async () => {
      const { rows } = await pool
        .query<{ cron: string; missed: string }>(
          `select cron, options ->> 'missed' as missed from pgboss.schedule
           where name = 'delete-expired-events'`
        )
        .catch(() => ({ rows: [] }));
      return rows;
    };
    const PLANNED = [{ cron: '17 3 * * *', missed: 'once' }];

    test('deletes at its start what became due while it was off', async () => {
      const first = await start();
      await expect.poll(isPlanned, { timeout: 30_000 }).toEqual(PLANNED);
      await first.stop();
      const kept = await newEvent(db, false, { title: 'Kept', hostName: 'Kept' });
      await newEvent(db, true);

      const second = await start();
      await expect.poll(idsOf, { timeout: 30_000 }).toEqual([kept]);
      expect(second.output()).not.toMatch(SECRET);
    });

    test('catches up once on the daily run that it missed, and no table keeps a trace', async () => {
      const first = await start();
      await expect.poll(isPlanned, { timeout: 30_000 }).toEqual(PLANNED);
      await first.stop();
      expect(await jobs()).toEqual([]);
      // As if the app had been off for three days.
      await pool.query("update pgboss.version set cron_on = now() - interval '3 days'");
      await pool.query(`update pgboss.schedule
         set created_on = now() - interval '9 days', sent_on = now() - interval '3 days'`);

      const both = await Promise.all([start(), start()]);
      await expect
        .poll(jobs, { timeout: 60_000, interval: 500 })
        .toEqual([{ state: 'completed', data: null, output: null }]);
      // Becomes due while the app is running. The next daily run finds it.
      await newEvent(db, true);
      const [job] = (
        await pool.query<{ id: string }>(
          `insert into pgboss.job (name) values ('delete-expired-events') returning id`
        )
      ).rows;
      await expect
        .poll(async () => (await jobs()).length, { timeout: 60_000, interval: 500 })
        .toBe(2);
      expect(job).toBeDefined();
      await expect.poll(idsOf, { timeout: 60_000, interval: 500 }).toEqual([]);

      const tables = await dump();
      const names = tables.map(({ name }) => name);
      expect(names).toEqual(expect.arrayContaining(['public.event', 'pgboss.job_common']));
      expect(names.filter((name) => name.startsWith('pgboss.')).length).toBeGreaterThan(5);
      expect(tables.filter(({ content }) => SECRET.test(content))).toEqual([]);
      expect(both.map((app) => app.output()).join('\n')).not.toMatch(SECRET);
    });

    test('deletes nothing when its clock is wrong, and reports it', async () => {
      const id = await newEvent(db, true);
      const probe = new URL('clock-probe.ts', import.meta.url);
      probe.searchParams.set('seconds', '600');
      const app = await start(probe);
      await expect.poll(app.output, { timeout: 30_000 }).toContain('more than five minutes');
      expect(app.output()).not.toContain('Expired events deleted');
      expect(await idsOf()).toEqual([id]);
    });

    test('answers while the first run waits, and ends in time', async () => {
      const id = await newEvent(db, true);
      const blocker = await pool.connect();
      try {
        await blocker.query('begin');
        await blocker.query('select 1 from event where id = $1 for update', [id]);
        const app = await start();
        expect((await app.health()).status).toBe(200);
        await expect.poll(waiting, { timeout: 5_000 }).toBe(1);
        const begin = performance.now();
        app.signal('SIGTERM');
        expect(await app.ended()).toBe(0);
        // Docker waits 35 seconds, and running requests may already need 30 of them.
        expect(performance.now() - begin).toBeLessThan(5_000);
        expect(app.output()).not.toMatch(/failed|could not/);
      } finally {
        await blocker.query('rollback');
        blocker.release();
      }
    });

    test('needs no other rights than those in the guide', async () => {
      const own = await postgres.createDatabase();
      const { hostname, port, pathname } = new URL(own);
      const role = `app_${pathname.slice(1)}`;
      await pool.query(`create role "${role}" login password 'test'`);
      await pool.query(`grant create on database "${pathname.slice(1)}" to "${role}"`);
      const admin = new Pool({ connectionString: own });
      try {
        await admin.query(`grant create, usage on schema public to "${role}"`);
        url = `postgres://${role}:test@${hostname}:${port}${pathname}`;
        const app = await start();
        const planned = async () =>
          (await admin.query('select name from pgboss.schedule').catch(() => ({ rows: [] }))).rows;
        await expect
          .poll(planned, { timeout: 30_000 })
          .toEqual([{ name: 'delete-expired-events' }]);
        expect(app.output()).toContain('Expired events deleted: 0');
        expect(app.output()).not.toMatch(/failed|could not/);
      } finally {
        await admin.end();
      }
    });

    test('works without pg-boss and tries again until it is ready', async () => {
      // Something else is in the way of the tables that pg-boss needs.
      await pool.query('create schema pgboss; create table pgboss.version (other int)');
      await newEvent(db, true);
      const app = await start();
      expect((await app.health()).status).toBe(200);
      await expect.poll(idsOf, { timeout: 30_000 }).toEqual([]);
      await expect.poll(app.output, { timeout: 30_000 }).toMatch(/A background job failed \(code/);
      await pool.query('drop schema pgboss cascade');
      await expect.poll(isPlanned, { timeout: 60_000 }).toEqual(PLANNED);
      expect(app.output()).not.toMatch(SECRET);
    });
  });
});
