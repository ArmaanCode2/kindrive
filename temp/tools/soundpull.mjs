// What the owner hears, as WAV files: a pull from standstill through three gears and the lift-off for each car, the cracks alone, and what all of it costs.
// Works for old and new versions of the sound (needs vite: BASE, 5185 if not said). Nothing is played aloud: it is worked out in an OfflineAudioContext.
// node temp/tools/soundpull.mjs <before|after> [pull,inside,crackle,cost,friend,sweep,half,steady,limit] [cars]
import { pathToFileURL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, name = process.argv[2] ?? 'after', what = (process.argv[3] ?? 'pull,crackle').split(','), cars = (process.argv[4] ?? 'swift,fortuner,brz,porsche').split(',');
const out = process.env.OUT ?? 'temp/tools/out/sound', raw = `${out}/raw`; mkdirSync(raw, { recursive: true });
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--mute-audio', '--no-first-run'] });
const OLD = '/temp/tools/out/old/sounds.html', PAGE = name === 'before' ? OLD : '/sounds.html'; // the old version stands beside this one: git archive <commit> src sounds.html | tar -x -C temp/tools/out/old
const errors = [], base = process.env.BASE ?? 'http://127.0.0.1:5185', RATE = 48000;

/** How loud the pull is, roughly as the ear takes it (low notes count less): every file is brought to the same, or the louder one would always win. */
function ear(x, from, to) { const k = 1 - Math.exp((-2 * Math.PI * 500) / RATE); let low = 0, sum = 0; for (let i = 0; i < to; i++) { low += (x[i] - low) * k; if (i >= from) sum += (x[i] - low) ** 2; } return Math.sqrt(sum / (to - from)); }
const SAME = 0.055;
/** 16 bits, two channels (or one). */
function wav(file, channels, k = 1) {
  const n = channels[0].length, c = channels.length, b = Buffer.alloc(44 + n * c * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, channels[j][i] * k))), 44 + (i * c + j) * 2);
  writeFileSync(file, b);
}
/** Runs in the page: one scene from start to end, the game's step 60 times a second. */
async function play({ seconds, scene, car, rate, seed }) {
  let s = seed; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const go = window.__sound, f = go.frame, ctx = window.__off, dt = 1 / 60, trace = [];
  window.requestAnimationFrame = () => 0; await new Promise((r) => setTimeout(r, 60));
  const { Drivetrain } = await import('/src/vehicle/drivetrain.ts'), { specOf } = await import('/src/vehicle/cars.ts');
  const spec = specOf(car), e = spec.engine, box = new Drivetrain(e, 0.34); let v = 0, off = -1, top = 0;
  go.setVolumes({ master: 1, engine: 1, effects: window.__onlyEngine ? 0 : 1, ui: 1 });
  const step = (t) => {
    let gas = 0, brake = 0;
    if (scene === 'pull' || scene === 'inside' || scene === 'friend') {
      gas = t < 0.8 ? 0 : 1; if (off < 0 && box.gear === 3 && box.rpm > 0.93 * e.redline) off = t; if (off >= 0) gas = t - off < 0.05 ? 1 - (t - off) / 0.05 : 0; if (gas < 0) gas = 0;
    }
    if (scene === 'sweep' || scene === 'half') { gas = scene === 'half' ? 0.5 : 1; box.rpm = e.idle * (e.redline / e.idle) ** Math.min(1, t / (seconds - 0.5)); v = 20; } // slowly from idle to the red line: does the loudness dip where two loops cross?
    else if (scene === 'steady') { gas = 1; v = 30; box.rpm = 0.8 * e.redline; }
    else if (scene === 'limit') { gas = 1; v = 30; box.rpm = e.redline * 1.005; }
    else { box.step(gas, false, v, v / 0.34, dt, v, brake); top = Math.max(top, v); }
    if (!/sweep|half|steady|limit/.test(scene)) { const push = Math.min(box.torque / 0.34, spec.mass * 9.8 * 0.75); v = Math.max(0, v + ((push - spec.drag * v * v - 180) / (spec.mass + box.inertia / 0.1156)) * dt); }
    f.begin(); f.quiet = false; f.engine = scene !== 'friend'; f.car = car; f.inside = scene === 'inside'; f.rpm = box.rpm; f.gas = gas; f.gear = box.gear; f.speed = v; f.vz = v;
    if ('redline' in f) f.redline = e.redline; // (the old version did not know it)
    if (scene === 'friend') { const c = f.friends[0]; c.on = true; c.id = 1; c.car = car; c.x = 3; c.y = 0; c.z = 4; c.vx = 0; c.vz = v; c.rpm = box.rpm; c.gas = gas; }
    trace.push([t, box.rpm, gas, box.gear, v]); go.update(dt);
  };
  for (let i = 0; i < seconds * 60; i++) { const at = (Math.round((i * dt * rate) / 128) * 128) / rate; void window.__suspend(at).then(() => { step(i * dt); window.__resume(); }); }
  const b = await ctx.startRendering(), pack = (x) => { let q = ''; const u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); for (let i = 0; i < u.length; i += 32768) q += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(q); };
  return { left: pack(b.getChannelData(0)), right: pack(b.getChannelData(1)), trace, off, top };
}
/** Runs in the page: how long 6 seconds of a scene take. */
const COST = async (s) => {
  const f = window.__sound.frame, go = window.__sound; window.requestAnimationFrame = () => 0; await new Promise((r) => setTimeout(r, 60));
  f.begin(); Object.assign(f, { quiet: false, engine: true, car: 'porsche', gear: 3 }, s);
  if (s.others) { f.friends.forEach((c, i) => Object.assign(c, { on: true, id: i, x: 3, z: 5 + i, car: 'porsche', rpm: 7000, gas: 1, slide: 1 })); f.traffic.forEach((c, i) => Object.assign(c, { on: true, id: i, x: -3, z: i, vz: -40, heavy: true })); }
  go.setVolumes({ master: 1, engine: 1, effects: 1, ui: 1 }); go.update(1 / 60); if (s.crash) { go.crash(0); go.crash(5); go.play('near1'); }
  const u0 = performance.now(); for (let i = 0; i < 3000; i++) { f.rpm = s.rpm - 400 + (i % 80) * 10; f.x = Math.sin(i / 40); go.update(1 / 60); } const frame = (performance.now() - u0) / 3000;
  const t = performance.now(), b = await window.__off.startRendering(), ms = performance.now() - t, L = b.getChannelData(0), R = b.getChannelData(1); let top = 0, over = 0;
  for (let i = 0; i < L.length; i++) { const v = Math.max(Math.abs(L[i]), Math.abs(R[i])); top = Math.max(top, v); if (v > 1) over++; }
  return { frame, ms, top, over };
};
const floats = (q) => { const b = Buffer.from(q, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const open = async (seconds, car, extra = '', page = PAGE) => {
  const p = await (await browser.newContext()).newPage(); p.on('pageerror', (e) => errors.push(`${car}: ${e}`)); p.on('console', (c) => { if (c.type() === 'error') errors.push(c.text()); });
  await p.addInitScript(({ seconds, rate, extra }) => {
    window.AudioContext = function () { const c = new OfflineAudioContext(2, rate * seconds, rate); window.__suspend = c.suspend.bind(c); window.__resume = c.resume.bind(c); Object.defineProperty(c, 'state', { get: () => 'running' }); c.resume = c.suspend = async () => {}; window.__off = c; return c; };
    if (extra === 'engine') window.__onlyEngine = true;
  }, { seconds, rate: RATE, extra });
  await p.goto(base + page); await p.locator('h1').click(); await p.evaluate((car) => { window.__sound.wantEngine(car); }, car);
  await p.waitForFunction((car) => window.__sound.engineReady(car) && window.__sound.count >= 30, car, { timeout: 60000 }); await p.waitForTimeout(150);
  return p;
};
try {
  for (const scene of ['pull', 'inside', 'friend', 'sweep', 'half', 'steady', 'limit']) if (what.includes(scene)) for (const car of cars) {
    const seconds = scene === 'sweep' || scene === 'half' ? 9 : scene === 'steady' ? 6 : scene === 'limit' ? 3 : car === 'swift' ? 15 : 13, seeds = scene === 'sweep' ? [7, 8, 9] : [7];
    for (const seed of seeds) {
    const p = await open(seconds, car, 'engine'), r = await p.evaluate(play, { seconds, scene, car, rate: RATE, seed });
    const left = floats(r.left), right = floats(r.right); let top = 0, sum = 0; for (let i = 0; i < left.length; i++) { top = Math.max(top, Math.abs(left[i]), Math.abs(right[i])); sum += left[i] ** 2; }
    const file = `${raw}/${car}-${scene}${seeds.length > 1 ? seed : ''}-${name}`; writeFileSync(`${file}.f32`, Buffer.from(left.buffer)); writeFileSync(`${file}.json`, JSON.stringify({ rate: RATE, trace: r.trace, off: r.off }));
    let k = 1; if (/pull|inside/.test(scene)) { k = Math.min(0.98 / top, SAME / ear(left, RATE, Math.round(r.off * RATE))); wav(`${out}/${car}${scene === 'pull' ? '' : '-' + scene}-${name}.wav`, [left, right], k); }
    console.log(car.padEnd(9), scene.padEnd(7), `lift-off after ${r.off.toFixed(2)} s, peak ${top.toFixed(2)}, mean ${Math.sqrt(sum / left.length).toFixed(3)}${k === 1 ? '' : `; in the file ${(20 * Math.log10(k)).toFixed(1)} dB`}`); await p.close();
    }
  }
  if (what.includes('cost')) {
    const everything = { rpm: 8000, gas: 1, speed: 70, slide: 1, rain: 1, wet: 0.4, scrape: 1, others: true, crash: true };
    for (const [scene, s] of Object.entries({ drive: { rpm: 6500, gas: 1, speed: 45 }, storm: everything, idle: { rpm: 900, gas: 0, speed: 0 } })) {
      const of = { old: { times: [], top: 0, frame: 0, over: 0 }, new: { times: [], top: 0, frame: 0, over: 0 } };
      for (let round = 0; round < 5; round++) for (const [which, page] of [['old', OLD], ['new', '/sounds.html']]) {
        const o = of[which], p = await open(6, 'porsche', '', page), r = await p.evaluate(COST, s); if (round > 0) o.times.push(r.ms); o.top = Math.max(o.top, r.top); o.frame = r.frame; o.over += r.over; await p.close(); // (the first round only warms up)
      }
      for (const [which, o] of Object.entries(of)) { o.times.sort((a, b) => a - b); console.log(scene.padEnd(6), which, `6 s of sound in ${o.times[0].toFixed(0)} ms (${o.times.map((t) => t.toFixed(0)).join('/')}): ${(6000 / o.times[0]).toFixed(0)} times faster than it plays; peak ${o.top.toFixed(2)}, over full level ${o.over}; a frame ${o.frame.toFixed(4)} ms`); }
    }
  }
  if (what.includes('crackle')) {
    // Ten cracks of each car with a pause between them, as the game would choose them, through the game's own way out.
    const p = await open(1, 'porsche'); for (const car of cars) { await p.evaluate((c) => window.__sound.wantEngine(c), car); await p.waitForFunction((c) => window.__sound.engineReady(c), car, { timeout: 60000 }); }
    await p.waitForTimeout(150);
    const r = await p.evaluate(async ({ cars, rate }) => {
      let s = 11; const random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, go = window.__sound, all = [];
      const pack = (x) => { let q = ''; const u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); for (let i = 0; i < u.length; i += 32768) q += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(q); };
      for (const car of cars) {
        const c = new OfflineAudioContext(1, Math.round(rate * 7), rate), own = go.engines.get(car)?.cracks, list = own?.length ? own : ['pop1', 'pop2', 'pop3'].map((n) => go.sounds.get(n)); let last = -1;
        for (let i = 0; i < 10; i++) { let k; if (own?.length) { do k = Math.floor(random() * list.length); while (k === last); } else { const w = random(); k = w < 0.4 ? 0 : w < 0.75 ? 1 : 2; } last = k; const q = c.createBufferSource(); q.buffer = list[k]; q.playbackRate.value = own?.length ? 0.94 + 0.12 * random() : 0.85 + 0.4 * random(); const g = c.createGain(); g.gain.value = 0.7; q.connect(g); g.connect(c.destination); q.start(0.1 + i * 0.68); }
        const b = await c.startRendering(); all.push({ car, x: pack(b.getChannelData(0)), each: list.map((b) => ({ rate: b.sampleRate, x: pack(b.getChannelData(0)) })) });
      }
      return all;
    }, { cars, rate: RATE });
    const xs = r.map((q) => floats(q.x)), n = xs.reduce((a, x) => a + x.length, 0), whole = new Float32Array(n); let at = 0; for (const x of xs) { whole.set(x, at); at += x.length; }
    wav(`${out}/crackle-${name}.wav`, [whole]); for (const q of r) q.each.forEach((c, i) => { writeFileSync(`${raw}/crack-${q.car}-${i}-${name}.f32`, Buffer.from(floats(c.x).buffer)); writeFileSync(`${raw}/crack-${q.car}-${i}-${name}.json`, JSON.stringify({ rate: c.rate })); });
    console.log('cracks written:', r.map((q) => `${q.car} ${q.each.length}`).join(', ')); await p.close();
  }
} catch (e) { console.log('ERROR', String(e).slice(0, 800)); } finally { console.log('errors:', errors.length ? errors.slice(0, 6).join('\n') : 'none'); await browser.close(); }
