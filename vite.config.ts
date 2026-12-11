import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// fileURLToPath decodes the path, so the build also works from folders with spaces or non-ASCII names.
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

/** Local room server (`npm run server:dev`, wrangler on port 8787). */
const ROOM_SERVER = process.env.KINDRIVE_SERVER ?? 'http://127.0.0.1:8787';

/**
 * Every player in a room must run the same build (shared traffic must match), so a production build
 * gets a unique id: KINDRIVE_BUILD if set, else the git commit (plus a timestamp when the working tree
 * has uncommitted changes). `vite` (dev), `vite preview` and vitest keep 'dev'. Printable ASCII, at
 * most MAX_BUILD (32) characters, as the room server requires.
 */
function buildId(): string {
  if (process.env.KINDRIVE_BUILD) return process.env.KINDRIVE_BUILD;
  if (!process.argv.includes('build')) return 'dev';
  const stamp = Date.now().toString(36);
  try {
    const hash = execSync('git rev-parse --short=10 HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim() !== '';
    return dirty ? `${hash}-${stamp}` : hash;
  } catch {
    return `b-${stamp}`; // no git: still unique per build
  }
}
const BUILD = buildId();

export default defineConfig({
  define: {
    __KINDRIVE_BUILD__: JSON.stringify(BUILD),
  },
  plugins: [{
    // dist/build-id.txt: lets headless bots join a deployed room with the matching build.
    name: 'kindrive-build-id',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-id.txt', source: BUILD });
    },
  }],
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
