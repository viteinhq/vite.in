import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { isUnconfirmed } from '#lib/confirmation.ts';
import { PHASES, phasesFor } from '#lib/event-rules.ts';
import {
  createEvent,
  isEditable,
  isOpen,
  isUnconfirmed as isUnconfirmedInSql,
  phase,
  updateEvent,
  type NewEvent
} from '#lib/server/db/events.ts';
import { migrateDatabase } from '#lib/server/db/migrate.ts';
import { event, response } from '#lib/server/db/schema.ts';
import { dateState } from '#lib/server/event-state.ts';
import { newToken } from '#lib/server/token.ts';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

// What a change of an event leaves behind, and what follows from it.

const HOUR = 60 * 60 * 1000;
const RETENTION_DAYS = 30;
/** Dinner at 18:00 in Zurich. */
const at = (day: string, time = '18:00') => new Date(`2027-06-${day}T${time}:00+02:00`);
const party: NewEvent = {
  ...{ title: 'Party', theme: 'plakat', locale: 'de-CH', hostName: 'Kim', status: 'published' },
  ...{ startsAt: at('05'), timezone: 'Europe/Zurich' }
};

describe.each(POSTGRES_VERSIONS)('changes on Postgres %i', (version) => {
  const postgres = usePostgres(version);
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    const url = await postgres.createDatabase();
    await migrateDatabase(url);
    pool = new Pool({ connectionString: url });
    db = drizzle({ client: pool });
  });
  afterAll(async () => {
    await pool.end();
  });

  const create = (values: Partial<NewEvent> = {}) =>
    createEvent(db, { ...party, ...values }, RETENTION_DAYS);
  const update = async (id: string, values: Parameters<typeof updateEvent>[2]) => {
    const changed = await updateEvent(db, id, values, RETENTION_DAYS);
    if (!changed) throw new Error('The event is missing');
    return changed;
  };

  describe('an important change', () => {
    const NOTHING = {
      ...{ previousDetails: null, detailsChangedAt: null },
      ...{ rescheduledAt: null, reinstatedAt: null }
    };

    test('of the beginning keeps what was before, and when it has happened', async () => {
      const values = { endsAt: at('05', '23:00'), locationName: 'Garden', address: 'Lane 1' };
      const { id } = await create(values);
      const start = Date.now();
      const moved = await update(id, { startsAt: at('12'), endsAt: null, address: 'Lane 2' });
      expect(moved.previousDetails).toEqual({
        ...{ startsAt: at('05').toISOString(), endsAt: at('05', '23:00').toISOString() },
        ...{ timezone: 'Europe/Zurich', locationName: 'Garden', address: 'Lane 1' }
      });
      expect(moved.rescheduledAt).toEqual(moved.detailsChangedAt);
      expect(Math.abs((moved.rescheduledAt?.getTime() ?? 0) - start)).toBeLessThan(HOUR);
    });

    test.each([
      ['the end', { endsAt: at('05', '23:00') }],
      ['the place', { locationName: 'Beach' }],
      ['a place that is gone', { locationName: null }],
      ['the address', { address: 'Lane 2' }],
      ['another name for the same moment', { timezone: 'Europe/Berlin' }]
    ])('of %s does not move the beginning', async (_, values) => {
      const { id } = await create({ locationName: 'Garden' });
      const changed = await update(id, values);
      expect(changed.previousDetails).not.toBeNull();
      expect(changed.detailsChangedAt).not.toBeNull();
      expect(changed.rescheduledAt).toBeNull();
    });

    test('is no change of anything else', async () => {
      const { id } = await create();
      const values = {
        ...{ title: 'Summer', description: 'Cake', theme: 'briefkarte', themeVariant: 2 },
        ...{ highlight: '40', locale: 'en-GB', maxCompanions: 3, allowMaybe: false },
        ...{ hostName: 'Lena', rsvpDate: '2027-06-01', silenceMeans: 'no' as const },
        ...{ startsAt: at('05'), endsAt: null, timezone: 'Europe/Zurich', address: null }
      };
      expect(await update(id, values)).toMatchObject({ ...values, ...NOTHING });
      expect(await update(id, {})).toMatchObject(NOTHING);
    });

    test('is not one while the event is a draft, or when it is published', async () => {
      const { id } = await create({ status: 'draft' });
      expect(await update(id, { startsAt: at('12'), address: 'Lane 2' })).toMatchObject(NOTHING);
      expect(await update(id, { status: 'published' })).toMatchObject(NOTHING);
    });

    test('replaces the one before, also when everything is as it was at first', async () => {
      const { id } = await create();
      const first = await update(id, { startsAt: at('12') });
      const second = await update(id, { startsAt: at('19') });
      expect(second.previousDetails?.startsAt).toBe(at('12').toISOString());
      const back = await update(id, { startsAt: at('05') });
      expect(back.previousDetails?.startsAt).toBe(at('19').toISOString());
      const later = await update(id, { title: 'Summer' });
      const { previousDetails, detailsChangedAt, rescheduledAt } = back;
      expect(later).toMatchObject({ previousDetails, detailsChangedAt, rescheduledAt });
      const states = [first, second, back].map(dateState);
      expect(new Set(states).size).toBe(3);
      expect(dateState(later)).toBe(states[2]);
    });

    test('of the time zone moves the beginning when the clock shows the same', async () => {
      const { id } = await create();
      const startsAt = new Date('2027-06-05T18:00:00+01:00');
      const moved = await update(id, { startsAt, timezone: 'Europe/London' });
      expect(moved.previousDetails?.timezone).toBe('Europe/Zurich');
      expect(moved.rescheduledAt).not.toBeNull();
    });
  });

  describe('the version in calendars', () => {
    const sequence = async (id: string, values: Parameters<typeof updateEvent>[2]) =>
      (await update(id, values)).calendarSequence;

    test('rises by one with everything that changes the entry, and with nothing else', async () => {
      const created = await create({ locationName: 'Garden', address: 'Lane 1' });
      const { id } = created;
      expect(created.calendarSequence).toBe(0);
      const steps: [Parameters<typeof updateEvent>[2], number][] = [
        [{ startsAt: at('12') }, 1],
        [{ endsAt: at('12', '23:00') }, 2],
        [{ timezone: 'Europe/Berlin' }, 3],
        [{ locationName: 'Beach' }, 4],
        [{ address: null }, 5],
        // All at once are one change.
        [{ startsAt: at('13'), endsAt: null, locationName: null, address: 'Lane 2' }, 6],
        [{ startsAt: at('13'), address: 'Lane 2' }, 6],
        [{ title: 'Summer', hostName: 'Lena', description: 'Cake', locale: 'en-GB' }, 6],
        [{ theme: 'briefkarte', highlight: '40', maxCompanions: 3, rsvpDate: '2027-06-01' }, 6],
        [{}, 6],
        [{ status: 'cancelled', cancelMessage: 'Sorry' }, 7],
        [{ cancelMessage: 'So sorry' }, 7],
        [{ status: 'published', cancelMessage: null, reinstatedAt: new Date() }, 8],
        // There and back are two changes, because somebody may have loaded the one in between.
        [{ startsAt: at('12') }, 9],
        [{ startsAt: at('13') }, 10]
      ];
      for (const [values, expected] of steps) expect(await sequence(id, values)).toBe(expected);
    });

    test('stays 0 for a draft and when it is published', async () => {
      const { id } = await create({ status: 'draft' });
      expect(await sequence(id, { startsAt: at('12'), address: 'Lane 2' })).toBe(0);
      expect(await sequence(id, { status: 'published' })).toBe(0);
      expect(await sequence(id, { address: 'Lane 3' })).toBe(1);
    });

    test('counts each of many changes at the same moment', async () => {
      const { id } = await create();
      const all = await Promise.all(
        Array.from({ length: 8 }, (_, index) => sequence(id, { address: `Lane ${index}` }))
      );
      expect(all.sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    test('does not rise when the change is not stored', async () => {
      const { id } = await create();
      await expect(update(id, { address: 'x'.repeat(501) })).rejects.toThrow();
      expect(await sequence(id, {})).toBe(0);
    });
  });

  describe('a deadline', () => {
    const start = (startsAt: Date, timezone = 'Europe/Zurich') => ({ startsAt, timezone });

    test('on the day of the beginning ends with it, whenever that is', async () => {
      const { id } = await create({ rsvpDate: '2027-06-05' });
      for (const time of ['17:00', '20:00']) {
        const moved = await update(id, start(at('05', time)));
        expect(moved).toMatchObject({
          ...{ rsvpDate: '2027-06-05', rsvpDeadline: at('05', time) }
        });
      }
    });

    test('on the day of the beginning moves with it to another day', async () => {
      const { id } = await create({ rsvpDate: '2027-06-05' });
      for (const day of ['12', '03']) {
        expect(await update(id, start(at(day)))).toMatchObject({
          ...{ rsvpDate: `2027-06-${day}`, rsvpDeadline: at(day) }
        });
      }
    });

    test('that is earlier keeps its date', async () => {
      const { id } = await create({ rsvpDate: '2027-06-01' });
      const end = new Date('2027-06-01T22:00:00Z');
      expect(await update(id, start(at('12')))).toMatchObject({
        ...{ rsvpDate: '2027-06-01', rsvpDeadline: end }
      });
    });

    test('that the host has chosen anew does not follow', async () => {
      const { id } = await create({ rsvpDate: '2027-06-05' });
      const moved = await update(id, { ...start(at('12')), rsvpDate: '2027-06-08' });
      expect(moved.rsvpDate).toBe('2027-06-08');
      // Also the day that was stored before.
      const again = await update(id, { ...start(at('19')), rsvpDate: '2027-06-08' });
      expect(again.rsvpDate).toBe('2027-06-08');
      const other = await create({ rsvpDate: '2027-06-05' });
      const kept = await update(other.id, { ...start(at('12')), rsvpDate: '2027-06-05' });
      expect(kept.rsvpDate).toBe('2027-06-05');
    });

    test('follows the day at the place of the event', async () => {
      const { id } = await create({ rsvpDate: '2027-06-05' });
      // The same moment is already the next day in Auckland.
      const moved = await update(id, start(at('05'), 'Pacific/Auckland'));
      expect(moved).toMatchObject({ rsvpDate: '2027-06-06', rsvpDeadline: at('05') });
    });
  });

  test('queries and the code agree about who has not confirmed', async () => {
    const { id } = await create();
    const [early, middle, late] = [1, 2, 3].map((second) => new Date(1_800_000_000_000 + second));
    const moments = [null, early, middle, late] as (Date | null)[];
    let unconfirmed = 0;
    let compared = 0;
    for (const rescheduledAt of moments) {
      for (const reinstatedAt of moments) {
        await db.update(event).set({ rescheduledAt, reinstatedAt }).where(eq(event.id, id));
        await db.delete(response).where(eq(response.eventId, id));
        await db.insert(response).values(
          (['yes', 'maybe', 'no'] as const).flatMap((status) =>
            [early, middle, late].map((confirmedAt) => ({
              ...{ eventId: id, guestName: 'Ada', editTokenHash: newToken() },
              ...{ status, confirmedAt }
            }))
          )
        );
        const rows = await db
          .select({ response, event, inSql: isUnconfirmedInSql })
          .from(response)
          .innerJoin(event, eq(event.id, response.eventId));
        for (const { response: guest, event: changed, inSql } of rows) {
          expect(inSql).toBe(isUnconfirmed(guest, changed));
          compared += 1;
          if (inSql) unconfirmed += 1;
        }
      }
    }
    expect(compared).toBe(16 * 9);
    expect(unconfirmed).toBeGreaterThan(20);
    expect(unconfirmed).toBeLessThan(compared / 2);
  });

  test('the phase of an event follows from status, start and closed responses', async () => {
    const { id } = await create();
    const past = sql`now() - interval '1 hour'`;
    const later = sql`now() + interval '1 hour'`;
    for (const [status, startsAt, responsesClosedAt, expected] of [
      ['draft', past, null, 'draft'],
      ['published', later, null, 'open'],
      ['published', later, past, 'closed'],
      ['published', past, null, 'started'],
      ['published', past, past, 'started'],
      ['cancelled', later, past, 'cancelled'],
      ['cancelled', past, null, 'cancelled']
    ] as const) {
      await db.update(event).set({ status, startsAt, responsesClosedAt }).where(eq(event.id, id));
      const [found] = await db
        .select({ phase, open: isOpen, editable: isEditable })
        .from(event)
        .where(eq(event.id, id));
      expect(found).toEqual({
        ...{ phase: expected, open: phasesFor('change').includes(expected) },
        editable: phasesFor('edit').includes(expected)
      });
      expect(PHASES).toContain(expected);
    }
  });

  test('a confirmation that waits for nobody still counts for the date before', async () => {
    const { id } = await create();
    const guest = { eventId: id, guestName: 'Ada', status: 'yes' as const };
    await db.insert(response).values({ ...guest, editTokenHash: newToken() });
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select 1 from event where id = $1 for share', [id]);
      // The host begins first, has to wait, and is the last one to store something.
      const moving = update(id, { startsAt: at('12') });
      await expect
        .poll(async () => {
          const waiting = "select 1 from pg_stat_activity where wait_event_type = 'Lock'";
          return (await pool.query(waiting)).rows.length;
        })
        .toBeGreaterThan(0);
      await client.query(
        `update response set confirmed_at = clock_timestamp() where event_id = $1`,
        [id]
      );
      await client.query('commit');
      await moving;
    } finally {
      client.release();
    }
    const [found] = await db
      .select({ unconfirmed: isUnconfirmedInSql })
      .from(response)
      .innerJoin(event, eq(event.id, response.eventId))
      .where(eq(response.eventId, id));
    expect(found).toEqual({ unconfirmed: true });
  });
});
