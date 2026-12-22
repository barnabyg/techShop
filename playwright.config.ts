import { defineConfig } from '@playwright/test';
import type { LockOptions } from './e2e/support.js';

const onCi = Boolean(process.env.CI);

export default defineConfig<LockOptions>({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // A hang should fail well before burning minutes. The full loop runs
  // ~80–100 s on a software-rendered CI runner and sets its own 180 s.
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  maxFailures: onCi ? 1 : 0,
  // No retries: a flake must fail, not pass on the second attempt.
  retries: 0,
  // CI keeps line output and adds JUnit XML for per-test durations.
  reporter: onCi ? [['line'], ['junit', { outputFile: 'test-results/e2e-junit.xml' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 720 },
    headless: true,
  },
  projects: [
    // The full loop with the browser's real pointer lock: Linux CI. On
    // Windows it would clip the user's real mouse cursor, so the project
    // is not defined there (and the fixture in e2e/support.ts refuses too).
    ...(process.platform === 'win32'
      ? []
      : [{ name: 'real-lock', testMatch: '**/full-loop.spec.ts', use: { fakeLock: false } }]),
    // Fake lock (`?fakelock=1`), safe anywhere: `npm run test:e2e:local`
    // runs these. An explicit list, so a spec only runs here once it uses
    // e2e/support.ts's lock-aware `test`. CI skips full-loop here, since
    // the real-lock project already covers it.
    {
      name: 'fake-lock',
      testMatch: onCi ? ['**/feedback.spec.ts'] : ['**/full-loop.spec.ts', '**/feedback.spec.ts'],
      use: { fakeLock: true },
    },
  ],
  webServer: {
    // `npm run test:e2e` builds first; never reuse a stale server.
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
