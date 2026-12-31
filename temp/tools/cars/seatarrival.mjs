// Sitting in the cockpit before one's car has arrived: when does the inside change from the car that stands in for it to one's own, and to its full detail?
// node temp/tools/cars/seatarrival.mjs m4 [high,mid,low] ; SLOW=1.5 : also on a line of so many Mbit/s, and which files came when (the server for development sends them unpacked, far bigger than players get them); MOST=150 seconds to wait there
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const car = process.argv[2] ?? 'm4', tiers = (process.argv[3] ?? 'high,mid,low').split(','), slow = Number(process.env.SLOW ?? 0), runs = [...(process.env.ONLY_SLOW ? [] : tiers.map((t) => [t, 0])), ...(slow ? tiers.slice(0, 1).map((t) => [t, slow]) : [])];
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [tier, line] of runs) {
    const x = await b.newContext({ viewport: { width: 960, height: 540 } }), p = await x.newPage(), errors = new Set(); p.on('pageerror', (e) => errors.add(String(e).slice(0, 200)));
    await p.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/?tier=${tier}&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 90000 });
    const files = [], t0 = Date.now(); if (line) { const c = await x.newCDPSession(p), url = new Map(); await c.send('Network.enable'); c.on('Network.requestWillBeSent', (e) => url.set(e.requestId, [e.request.url.replace(/^.*?\/\/[^/]+/, '').slice(0, 70), Date.now() - t0])); c.on('Network.loadingFinished', (e) => { const u = url.get(e.requestId); url.delete(e.requestId); if (u && e.encodedDataLength > 60000) files.push(`${(u[1] / 1000).toFixed(1)} to ${((Date.now() - t0) / 1000).toFixed(1)} s  ${(e.encodedDataLength / 1000).toFixed(0)} kB  ${u[0]}`); }); c.on('Network.loadingFailed', (e) => { const u = url.get(e.requestId); url.delete(e.requestId); if (u) files.push(`FAILED ${u[0]} ${e.errorText}`); }); x.left = url; await c.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: line * 125000, uploadThroughput: 125000 }); }
    const log = await p.evaluate(async ([car, want, most]) => {
      const out = [], from = performance.now(), say = () => `${__game.mode}: inside ${__game.cockpit.car} level ${__game.cockpit.shown}, outside ${__game.carView.carId} level ${__game.carView.level}`; let last = '';
      __store.update({ driving: { car } }); __app.solo();
      while (performance.now() - from < most) { if (__game.mode === 'solo') { __game.rig.setMode?.('cockpit'); __game.rig.mode = 'cockpit'; } const now = say(); if (now !== last) { out.push(`${((performance.now() - from) / 1000).toFixed(1)} s  ${now}`); last = now; } if (__game.cockpit.car === car && __game.cockpit.shown === want && __game.toMake.length === 0) return [...out, 'done']; await new Promise((r) => setTimeout(r, 100)); }
      return [...out, `NOT DONE after ${most / 1000} s`];
    }, [car, { high: 0, mid: 1, low: 2 }[tier], line ? Number(process.env.MOST ?? 150) * 1000 : 60000]);
    console.log(`${tier}${line ? `, ${line} Mbit/s` : ''}\n   ${log.join('\n   ')}`); if (line) console.log(`   files:\n   ${files.join('\n   ')}\n   still on the way: ${[...x.left.values()].map((u) => `${u[0]} since ${(u[1] / 1000).toFixed(1)} s`).join(', ') || 'nothing'}`); if (errors.size) console.log([...errors].join('\n')); await x.close();
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { await b.close(); }
