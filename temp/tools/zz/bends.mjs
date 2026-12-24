// How tight the bends of 400 roads are in the first 5 km, and what the guide says to them. No game is drawn: only two small modules are read.
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = 'http://127.0.0.1:5343', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:5343/')).ok && (await fetch('http://127.0.0.1:8847/api/status')).status < 500) break; } catch {} await new Promise((r) => setTimeout(r, 2000)); } // (until my page server and my room server are up)
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true });
try {
  const p = await browser.newPage(); p.setDefaultTimeout(120000); await p.goto(base + '/robots.txt').catch(() => {});
  console.log(await p.evaluate(async () => {
    const { Road } = await import('/src/world/road.ts'), { RoadNotes, noteText } = await import('/src/game/roadNotes.ts'), notes = new RoadNotes();
    const cuts = [200, 220, 245, 300, 340, 450, 640, 1000, 1600], share = cuts.map(() => 0), roads = cuts.map(() => 0); let n = 0; const said = {}, tight = {}; let R = 400, bends = 0, noStraight = 0, looks = 0;
    for (let seed = 1; seed <= R; seed++) { const r = new Road(seed * 7919), had = cuts.map(() => 0); for (let z = 20; z < 5020; z += 10) { const rad = 1 / Math.max(1e-9, Math.abs(r.lateralBend(z)) / Math.pow(1 + r.lateralSlope(z) ** 2, 1.5)); n++; cuts.forEach((c, i) => { if (rad < c) { share[i]++; had[i] = 1; } }); }
      had.forEach((h, i) => (roads[i] += h)); let was = ''; for (let z = 20; z < 5020; z += 14) { notes.look(r, z, 5020); looks++; const f = notes.list[0]; if (notes.count === 0) { noStraight++; was = ''; continue; } if (f.at < 20 && f.at >= 0 && f.kind !== 'gate') { const t = noteText(f); if (t !== was && f.at < 15) { bends++; said[t] = (said[t] ?? 0) + 1; if (/Sharp/.test(t)) { const b = f.radius < 245 ? '<245' : f.radius < 300 ? '<300' : f.radius < 340 ? '<340' : '<450'; tight[b] = (tight[b] ?? 0) + 1; } was = t; } } } }
    return JSON.stringify({ shareOfRoad: cuts.map((c, i) => `R<${c}: ${(100 * share[i] / n).toFixed(1)} % of the way, on ${(100 * roads[i] / R).toFixed(0)} % of the roads`), saidPerRoad: Object.fromEntries(Object.entries(said).map(([k, v]) => [k, (v / R).toFixed(2)])), sharpOnes: Object.fromEntries(Object.entries(tight).map(([k, v]) => [k, (v / R).toFixed(2)])), nothingToSay: (100 * noStraight / looks).toFixed(1) + ' %' }, null, 1);
  }));
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 500)); } finally { await browser.close(); }
