// Starts Postgres and then the production build against it. Used by playwright.config.ts.
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const container = await new PostgreSqlContainer('postgres:19-alpine').start();
process.env.DATABASE_URL = container.getConnectionUri();
process.on('sveltekit:shutdown', () => void container.stop());

const entry = new URL('../../build/index.js', import.meta.url);
await import(entry.href);
// Read by playwright.config.ts. The database only exists during the tests.
console.log(`Tests use ${container.getConnectionUri()}`);
