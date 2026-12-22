import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    // Three.js alone is ~515 kB minified; a single-page game has no
    // route to split it across, so the warning threshold sits above it.
    chunkSizeWarningLimit: 600,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    pool: 'threads',
    maxWorkers: 4,
    // Stop at the first failure in CI; local runs report every failure.
    bail: process.env.CI ? 1 : 0,
  },
});
