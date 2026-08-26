import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:3001',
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
      command: process.env.E2E_WEB_SERVER_COMMAND ?? 'bash e2e/dev-server.sh',
      url: 'http://localhost:3001',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
