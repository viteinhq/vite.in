import { describe, expect, test } from 'vitest';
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
