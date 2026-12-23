import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadEnv, type Plugin } from 'vite';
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

/**
 * Rapier's package carries its wasm as base64 inside the script: 40 % more to download, and the browser has to read and
 * decode 4 MB of text first. The build takes it out into a file of its own, which the browser compiles while it arrives.
 * The package's own copy of that file is used, and only if it is the same byte for byte.
 */
function rapierWasmFile(): Plugin {
  return {
    name: 'kindrive-rapier-wasm',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      const path = id.split('?')[0];
      if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/.test(path)) return null;
      const inside = /[\w$]+\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/.exec(code);
      const wasm = readFileSync(join(dirname(path), 'rapier_wasm3d_bg.wasm'));
      if (!inside || !Buffer.from(inside[1], 'base64').equals(wasm)) throw new Error('Rapier is packed differently now: see rapierWasmFile in vite.config.ts');
      return { code: `import rapierWasm from './rapier_wasm3d_bg.wasm?url';\n${code.replace(inside[0], 'rapierWasm')}`, map: null };
    },
  };
}

/**
 * The page itself: the loading screen learns how much there is to load (index.html, FILES), the wasm starts to load at
 * once, and the stylesheet stands at the end of the body, or nothing would show before it has come. KINDRIVE_ORIGIN (kept
 * out of git, .env.production.local) adds the picture that chat apps show beside a room link: they want a whole address.
 */
function wholePage(origin: string): Plugin {
  return {
    name: 'kindrive-page',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle || !html.includes("'__FILES__'")) return html;
        const wasm = Object.keys(ctx.bundle).find((f) => f.endsWith('.wasm'));
        if (!wasm) throw new Error('no wasm file in the build');
        const files: Record<string, number> = {};
        for (const [name, f] of Object.entries(ctx.bundle)) {
          if (name !== wasm && !html.includes(`/${name}"`)) continue;
          files[`/${name}`] = gzipSync(f.type === 'chunk' ? f.code : f.source).length;
        }
        const sheets = html.match(/\s*<link rel="stylesheet"[^>]*>/g) ?? [];
        for (const s of sheets) html = html.replace(s, '');
        const picture = origin ? `\n    <meta property="og:image" content="${origin}/preview.jpg" />\n    <meta name="twitter:card" content="summary_large_image" />` : '';
        return html.replace("'__FILES__'", JSON.stringify(files))
          .replace('</head>', `  <link rel="preload" as="fetch" type="application/wasm" crossorigin href="/${wasm}">${picture}\n  </head>`)
          .replace('</body>', `${sheets.map((s) => `  ${s.trim()}\n  `).join('')}</body>`);
      },
    },
  };
}

// (An object, not a function: vitest.bots.config.ts builds on it.)
export default defineConfig({
  define: {
    __KINDRIVE_BUILD__: JSON.stringify(BUILD),
  },
  plugins: [rapierWasmFile(), wholePage((loadEnv('production', process.cwd(), 'KINDRIVE_').KINDRIVE_ORIGIN ?? '').replace(/\/+$/, '')), {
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
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      input: {
        main: page('index.html'),
        bench: page('bench.html'),
        sounds: page('sounds.html'),
      },
      output: {
        // What rarely changes stays in the browser's store when a new version of the game comes out.
        codeSplitting: { groups: [
          { name: 'three', test: /node_modules[\\/]three[\\/]/ },
          { name: 'cars', test: /render[\\/]models[\\/]heroData/ },
        ] },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    alias: { 'cloudflare:workers': page('tests/server/cloudflareWorkers.ts') },
    testTimeout: 30000,
  },
});
