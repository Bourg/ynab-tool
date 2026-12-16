import { defineConfig, devices } from '@playwright/test';

import { APP_ENV, APP_URL } from './e2e/support/env';

/**
 * End-to-end suite. Run with `npm run test:e2e`, which builds first: the
 * tests drive the production build, so production-only behaviour (like
 * error masking) is covered. See e2e/global-setup.ts for the database and
 * the fake YNAB.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Screenshot runs are for reviewing visual work: `npm run test:screenshots`
  grepInvert: process.env.SCREENSHOTS ? undefined : /@screenshot/,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // The app logs every error it masks, and many tests cause errors on
    // purpose, so its output goes to a file instead of the terminal.
    command: 'node .output/server/index.mjs > e2e-server.log 2>&1',
    url: `${APP_URL}/login`,
    env: APP_ENV,
    // Never test against some other server that happens to be on the port
    reuseExistingServer: false,
  },
});
