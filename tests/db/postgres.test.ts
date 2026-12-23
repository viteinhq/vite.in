import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';

let container: StartedPostgreSqlContainer | undefined;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:19-alpine').start();
});

afterAll(async () => {
  await container?.stop();
});

test('a real Postgres answers a query', async () => {
  const client = new Client({ connectionString: container?.getConnectionUri() });
  await client.connect();
  try {
    const result = await client.query<{ answer: number }>('select 1 as answer');
    expect(result.rows).toEqual([{ answer: 1 }]);
  } finally {
    await client.end();
  }
});
