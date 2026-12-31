import { Socket } from 'node:net';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type Client, type PoolClient, type PoolConfig, type QueryConfig } from 'pg';
import { describeDatabaseError } from './migrate.ts';
import { LOCK_TIMEOUT, patiently } from './retry.ts';

/** How long a request waits for a free connection or a new one. */
const TIMEOUT = 3_000;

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

/** How long running queries and the goodbye to Postgres may take when the app ends. */
const CLOSE_TIMEOUT = 2_000;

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

/** Opens connections. `close` ends in time, whatever the database does. */
function openPool(databaseUrl: string, limits: PoolConfig) {
  const sockets = new Set<Socket>();
  let closing = false;
  let timeIsOver = false;
  const opened = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: TIMEOUT,
    // The same socket that pg would open. Here, it can also be closed without an answer.
    stream: () => {
      const socket = new Socket();
      sockets.add(socket);
      // `pg` connects the socket first. Destroyed before that, it would open again.
      if (timeIsOver) process.nextTick(() => socket.destroy());
      return socket.once('close', () => sockets.delete(socket));
    },
    ...limits
  });
  opened.on('connect', closeWhenSilent);
  // Without this listener, a restart of Postgres would end the app. The pool reconnects by itself.
  opened.on('error', (error) => {
    if (!closing) console.error(`A database connection was lost (${describeDatabaseError(error)})`);
  });
  /** Says goodbye to Postgres after `before`. After the limit, no connection stays or opens. */
  const close = async (before?: () => Promise<void>) => {
    closing = true;
    // The pool does not wait for its connections, so this always stays. It keeps no app running.
    setTimeout(() => {
      timeIsOver = true;
      for (const socket of sockets) socket.destroy();
    }, CLOSE_TIMEOUT).unref();
    await before?.();
    await opened.end();
  };
  return { pool: opened, close };
}

/** Opens the connections that all requests share. They are closed after the last request. */
export function openDatabase(databaseUrl: string): void {
  const opened = openPool(databaseUrl, {
    lock_timeout: LOCK_TIMEOUT,
    statement_timeout: STATEMENT_TIMEOUT,
    query_timeout: QUERY_TIMEOUT
  });
  // The Node adapter sends this after SIGTERM, once every running request is answered.
  process.once('sveltekit:shutdown', () => void opened.close());
  pool = opened.pool;
}

/** Opens the connections for background work. Whoever opens them also closes them. */
export const openJobPool = (databaseUrl: string) =>
  openPool(databaseUrl, { ...JOBS, application_name: 'vitein-jobs' });

/**
 * The database for one request. Its transactions that write run again when they have waited too long for a
 * lock, so nothing in them may have an effect outside of the database.
 */
export function getDatabase(): NodePgDatabase {
  if (!pool) throw new Error('The database is not open');
  const db = drizzle({ client: pool });
  const transaction = db.transaction.bind(db);
  const patient = patiently();
  // Reading waits for no event, only while somebody changes a whole table.
  db.transaction = (action, config) =>
    config?.accessMode === 'read only'
      ? transaction(action, config)
      : patient(() => transaction(action, config));
  return db;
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
