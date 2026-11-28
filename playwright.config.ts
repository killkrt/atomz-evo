import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: process.env.CI ? 360_000 : 120_000,
  // The pipeline's machine draws the scene in software far slower than a desktop:
  // screens take seconds to appear there, so waits are longer on CI only.
  expect: { timeout: process.env.CI ? 20_000 : 5_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  // Visual regression baselines (M3): reviewed images of every curated island.
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  use: {
    baseURL: 'http://localhost:5173',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    {
      name: 'desktop',
      grepInvert: /@touch/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet',
      grepInvert: /@mouse|@desktop/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
        isMobile: false,
      },
    },
  ],
  webServer: {
    command: 'npx vite --port 5173 --strictPort --bypass-lock',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
