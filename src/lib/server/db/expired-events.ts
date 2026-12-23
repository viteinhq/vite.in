import { and, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { event } from './schema.ts';
import { describeDatabaseError } from './migrate.ts';

/** The most events that one statement deletes. */
const PACKAGE = 500;

/** Beyond this difference in milliseconds, one of the two clocks is wrong. */
const MAX_CLOCK_DIFFERENCE = 5 * 60 * 1000;

/** The clock of Postgres decides, as everywhere else. */
const isDue = lte(event.deleteAfter, sql`now()`);

/** How far the clocks of the app and of Postgres are apart at least, in milliseconds. */
async function clockDifference(db: NodePgDatabase): Promise<number> {
  const before = Date.now();
  const { rows } = await db.execute<{ now: number }>(
    sql`select (extract(epoch from now()) * 1000)::float8 as now`
  );
  const now = rows[0]?.now ?? NaN;
  // Postgres has read its clock at some moment between the two.
  return Math.max(before - now, now - Date.now(), 0);
}

/**
 * Deletes one package. The condition is part of the statement: it waits for a host who moves an
 * event at the same moment, and then looks at the new date. Several apps lock the events in the
 * same order, so that none blocks another.
 */
async function deletePackage(db: NodePgDatabase, ids: string[]): Promise<number> {
  const due = db
    .select({ id: event.id })
    .from(event)
    .where(and(inArray(event.id, ids), isDue))
    .orderBy(event.id)
    .for('update');
  const { rowCount } = await db.delete(event).where(and(inArray(event.id, due), isDue));
  return rowCount ?? 0;
}

/**
 * Deletes all events whose time is over, with everything that belongs to them. Never throws. The
 * log only learns how many there were. Stops between two packages when the signal says so.
 */
export async function deleteExpiredEvents(db: NodePgDatabase, signal?: AbortSignal): Promise<void> {
  let deleted = 0;
  const report = (problem: string, error: unknown) => {
    // The app closes its connections when it stops. The next start continues.
    if (!signal?.aborted) console.error(`${problem} (${describeDatabaseError(error)})`);
  };
  try {
    const difference = await clockDifference(db);
    if (!(difference <= MAX_CLOCK_DIFFERENCE)) {
      console.error(
        'No expired events were deleted: the clocks of the app and of Postgres differ by more than five minutes'
      );
      return;
    }
    // Read once, so that an event that cannot be deleted never leads to another round.
    const due = await db.select({ id: event.id }).from(event).where(isDue).orderBy(event.id);
    for (let start = 0; start < due.length && !signal?.aborted; start += PACKAGE) {
      const ids = due.slice(start, start + PACKAGE).map(({ id }) => id);
      try {
        deleted += await deletePackage(db, ids);
      } catch (error) {
        report('Some expired events could not be deleted', error);
      }
    }
  } catch (error) {
    report('The expired events could not be read', error);
    return;
  }
  console.log(`Expired events deleted: ${deleted}`);
}
