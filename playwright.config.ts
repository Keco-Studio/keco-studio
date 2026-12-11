import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';
/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * See https://playwright.dev/docs/test-configuration.
 */

dotenv.config({ path: path.resolve(__dirname, '.env') });
// Shell-provided values select the isolated CI Supabase instance. Local files
// only fill missing settings and must never replace those explicit values.
dotenv.config({ path: path.resolve(__dirname, '.env.local') });

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.PLAYWRIGHT_SUPABASE_URL
  ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.PLAYWRIGHT_SUPABASE_ANON_KEY
  ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.PLAYWRIGHT_SUPABASE_SERVICE_ROLE_KEY
  ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

process.env.INVITATION_SECRET ??= 'keco-playwright-invitation-secret-2026-07-10';
process.env.SKIP_INVITATION_EMAIL = 'true';
process.env.MCP_CONNECTION_ID_SIGNING_SECRET ??=
  'keco-playwright-mcp-connection-signing-secret-2026-07-24';
const playwrightCronSecret = 'keco-playwright-cron-secret-2026-08-15';
process.env.CRON_SECRET = playwrightCronSecret;
const playwrightStripeSecretKey = process.env.STRIPE_SECRET_KEY ?? 'sk_test_keco_playwright';
const playwrightStripeWebhookSecret = 'whsec_keco_playwright_20260922';
const playwrightPort = process.env.PLAYWRIGHT_PORT ?? '3000';
const reuseConfiguredServer = process.env.PLAYWRIGHT_REUSE_EXISTING_SERVER === 'true';
const playwrightBaseUrl = `http://localhost:${playwrightPort}`;
const playwrightDistDir = process.env.PLAYWRIGHT_PORT ? '.next-playwright' : '.next';
const configuredSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const localMcpUrl = configuredSupabaseUrl
  && ['127.0.0.1', 'localhost'].includes(new URL(configuredSupabaseUrl).hostname)
  ? `${new URL(configuredSupabaseUrl).origin}/functions/v1/mcp`
  : null;
const playwrightMcpReadyPort = process.env.PLAYWRIGHT_MCP_READY_PORT ?? '54319';
const useSystemChrome = process.env.PLAYWRIGHT_USE_SYSTEM_CHROME === '1';

export default defineConfig({
  testDir: './tests',
  /**
   * Only run Playwright E2E specs. Unit tests under tests/unit (e.g. *.test.ts for Jest)
   * must not match Playwright's default *test.ts pattern — they use describe/it globals
   * from Jest, not @playwright/test.
   */
  testMatch: 'e2e/**/*.spec.ts',
  /* Run tests in files in parallel */
  fullyParallel: true, // Enable parallel execution for better performance
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Parallel workers - maximize CPU usage while avoiding resource exhaustion */
  workers: process.env.CI ? '50%' : undefined, // CI: 50% of cores, Local: auto-detect optimal workers
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Global timeout settings - CI environments are slower */
  timeout: process.env.CI ? 60000 : 30000, // 60s for CI, 30s for local
  expect: {
    timeout: process.env.CI ? 15000 : 5000, // 15s for CI assertions, 5s for local
  },
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: playwrightBaseUrl,
    channel: useSystemChrome ? 'chrome' : undefined,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'retain-on-failure', // Only keep traces for failed tests to save resources
    /* Action timeout - CI environments need more time */
    actionTimeout: process.env.CI ? 30000 : 10000,
    navigationTimeout: 60000,
    launchOptions: {
      slowMo: process.env.CI ? 0 : 0, // Removed slowMo for faster test execution
    },
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      grepInvert: /@mobile/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chrome',
      grep: /@mobile/,
      use: { ...devices['Pixel 5'] },
    },

    // {
    //   name: 'firefox',
    //   use: { ...devices['Desktop Firefox'] },
    // },

    // {
    //   name: 'webkit',
    //   use: { ...devices['Desktop Safari'] },
    // },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: `node scripts/run-playwright-dev-server.mjs ${playwrightPort}`,
      url: playwrightBaseUrl,
      reuseExistingServer: reuseConfiguredServer
        || (!process.env.CI && !process.env.PLAYWRIGHT_PORT),
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
      env: {
        ...process.env,
        CRON_SECRET: playwrightCronSecret,
        STRIPE_SECRET_KEY: playwrightStripeSecretKey,
        STRIPE_WEBHOOK_SECRET: playwrightStripeWebhookSecret,
        NEXT_DIST_DIR: playwrightDistDir,
      },
    },
    ...(localMcpUrl
      ? [{
          command: 'node scripts/run-playwright-mcp-server.mjs',
          url: `http://127.0.0.1:${playwrightMcpReadyPort}/ready`,
          reuseExistingServer: false,
          timeout: 120_000,
          gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
          env: {
            ...process.env,
            PLAYWRIGHT_MCP_READY_PORT: playwrightMcpReadyPort,
          },
        }]
      : []),
  ],
});
