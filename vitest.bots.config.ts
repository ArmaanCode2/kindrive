// Headless bot runs (tools/*.bots.ts) against a running room server. Not part of `npm test`.
// Example: npm run bots   (server must be running: npm run server:dev)
import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vite.config';

const merged = mergeConfig(base, defineConfig({
  test: {
    testTimeout: 3_600_000,
    hookTimeout: 120_000,
  },
}));
// mergeConfig concatenates arrays, so set include explicitly: only the bot scenarios, not unit tests.
merged.test = { ...merged.test, include: ['tools/**/*.bots.ts'] };

export default merged;
