// Runs temp/tools/cars/hides.ts: CAR=amg node node_modules/vitest/vitest.mjs run --config temp/tools/cars/hides.config.ts
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../../vite.config';
const merged = mergeConfig(base, defineConfig({ test: { testTimeout: 120_000 } }));
merged.test = { ...merged.test, include: [`temp/tools/cars/${process.env.WHAT ?? 'hides'}.ts`] };
export default merged;
