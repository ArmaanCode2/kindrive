import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['temp/bench/frameparts.ts'], testTimeout: 600_000, fileParallelism: false } });
