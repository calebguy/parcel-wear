import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/demo',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:5175',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'bun run dev:demo',
    url: 'http://127.0.0.1:5175/api/config',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
