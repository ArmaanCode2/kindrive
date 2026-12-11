import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// fileURLToPath decodes the path, so the build also works from folders with spaces or non-ASCII names.
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

/** Local room server (`npm run server:dev`, wrangler on port 8787). */
const ROOM_SERVER = process.env.KINDRIVE_SERVER ?? 'http://127.0.0.1:8787';

export default defineConfig({
  define: {
    // Every player in a room must run the same build (shared traffic must match). Deploys set this.
    __KINDRIVE_BUILD__: JSON.stringify(process.env.KINDRIVE_BUILD ?? 'dev'),
  },
  server: {
    // In development the game (Vite, 5173) talks to the room server through the same origin.
    proxy: {
      '/api': { target: ROOM_SERVER, changeOrigin: true },
      '/ws': { target: ROOM_SERVER.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
    },
  },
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
