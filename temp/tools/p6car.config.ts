// Runs temp/tools/p6car.ts: npx vitest run --config temp/tools/p6car.config.ts
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vite.config';
const merged = mergeConfig(base, defineConfig({ test: { testTimeout: 120_000 } }));
merged.test = { ...merged.test, include: [`temp/tools/${process.env.P6 ?? 'p6car'}.ts`] };
export default merged;
