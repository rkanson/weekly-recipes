import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:9876',
    trace: 'on-first-retry'
  },
  webServer: [
    {
      command: 'node tests/fixture-server.mjs',
      port: 9876,
      reuseExistingServer: !process.env.CI
    }
  ]
});
