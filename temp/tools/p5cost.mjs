// Phase 5, step 8: what the network costs the main thread of one player with 7 direct links. One Brave window drives
// in a room with 7 bots (real WebRTC on their side too); a CPU profile (a sample every 0.1 ms) is split by frame, and
// everything that runs inside the network code (src/net: receiving, sending, heartbeats, and the trackers it feeds)
// is added up. The browser's own WebRTC threads are not part of this. Usage: node temp/tools/p5cost.mjs [seconds]
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, wanted = Number(process.argv[2] ?? 25); let seconds = wanted;
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
let crowd = null, crowdOut = '';
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); const lines = [];
  page.on('console', (e) => { if (e.text().includes('[links]')) lines.push(e.text().replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'IPv4')); });
  await page.goto('http://127.0.0.1:5173/?tier=low'); await page.getByPlaceholder('What friends call you').fill('Ann'); await page.getByRole('button', { name: 'Create room' }).click();
  await page.waitForURL(/\/r\/[A-Z0-9]{6}/, { timeout: 20000 }); const code = new URL(page.url()).pathname.split('/').pop();
  crowd = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'temp/tools/p5crowd.config.ts'], { env: { ...process.env, CODE: code, BOTS: '7', SECONDS: String(wanted + 14) } });
  crowd.stdout.on('data', (d) => { crowdOut += d; }); crowd.stderr.on('data', (d) => { crowdOut += d; });
  await page.locator('.roster-row').nth(7).waitFor({ timeout: 40000 }); await page.waitForTimeout(3500);
  console.log('links in the lobby:', await page.evaluate(() => [...document.querySelectorAll('.link-light:not([hidden]) .link-text')].map((x) => x.textContent).join(' | ')));
  await page.getByRole('button', { name: /ready/i }).first().click();
  await page.waitForFunction(() => __app.currentSession.driving && __app.currentSession.runMs() > 1500, null, { timeout: 25000 });
  await page.keyboard.down('w'); await page.waitForTimeout(1200); await page.keyboard.up('w'); // slow: this driver has to stay on the road
  await page.evaluate(() => { window.__frames = []; const f = (t) => { __frames.push(performance.now()); requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
  const before = await page.evaluate(() => __frames.length); await cdp.send('Profiler.start'); const from = Date.now(), clocks = [];
  // Only while driving: a crashed player sends nothing.
  while (Date.now() - from < wanted * 1000) {
    await page.waitForTimeout(1000);
    const s = await page.evaluate(() => { const c = __app.currentSession; return { driving: c.driving, kmh: Math.round(__game.car.speed * 3.6), diff: c.state.room.players.filter((p) => p.id !== c.you).map((p) => c.conn.mesh.clockDiffMs(p.id)) }; });
    if (!s.driving) break;
    clocks.push(s); if (s.kmh < 40) { await page.keyboard.down('w'); await page.waitForTimeout(400); await page.keyboard.up('w'); }
  }
  seconds = (Date.now() - from) / 1000; const { profile } = await cdp.send('Profiler.stop');
  const frames = await page.evaluate((n) => __frames.length - n, before);
  const byId = new Map(profile.nodes.map((n) => [n.id, n])); for (const n of profile.nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
  // Outermost network function above a sample decides what kind of work it is.
  const net = (n) => { let top = null; for (let x = n; x; x = x.parent) if (/\/src\/net\//.test(x.callFrame.url) && !/remoteCars|interpolatedCars|playbackClock|clock\.ts/.test(x.callFrame.url)) top = x; return top; };
  const memo = new Map(); const kind = (id) => { if (!memo.has(id)) { const t = net(byId.get(id)); memo.set(id, t ? t.callFrame.functionName || '(handler)' : null); } return memo.get(id); };
  const frameUs = 1e6 * seconds / frames, per = new Float64Array(frames + 2), parts = {}; let t = 0, total = 0, busy = 0;
  profile.samples.forEach((id, i) => { const dt = profile.timeDeltas[i + 1] ?? 0; const k = kind(id); if (k) { per[Math.min(per.length - 1, Math.floor(t / frameUs))] += dt / 1000; parts[k] = (parts[k] ?? 0) + dt / 1000; total += dt / 1000; } const name = byId.get(id).callFrame.functionName; if (name !== '(idle)' && name !== '(program)') busy += dt / 1000; t += dt; });
  const s = [...per].slice(0, frames).sort((a, b) => a - b), q = (x) => s[Math.floor(x * (s.length - 1))].toFixed(3);
  console.log(`${frames} frames in ${seconds} s (${(frames / seconds).toFixed(0)} fps), all JavaScript ${(busy / frames).toFixed(2)} ms a frame`);
  console.log(`network code: ${(total / frames).toFixed(3)} ms a frame on average, median ${q(0.5)}, p95 ${q(0.95)}, p99 ${q(0.99)}, max ${q(1)}`);
  console.log('by entry point, ms a frame:', Object.entries(parts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${(v / frames).toFixed(3)}`).join(', '));
  for (const i of [0, Math.floor(clocks.length / 2), clocks.length - 1]) console.log(`second ${i + 1}: ${clocks[i].kmh} km/h, clock differences ${clocks[i].diff.map((x) => Math.round(x)).join(', ')} ms`);
  console.log('still linked:', await page.evaluate(() => { const c = __app.currentSession; return c.state.room.players.map((p) => `${p.status} ${c.linkInfo(p.id)?.path ?? 'me'}`).join(' | '); }));
  await page.keyboard.up('w'); console.log(lines.slice(-1).join('\n').slice(0, 900));
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 600)); } finally { await browser.close(); if (crowd) { await new Promise((r) => { if (crowd.exitCode !== null) r(); else { crowd.on('close', r); setTimeout(() => { crowd.kill(); r(); }, 20000); } }); console.log(crowdOut.split('\n').filter((l) => /crowd:|FAIL|Error/.test(l)).join('\n').slice(0, 900)); } }
