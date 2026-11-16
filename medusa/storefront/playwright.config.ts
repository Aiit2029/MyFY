import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 1100 },
    // Never record credential entry, auth headers, or publishable keys.
    trace: 'off', video: 'off', screenshot: 'off',
  },
})
