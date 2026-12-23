import { defineConfig, devices } from '@playwright/test';

const port = 4173;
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
    command: 'node build/index.js',
    env: { PORT: String(port), ORIGIN: origin },
    url: origin,
    reuseExistingServer: false
  }
});
