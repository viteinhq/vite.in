import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** Everything that is read inside shows the same moment, so that numbers and lists agree. */
export const atOneMoment = <Result>(
  db: NodePgDatabase,
  read: (tx: NodePgDatabase) => Promise<Result>
): Promise<Result> =>
  db.transaction(read, { isolationLevel: 'repeatable read', accessMode: 'read only' });
