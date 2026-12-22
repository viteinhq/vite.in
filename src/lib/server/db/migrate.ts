import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

/** Any fixed number works, as long as every version of the app uses the same one. */
export const MIGRATION_LOCK = 8_483_463;

/** Relative to the folder the app is started from. */
const MIGRATIONS_FOLDER = 'drizzle';

/**
 * Describes a database error without its message, query, parameters or details.
 * Those can contain guest data. Codes and names of tables and constraints cannot.
 */
export function describeDatabaseError(error: unknown): string {
  // Drizzle wraps the error of the driver.
  const source = error instanceof Error && error.cause ? error.cause : error;
  const { code, table, constraint } = Object(source) as Record<string, unknown>;
  const known = Object.entries({ code, table, constraint }).filter(([, value]) => value);
  return known.map(([key, value]) => `${key} ${String(value)}`).join(', ') || 'unknown error';
}

/**
 * Applies all pending migrations in one transaction. Throws an error that is safe to log.
 * A second app that starts at the same time waits for the lock and then finds nothing to do.
 */
export async function migrateDatabase(databaseUrl: string): Promise<void> {
  let client: Client | undefined;
  try {
    client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
    await client.connect();
    // Belongs to this connection. Postgres releases it when the connection ends, even after a crash.
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_FOLDER });
  } catch (error) {
    // The original error is left out on purpose, see describeDatabaseError.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`The database could not be migrated (${describeDatabaseError(error)})`);
  } finally {
    await client?.end();
  }
}
