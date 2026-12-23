import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type Client, type PoolClient, type PoolConfig, type QueryConfig } from 'pg';
import { describeDatabaseError } from './migrate.ts';

/** How long a request waits for a free connection or a new one. */
const TIMEOUT = 3_000;

/**
 * Two requests for the same event only wait for each other for some milliseconds. If a lock stays
 * longer, something else holds it. The request then fails and frees its connection for others.
 */
const LOCK_TIMEOUT = 500;

/** Shorter than `TIMEOUT`, so that a slow query ends before those who wait give up. */
const STATEMENT_TIMEOUT = 2_500;

/**
 * Postgres enforces the limits above. This one covers a Postgres or a network that is silent, so
 * it leaves Postgres enough time to answer first.
 */
const QUERY_TIMEOUT = 2_750;

/**
 * Background work has its own connections and more time, because one statement deletes many events.
 * It never takes a connection from a request.
 */
const JOBS = { max: 2, lock_timeout: 5_000, statement_timeout: 60_000, query_timeout: 65_000 };

let pool: Pool | undefined;

/**
 * Closes a connection as soon as it does not answer in time. The pool would do so for a single
 * query, but a transaction would first wait for its end, and could then use the connection again.
 */
function closeWhenSilent(client: PoolClient): void {
  const query = client.query.bind(client) as (...values: unknown[]) => unknown;
  const watched = (...values: unknown[]) => {
    const result = query(...values);
    if (result instanceof Promise) {
      result.catch((error: unknown) => {
        // The error of pg has no code.
        if (!(error instanceof Error) || error.message !== 'Query read timeout') return;
        // The types of the pool leave out this method. It does not wait for the running query.
        void (client as unknown as Client).end();
      });
    }
    return result;
  };
  client.query = watched as typeof client.query;
}

function openPool(databaseUrl: string, limits: PoolConfig): Pool {
  const opened = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: TIMEOUT,
    ...limits
  });
  opened.on('connect', closeWhenSilent);
  // Without this listener, a restart of Postgres would end the app. The pool reconnects by itself.
  opened.on('error', (error) => {
    console.error(`A database connection was lost (${describeDatabaseError(error)})`);
  });
  return opened;
}

/** Opens the connections that all requests share. They are closed after the last request. */
export function openDatabase(databaseUrl: string): void {
  const opened = openPool(databaseUrl, {
    lock_timeout: LOCK_TIMEOUT,
    statement_timeout: STATEMENT_TIMEOUT,
    query_timeout: QUERY_TIMEOUT
  });
  // The Node adapter sends this after SIGTERM, once every running request is answered.
  process.once('sveltekit:shutdown', () => void opened.end());
  pool = opened;
}

/** Opens the connections for background work. `closeNow` does not wait for running queries. */
export function openJobPool(databaseUrl: string) {
  const opened = openPool(databaseUrl, { ...JOBS, application_name: 'vitein-jobs' });
  const clients = new Set<PoolClient>();
  opened.on('connect', (client) => clients.add(client));
  opened.on('remove', (client) => clients.delete(client));
  const closeNow = () => {
    for (const client of clients) void (client as unknown as Client).end();
  };
  return { pool: opened, closeNow };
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
