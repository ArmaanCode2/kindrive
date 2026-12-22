// Fills a room with bots that link up directly (see p5crowd.ts): npx vitest run --config temp/tools/p5crowd.config.ts
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vite.config';
const merged = mergeConfig(base, defineConfig({ test: { testTimeout: 3_600_000 } }));
merged.test = { ...merged.test, include: ['temp/tools/p5crowd.ts'] };
export default merged;
