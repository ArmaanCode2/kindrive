import { defineConfig } from 'vitest/config';

const root = new URL('.', import.meta.url);

export default defineConfig({
  build: {
    target: 'es2022',
    // The plan tracks its own 20 MB first-load budget; Rapier's wasm alone is ~1.6 MB gzip.
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      input: {
        main: new URL('index.html', root).pathname.replace(/^\/(\w:)/, '$1'),
        bench: new URL('bench.html', root).pathname.replace(/^\/(\w:)/, '$1'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
  },
});
