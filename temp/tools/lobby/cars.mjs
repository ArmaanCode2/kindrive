// The cars on show in the lobby with real friends (sockets): the picture beside the panel. node temp/tools/lobby/cars.mjs <folder> <name>; N="1 3 7"
import { launch, page, create, friend, shot, errors } from './kit.mjs';
const [out, name] = process.argv.slice(2), counts = (process.env.N ?? '1 3 7').split(' ').map(Number), sizes = (process.env.SIZES ?? '1024x640 1280x720 1920x1080').split(' ').map((s) => s.split('x').map(Number));
const NAMES = ['Ben', 'Cem', 'Dana', 'Émilie', 'Finn', 'Gül', 'Hiro'], CARS = ['fortuner', 'swift', 'porsche', 'm8', 'scorpio', 'brz', 'swift'], LOOKS = ['jett', 'neon', 'iso', 'sage', 'gekko', 'jett', 'iso'];
const b = await launch(); const friends = [];
try {
  const p = await page(b, 1280, 720); const code = await create(p, 'Ann', `?tier=${process.env.TIER ?? 'low'}&sky=clear-day`, false); console.log('room', code);
  if (process.env.MODE) await p.evaluate((m) => { const s = [...document.querySelectorAll('[data-act=mode]')].find((e) => e.closest('.lobby')); s.value = m; s.dispatchEvent(new Event('change')); }, process.env.MODE);
  if (process.env.SIDE) await p.evaluate(async (v) => { (await import('/src/render/cameras.ts')).ROW.side = v; }, Number(process.env.SIDE));
  for (const n of counts) {
    while (friends.length < n) { const i = friends.length; friends.push(await friend(code, NAMES[i], { t: 'car', car: CARS[i] }, { t: 'look', look: LOOKS[i] }, ...(i % 2 ? [{ t: 'ready', ready: true }] : []))); }
    await p.waitForFunction((n) => __app.currentSession.state.room.players.length === n + 1, n);
    for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(Number(process.env.WAIT ?? 3500)); await shot(p, `${out}/${name}-${n + 1}-${w}.jpg`); }
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log([...new Set(errors)].slice(0, 6).join('\n') || 'no errors'); for (const f of friends) f.ws.close(); await b.close(); process.exit(0); }
