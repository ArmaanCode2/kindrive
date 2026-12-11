import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// fileURLToPath decodes the path, so the build also works from folders with spaces or non-ASCII names.
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  build: {
    target: 'es2022',
    // The plan tracks its own 20 MB first-load budget; Rapier's wasm alone is ~1.6 MB gzip.
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      input: {
        main: page('index.html'),
        bench: page('bench.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
  },
});
