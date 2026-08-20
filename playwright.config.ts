import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node e2e/stub-server.mjs',
      url: 'http://localhost:9999',
      reuseExistingServer: true,
      timeout: 10_000,
    },
    {
      command:
        'SPEECHMATICS_API_KEY=dummy OPENAI_API_KEY=dummy ' +
        'SPEECHMATICS_BASE_URL=http://localhost:9999 ' +
        'OPENAI_BASE_URL=http://localhost:9999/v1 ' +
        (process.env.E2E_WEB_SERVER_COMMAND ?? 'pnpm dev'),
      url: 'http://localhost:3000',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
