// The sound in a real solo drive: full gas from standstill, let go, stand, 25 times a second. What it shows: level, revs, bangs, sources that run, errors.
// node temp/tools/sounddrive.mjs [car,car] ; BASE=http://127.0.0.1:5173
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', cars = (process.argv[2] ?? 'porsche,swift').split(',');
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
try {
  await Promise.all(cars.map(async (car) => {
    const errors = new Set(), p = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
    p.on('pageerror', (e) => errors.add(String(e.stack).slice(0, 400))); p.on('console', (c) => { if (c.type() === 'error' && !/50[24]|Failed to load/.test(c.text())) errors.add(c.text().slice(0, 300)); });
    await p.addInitScript(() => {
      const connect = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { const an = this.context.createAnalyser(); an.fftSize = 2048; connect.call(this, an); window.__meter = an; } return connect.call(this, to, ...a); };
      window.__runs = 0; window.__started = 0; const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) { window.__runs++; window.__started++; this.addEventListener('ended', () => { window.__runs--; }); return start.apply(this, a); };
    });
    await p.goto(`${base}/?tier=low&sky=clear-day`); await p.waitForFunction(() => window.__game?.mode === 'menu', null, { timeout: 15000 });
    await p.evaluate((car) => __store.update({ driving: { car } }), car); await p.getByRole('button', { name: 'Solo drive' }).click(); await p.waitForFunction(() => __game.mode === 'solo');
    await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 12000 }).catch(() => {});
    await p.evaluate(() => { const rows = window.__rows = [], x = new Float32Array(2048), t0 = performance.now(), U = __game.sound.update?.bind(__game.sound); window.__cost = [];
      if (U) __game.sound.update = (...a) => { const t = performance.now(); U(...a); window.__cost.push(performance.now() - t); };
      setInterval(() => { if (!window.__meter) return; window.__meter.getFloatTimeDomainData(x); let s = 0, top = 0; for (const v of x) { s += v * v; top = Math.max(top, Math.abs(v)); } const n = __game.sim.snapshot; rows.push([(performance.now() - t0) / 1000, 10 * Math.log10(s / x.length + 1e-12), top, n.rpm, n.gear, n.speed * 3.6, window.__runs, window.__started]); }, 40); });
    await p.keyboard.down('w'); await p.waitForTimeout(9000); await p.keyboard.up('w'); await p.waitForTimeout(3000); await p.keyboard.down('s'); await p.waitForTimeout(3500); await p.keyboard.up('s');
    const { rows, cost, ctx } = await p.evaluate(() => ({ rows: window.__rows, cost: window.__cost.sort((a, b) => a - b), ctx: __game.sound.context?.state }));
    const at = (a, b) => rows.filter((r) => r[0] >= a && r[0] < b), db = (l) => (10 * Math.log10(l.reduce((s, r) => s + 10 ** (r[1] / 10), 0) / Math.max(1, l.length))).toFixed(1);
    let shifts = 0, dip = 0; rows.forEach((r, i) => { if (i > 3 && i + 5 < rows.length && r[4] > rows[i - 1][4] && r[4] > 1) { shifts++; dip += Math.min(...rows.slice(i - 1, i + 5).map((q) => q[1])) - rows[i - 3][1]; } });
    console.log(`${car}: context ${ctx}; pull ${db(at(3, 8.8))} dB, first second after letting go ${db(at(9.1, 10.1))} dB, later ${db(at(10.6, 12))} dB; highest ${Math.max(...rows.map((r) => r[2])).toFixed(2)}; ${shifts} gear changes, each ${(dip / Math.max(1, shifts)).toFixed(1)} dB; top ${Math.max(...rows.map((r) => r[5])).toFixed(0)} km/h`);
    console.log(`   sources running: start ${rows[3]?.[6]}, most ${Math.max(...rows.map((r) => r[6]))}, end ${rows.at(-1)[6]}; started in all ${rows.at(-1)[7]}; started in the 2 s after letting go ${at(11, 11.2)[0]?.[7] - at(8.8, 9)[0]?.[7]}; update ${cost[cost.length >> 1]?.toFixed(3)} ms, 99 %: ${cost[Math.floor(cost.length * 0.99)]?.toFixed(3)} ms; silent samples (< -70 dB) after 1 s: ${rows.filter((r) => r[0] > 1 && r[1] < -70).length}`);
    console.log('   ' + (errors.size ? [...errors].join('\n   ') : 'no errors'));
  }));
} catch (e) { console.log('ERROR', String(e).slice(0, 600)); } finally { await browser.close(); }
