import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** The clock of Postgres. It decides about dates, because all apps of an instance share it. */
export async function readClock(db: NodePgDatabase): Promise<Date> {
  const { rows } = await db.execute<{ now: number }>(
    sql`select (extract(epoch from now()) * 1000)::float8 as now`
  );
  if (!rows[0]) throw new Error('Postgres did not tell the time');
  return new Date(rows[0].now);
}

/**
 * What the clock shows right now, and not when the transaction began. Whoever holds the lock of an
 * event gets a later moment than everybody who has held it before. Rounded up like that, it is never
 * earlier than what Postgres itself has stored.
 */
export async function readMoment(tx: NodePgDatabase): Promise<Date> {
  const { rows } = await tx.execute<{ now: number }>(
    sql`select ceil(extract(epoch from clock_timestamp()) * 1000)::float8 as now`
  );
  if (!rows[0]) throw new Error('Postgres did not tell the time');
  return new Date(rows[0].now);
}
