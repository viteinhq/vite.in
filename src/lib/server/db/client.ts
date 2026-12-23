import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type QueryConfig } from 'pg';
import { describeDatabaseError } from './migrate.ts';

const TIMEOUT = 3_000;

let pool: Pool | undefined;

/** Opens the connections that all requests share. They are closed after the last request. */
export function openDatabase(databaseUrl: string): void {
  const opened = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: TIMEOUT
  });
  // Without this listener, a restart of Postgres would end the app. The pool reconnects by itself.
  opened.on('error', (error) => {
    console.error(`A database connection was lost (${describeDatabaseError(error)})`);
  });
  // The Node adapter sends this after SIGTERM, once every running request is answered.
  process.once('sveltekit:shutdown', () => void opened.end());
  pool = opened;
}

export function getDatabase(): NodePgDatabase {
  if (!pool) throw new Error('The database is not open');
  return drizzle({ client: pool });
}

// The time limit covers a Postgres that accepts connections but no longer answers.
// The types of pg do not know the option for a single query yet.
const HEALTH_QUERY: QueryConfig & { query_timeout: number } = {
  text: 'select 1',
  query_timeout: TIMEOUT
};

export async function isDatabaseReachable(): Promise<boolean> {
  if (!pool) return false;
  try {
    await pool.query(HEALTH_QUERY);
    return true;
  } catch {
    return false;
  }
}
