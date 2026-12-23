import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'bun run db:local && bun run dev',
    url: 'http://127.0.0.1:5174/api/config',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
