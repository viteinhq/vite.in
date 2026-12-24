import { Pool } from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { POSTGRES_VERSIONS, usePostgres } from './postgres.ts';

describe.each(POSTGRES_VERSIONS)('Postgres %i', (version) => {
  const postgres = usePostgres(version);

  test('a real Postgres of this version answers a query', async () => {
    const result = await postgres.run(
      await postgres.createDatabase(),
      "select 1 as answer, current_setting('server_version_num')::int / 10000 as version"
    );
    expect(result.rows).toEqual([{ answer: 1, version }]);
  });
});

describe('a pool that says goodbye late', () => {
  const postgres = usePostgres(19);
  let pool: Pool;

  // Returns before the connections are closed. Vitest reports an error of any of them.
  afterAll(() => pool.end());

  test('is closed before Postgres stops', async () => {
    pool = new Pool({ connectionString: await postgres.createDatabase() });
    pool.on('connect', (client) => {
      const { connection } = client as unknown as { connection: { end: () => void } };
      const end = connection.end.bind(connection);
      connection.end = () => setTimeout(end, 1_000);
    });
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => pool.query('select pg_sleep(0.1)'))
    );
    expect(answers).toHaveLength(5);
    expect(pool.totalCount).toBe(5);
  });
});
