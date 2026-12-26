// Starts Postgres and then the production build against it. Used by playwright.config.ts.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const container = await new PostgreSqlContainer('postgres:19-alpine').start();
process.env.DATABASE_URL = container.getConnectionUri();
const folder = mkdtempSync(path.join(tmpdir(), 'vitein-e2e-'));
process.env.DATA_DIR = folder;
process.env.BODY_SIZE_LIMIT = '12M';
process.on('sveltekit:shutdown', () => {
  rmSync(folder, { recursive: true, force: true });
  void container.stop();
});

const entry = new URL('../../build/index.js', import.meta.url);
await import(entry.href);
// Read by playwright.config.ts. The database only exists during the tests.
console.log(`Tests use ${container.getConnectionUri()}`);
