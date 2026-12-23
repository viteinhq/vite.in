import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { safeDetails } from '../log.ts';

/** Any fixed number works, as long as every version of the app uses the same one. */
export const MIGRATION_LOCK = 8_483_463;

/** Relative to the folder the app is started from. */
const MIGRATIONS_FOLDER = 'drizzle';

const UNKNOWN = 'unknown error';

/**
 * Describes a database error without its message, query, parameters or details.
 * Those can contain guest data. Codes and names of tables and constraints cannot. Never throws.
 */
export function describeDatabaseError(error: unknown): string {
  try {
    // Drizzle wraps the error of the driver.
    const source = error instanceof Error && error.cause ? error.cause : error;
    return safeDetails(source) || UNKNOWN;
  } catch {
    return UNKNOWN;
  }
}

/**
 * Applies all pending migrations in one transaction. Throws an error that is safe to log.
 * A second app that starts at the same time waits for the lock and then finds nothing to do.
 */
export async function migrateDatabase(databaseUrl: string): Promise<void> {
  let client: Client | undefined;
  let connecting = false;
  let connectionLost = false;
  try {
    client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
    // Comes in addition to the error of the running query. Without a listener it would end the app.
    client.on('error', () => (connectionLost = true));
    connecting = true;
    await client.connect();
    connecting = false;
    // Belongs to this connection. Postgres releases it when the connection ends, even after a crash.
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_FOLDER });
  } catch (error) {
    const details = describeDatabaseError(error);
    let reason = details;
    if (connecting && details === UNKNOWN) reason = 'no connection to the database';
    else if (connectionLost) {
      reason = `the connection was lost, ${details}`.replace(`, ${UNKNOWN}`, '');
    }
    // The original error is left out on purpose, see describeDatabaseError.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`The database could not be migrated (${reason})`);
  } finally {
    // An error here would replace the one above, which is safe to log.
    await client?.end().catch(() => {});
  }
}
