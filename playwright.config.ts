import { defineConfig, devices } from '@playwright/test';

// Two checks in different worktrees need different ports.
const port = Number(process.env.E2E_PORT ?? 4173);
const origin = `http://localhost:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: origin },
  projects: [
    { name: 'with-js', use: { ...devices['Desktop Chrome'] } },
    { name: 'without-js', use: { ...devices['Desktop Chrome'], javaScriptEnabled: false } }
  ],
  // Tests run against the production build, the same code the image will ship.
  webServer: {
    command: 'node tests/e2e/server.ts',
    env: { PORT: String(port), ORIGIN: origin },
    url: origin,
    // Playwright offers the address to the tests as E2E_DATABASE_URL.
    wait: { stdout: /Tests use (?<e2e_database_url>postgres:\S+)/ },
    // The first run may have to pull the Postgres image.
    timeout: 180_000,
    // Leaves time to stop Postgres.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 20_000 },
    reuseExistingServer: false
  }
});
