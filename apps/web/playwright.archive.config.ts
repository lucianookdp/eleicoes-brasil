import { defineConfig, devices } from '@playwright/test';

/**
 * The static archive (built with NEXT_PUBLIC_ARCHIVE=1 and served from `out`): no API anywhere.
 *   NEXT_PUBLIC_ARCHIVE=1 pnpm build && pnpm start   # then
 *   pnpm test:archive
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.archive.ts',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
});
