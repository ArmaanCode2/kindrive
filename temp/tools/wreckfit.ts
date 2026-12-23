// How wrecks really come to rest, against the ones other players see (ghostWreck.ts), for player cars and for hit traffic.
// 1. measure, one process for a few roads: ROADS=5,11 OUT=w1.json P6=wreckfit npx vitest run --config temp/tools/p6car.config.ts
// 2. fit friction and drag on some roads, check on the others: FIT=w1.json,w2.json P6=wreckfit npx vitest run --config temp/tools/p6car.config.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import type { BodyState } from '../../src/net/protocol';
import { initPhysics } from '../../src/physics/physics';
import { crashWreckStart, ghostWreckPose, newBodyState, trafficRestHeight, WRECK_SLIDE } from '../../src/render/ghostWreck';
import { CAR_IDS } from '../../src/vehicle/cars';
import { Road } from '../../src/world/road';

const TIMES = [1, 2, 3, 4, 6];
interface Row { road: number; kind: 'rail' | 'traffic' | 'hit'; model: number; start: BodyState; at: [number, number][] }
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

async function measure(roads: number[], out: string): Promise<void> {
  await initPhysics();
  const rows: Row[] = [];
  for (const road of roads) {
    const sim = new Simulation(road);
    for (let s = 0; s < Number(process.env.RUNS ?? 16); s++) {
      sim.restartRun(100 + s * 13, s % 4, CAR_IDS[s % CAR_IDS.length]);
      const straight = s % 2 === 1, steer = straight ? 0 : (((s * 7) % 11) - 5) / 8;
      let crash: Row | null = null, after = 0;
      const hits: { row: Row; id: number; born: number }[] = [];
      for (let i = 0; i < 60 * 45 && after < 60 * 6 + 1; i++) {
        sim.step(crash ? idle : { ...idle, throttle: 1, steer: i > 60 * (3 + (s % 9)) ? steer : 0 });
        const n = sim.snapshot, origin = sim.worldZ() - n.carCurr.z;
        for (let h = 0; h < n.newHitCount; h++) {
          const w = [...Array(n.wreckCount).keys()].map((k) => n.wrecks[k]).find((k) => k.id === n.newHits[h].id);
          hits.push({ id: n.newHits[h].id, born: i, row: { road, kind: 'hit', model: w?.model ?? 1, start: { ...n.newHits[h].state }, at: [] } });
        }
        for (const h of hits) {
          if (h.row.at.length >= TIMES.length || i !== h.born + 60 * TIMES[h.row.at.length]) continue;
          for (let k = 0; k < n.wreckCount; k++) if (n.wrecks[k].id === h.id) { h.row.at.push([n.wrecks[k].curr.x, n.wrecks[k].curr.z + origin]); break; }
        }
        if (!crash && n.crash) {
          const c = { ...n.crash, after: { ...n.crash.after } };
          crash = { road, kind: n.newHitCount > 0 || hits.some((h) => i - h.born < 20) ? 'traffic' : 'rail', model: -1, start: crashWreckStart(c, newBodyState(), c.after), at: [] };
          rows.push(crash);
        } else if (crash) {
          after++;
          if (crash.at.length < TIMES.length && after === 60 * TIMES[crash.at.length]) crash.at.push([n.carCurr.x, sim.worldZ()]);
        }
      }
      for (const h of hits) if (h.row.at.length === TIMES.length) rows.push(h.row);
    }
    sim.dispose();
  }
  writeFileSync(out, JSON.stringify(rows.filter((r) => r.at.length === TIMES.length)));
  process.stdout.write(`roads ${roads.join(', ')}: ${rows.length} wrecks\n`);
}

const at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? Number.NaN;
function fit(files: string[]): void {
  const rows: Row[] = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8'))), roads = new Map<number, Road>(), out = newBodyState();
  const road = (n: number) => roads.get(n) ?? roads.set(n, new Road(n)).get(n)!;
  const errors = (some: Row[], k: number): number[] => some.map((r) => { const w = road(r.road); ghostWreckPose(r.start, TIMES[k], (z) => w.elevation(z), out, r.model < 0 ? undefined : trafficRestHeight(r.model), (z) => w.lateral(z), r.model); return Math.hypot(out.px - r.at[k][0], out.pz - r.at[k][1]); });
  const line = (some: Row[]) => TIMES.map((t, k) => { const e = errors(some, k); return `${t} s ${at(e, 0.5).toFixed(1)}/${at(e, 0.9).toFixed(1)}`; }).join('  ');
  const all = [...new Set(rows.map((r) => r.road))].sort((a, b) => a - b), learn = new Set(all.filter((_, i) => i % 2 === 0));
  for (const [name, which, pick] of [['player', WRECK_SLIDE.player, (r: Row) => r.model < 0], ['traffic', WRECK_SLIDE.traffic, (r: Row) => r.model >= 0]] as const) {
    const mine = rows.filter(pick), a = mine.filter((r) => learn.has(r.road)), b = mine.filter((r) => !learn.has(r.road));
    process.stdout.write(`\n${name}: ${mine.length} wrecks (${a.length} to learn from, ${b.length} to check). Off by, median/worst tenth:\n  now (${which.friction}, ${which.drag}), check: ${line(b)}\n`);
    const speed = mine.map((r) => Math.hypot(r.start.vx, r.start.vz)); process.stdout.write(`  start speed m/s: ${[0.1, 0.5, 0.9].map((q) => at(speed, q).toFixed(1)).join(' / ')}\n`);
    const tried: [number, number, number][] = [];
    for (let f = 1; f <= 16; f += 0.5) for (const d of [0.02, 0.05, 0.1, 0.2, 0.3, 0.45, 0.6]) {
      which.friction = f; which.drag = d;
      let sum = 0; for (const k of [1, 2, 4]) { const e = errors(a, k); sum += at(e, 0.5) + 0.35 * at(e, 0.9); }
      tried.push([sum, f, d]);
    }
    tried.sort((x, y) => x[0] - y[0]);
    for (const [sum, f, d] of tried.slice(0, 4)) { which.friction = f; which.drag = d; process.stdout.write(`  friction ${f} drag ${d} (${sum.toFixed(1)}), check: ${line(b)}\n`); }
    [, which.friction, which.drag] = tried[0];
    for (const kind of ['rail', 'traffic', 'hit'] as const) { const k = mine.filter((r) => r.kind === kind); if (k.length) process.stdout.write(`  best, all ${kind} (${k.length}): ${line(k)}\n`); }
    const far = mine.map((r) => { const e = errors([r], 4)[0]; return { e, r }; }).sort((x, y) => y.e - x.e).slice(0, 5);
    for (const { e, r } of far) { ghostWreckPose(r.start, 6, null, out, undefined, (z) => road(r.road).lateral(z), r.model); process.stdout.write(`    worst: ${e.toFixed(1)} m, ${r.kind}, start ${Math.hypot(r.start.vx, r.start.vz).toFixed(1)} m/s up ${r.start.vy.toFixed(1)} spin ${r.start.wy.toFixed(1)}, really ${(r.at[4][1] - r.start.pz).toFixed(1)} m along, drawn ${(out.pz - r.start.pz).toFixed(1)}\n`); }
  }
}

it('wrecks', async () => {
  if (process.env.FIT) fit(process.env.FIT.split(',')); else await measure((process.env.ROADS ?? '5').split(',').map(Number), process.env.OUT ?? 'wrecks.json');
}, 600_000);
