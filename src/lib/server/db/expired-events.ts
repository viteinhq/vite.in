import { and, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DatabaseError } from 'pg';
import { readClock } from './clock.ts';
import { event } from './schema.ts';
import { describeDatabaseError } from './migrate.ts';

/** The most events that one statement deletes. */
const PACKAGE = 500;

/** How long one run divides packages that fail, in milliseconds. It then tries each of them once. */
const DIVIDING_TIME = 5 * 60 * 1000;

/** Beyond this difference in milliseconds, one of the two clocks is wrong. */
const MAX_CLOCK_DIFFERENCE = 5 * 60 * 1000;

/** The clock of Postgres decides, as everywhere else. */
const isDue = lte(event.deleteAfter, sql`now()`);

/** How far the clocks of the app and of Postgres are apart at least, in milliseconds. */
async function clockDifference(db: NodePgDatabase): Promise<number> {
  const before = Date.now();
  const now = (await readClock(db)).getTime();
  // Postgres has read its clock at some moment between the two.
  return Math.max(before - now, now - Date.now(), 0);
}

/**
 * True when Postgres rejects what a statement does. False when smaller packages would fail in the
 * same way: the connection is lost, Postgres takes no work at all or only allows to read (25006),
 * or a right or a table is missing (class 42).
 */
function isAboutEvents(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof DatabaseError) return !/^(08|25006|42|53|57P)/.test(cause.code ?? '08');
  }
  return false;
}

/**
 * Deletes one package. The condition is part of the statement: when a host moves an event at the
 * same moment, Postgres waits and then looks at the new date.
 */
async function deletePackage(db: NodePgDatabase, ids: string[]): Promise<number> {
  const { rowCount } = await db.delete(event).where(and(inArray(event.id, ids), isDue));
  return rowCount ?? 0;
}

/**
 * Deletes all events whose time is over, with everything that belongs to them. Never throws. The
 * log only learns how many there were. A package that fails is divided until only the events are
 * left that cannot be deleted. Stops between two packages when the signal says so.
 */
export async function deleteExpiredEvents(db: NodePgDatabase, signal?: AbortSignal): Promise<void> {
  try {
    const difference = await clockDifference(db);
    if (!(difference <= MAX_CLOCK_DIFFERENCE)) {
      console.error(
        'No expired events were deleted: the clocks of the app and of Postgres differ by more than five minutes'
      );
      return;
    }
    const due = await db.select({ id: event.id }).from(event).where(isDue);
    const ids = due.map(({ id }) => id);
    const packages: string[][] = [];
    for (let start = 0; start < ids.length; start += PACKAGE) {
      packages.push(ids.slice(start, start + PACKAGE));
    }

    const end = performance.now() + DIVIDING_TIME;
    let deleted = 0;
    let left = 0;
    let firstError: unknown;
    // Every round takes one package and adds none or two smaller ones, so this always ends.
    for (let next; !signal?.aborted && (next = packages.pop());) {
      try {
        deleted += await deletePackage(db, next);
      } catch (error) {
        firstError ??= error;
        if (next.length > 1 && isAboutEvents(error) && performance.now() < end) {
          const middle = Math.ceil(next.length / 2);
          packages.push(next.slice(0, middle), next.slice(middle));
        } else {
          left += next.length;
        }
      }
    }
    if (left > 0 && !signal?.aborted) {
      const reason = describeDatabaseError(firstError);
      console.error(`Expired events that could not be deleted: ${left} (${reason})`);
    }
    console.log(`Expired events deleted: ${deleted}`);
  } catch (error) {
    // The app closes its connections when it stops. The next start continues.
    if (signal?.aborted) return;
    console.error(`The expired events could not be read (${describeDatabaseError(error)})`);
  }
}
