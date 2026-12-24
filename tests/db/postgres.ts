import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { afterAll, beforeAll } from 'vitest';

/** The oldest and the newest major version that the Postgres project still maintains. */
export const POSTGRES_VERSIONS = [15, 19];

/** Leaves room for downloading the image, which a fresh CI runner has to do first. */
const START_TIMEOUT_MS = 180_000;

/**
 * How long connections may take to close at the end. After ten seconds, `pg` closes idle connections
 * by itself. So this is clearly shorter, or nobody would notice a pool that no test closes.
 */
const CLOSE_TIMEOUT_MS = 3_000;

/** Selects everything that a database contains, as one text per table, in all schemas of the app. */
export const DUMP = `
  select table_schema || '.' || table_name as name,
    query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text as content
  from information_schema.tables
  where table_schema not in ('pg_catalog', 'information_schema') and table_type = 'BASE TABLE'`;

/** Starts one server for the surrounding describe block. */
export function usePostgres(version: number) {
  let container: Awaited<ReturnType<PostgreSqlContainer['start']>> | undefined;
  let databases = 0;

  const run = async (url: string, query: string) => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      return await client.query<Record<string, unknown>>(query);
    } finally {
      await client.end();
    }
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer(`postgres:${version}-alpine`).start();
  }, START_TIMEOUT_MS);

  /**
   * A pool says that it has ended before its connections are closed. Postgres would tell those that
   * it stops, and nobody listens to them any more.
   */
  const allClosed = async (url: string) => {
    const end = performance.now() + CLOSE_TIMEOUT_MS;
    for (;;) {
      const { rows } = await run(
        url,
        `select datname from pg_stat_activity
         where backend_type = 'client backend' and pid <> pg_backend_pid()`
      );
      if (rows.length === 0) return;
      if (performance.now() > end) {
        const names = rows.map(({ datname }) => String(datname)).join(', ');
        throw new Error(`Connections are still open at the end: ${names}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  // Vitest runs this after the hooks of the file that uses the server.
  afterAll(async () => {
    try {
      if (container) await allClosed(container.getConnectionUri());
    } finally {
      await container?.stop();
    }
  }, 60_000);

  return {
    /** Creates an empty database and returns its address. */
    async createDatabase(): Promise<string> {
      if (!container) throw new Error('Postgres is not running');
      const name = `test_${++databases}`;
      await run(container.getConnectionUri(), `create database ${name}`);
      const url = new URL(container.getConnectionUri());
      url.pathname = name;
      return url.href;
    },
    run
  };
}
