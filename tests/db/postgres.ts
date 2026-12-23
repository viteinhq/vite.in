import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { afterAll, beforeAll } from 'vitest';

/** The oldest and the newest major version that the Postgres project still maintains. */
export const POSTGRES_VERSIONS = [15, 19];

/** Leaves room for downloading the image, which a fresh CI runner has to do first. */
const START_TIMEOUT_MS = 180_000;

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

  afterAll(async () => {
    await container?.stop();
  });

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
