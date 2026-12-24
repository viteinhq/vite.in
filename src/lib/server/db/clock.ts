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
