// Headless bot runs (tools/*.bots.ts) against a running room server. Not part of `npm test`.
// Example: npm run bots   (server must be running: npm run server:dev)
import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vite.config';

export default mergeConfig(base, defineConfig({
  test: {
    include: ['tools/**/*.bots.ts'],
    testTimeout: 3_600_000,
    hookTimeout: 120_000,
  },
}));
