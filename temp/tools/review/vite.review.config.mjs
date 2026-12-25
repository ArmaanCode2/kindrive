// What the game's configuration gives a dev server, with Vite's cache in this copy (node_modules is a link to another folder).
const room = 'http://127.0.0.1:8787';
export default {
  cacheDir: 'temp/tools/out/review-vite',
  define: { __KINDRIVE_BUILD__: JSON.stringify('dev') },
  server: { fs: { strict: false }, proxy: { '/api': { target: room, changeOrigin: true }, '/ws': { target: room.replace(/^http/, 'ws'), ws: true, changeOrigin: true } } },
};
