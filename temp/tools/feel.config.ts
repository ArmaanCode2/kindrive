import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: [`temp/tools/${process.env.PROBE ?? 'feel'}.ts`], testTimeout: 60000 } });
