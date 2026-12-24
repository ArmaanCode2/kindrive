// How long the parts of a frame take that need no graphics card: npx vitest run --config temp/bench/frameparts.config.ts
// (tables on the console). Every number is milliseconds of one processor core.
import * as THREE from 'three';
import { it } from 'vitest';
import { Simulation } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import type { PhysicsWorld } from '../../src/physics/physics';
import { TIERS } from '../../src/render/quality';
import { carsInRange, DENSEST_SKIP, setTrafficDensityOverride, type TrafficCar } from '../../src/traffic/conveyor';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ChunkManager } from '../../src/world/chunks';
import { Road } from '../../src/world/road';
import { loadCar, steps, showCar } from '../../src/render/playerModels';
import { cabinSteps } from '../../src/render/cabinKit';
import { loadPerson, personShapes, type PersonLevel } from '../../src/render/people';
import { LOOK_IDS } from '../../src/game/characters';

const at = (l: number[], k: number): number => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0;
const line = (name: string, l: number[]): string => `${name.padEnd(46)} n ${String(l.length).padStart(5)}  mean ${(l.reduce((a, b) => a + b, 0) / Math.max(1, l.length)).toFixed(3).padStart(7)}  median ${at(l, 0.5).toFixed(3).padStart(7)}  p99 ${at(l, 0.99).toFixed(3).padStart(7)}  most ${Math.max(0, ...l).toFixed(3).padStart(7)}`;
/** Times every call of a method, without what other timed methods inside it take. */
function clock(): { wrap(o: object, f: string, name: string): void; times: Map<string, number[]> } {
  const times = new Map<string, number[]>(), inside: number[] = [];
  return { times, wrap(o, f, name) {
    const any = o as Record<string, (...a: unknown[]) => unknown>, was = any[f], list: number[] = []; times.set(name, list);
    any[f] = function (this: unknown, ...a: unknown[]) { const t = performance.now(); inside.push(0); try { return was.apply(this, a); } finally { const all = performance.now() - t, within = inside.pop()!; list.push(all - within); if (inside.length) inside[inside.length - 1] += all; } };
  } };
}

it('chunks of the road', () => {
  for (const name of ['low', 'mid', 'high'] as const) {
    const tier = TIERS[name], scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial(), physics = { localZ: (z: number) => z } as unknown as PhysicsWorld;
    const m = new ChunkManager(new Road(9), physics, scene, mat(), mat(), mat(), mat(), mat(), mat(), tier.shadowMapSize > 0);
    m.setPlants(tier.plants); m.setNearDetail(name !== 'low'); m.setAhead(tier.drawDistance);
    for (let z = 0; z < 1500; z += 5) m.update(z); // (warm)
    const c = clock(); for (const f of ['writeGround', 'writeProps', 'writeHouses', 'writePlants', 'packPlants', 'hideProps']) c.wrap(m, f, f);
    const all: number[] = []; for (let z = 1500; z < 9000; z += 0.8) { const t = performance.now(); m.update(z); all.push(performance.now() - t); }
    console.log(`== road of ${name}\n${line('update, every frame', all)}\n${line('update, frames over 0.5', all.filter((x) => x > 0.5))}\n${[...c.times].map(([k, l]) => line(k, l)).join('\n')}`);
  }
});

it('physics', async () => {
  await initPhysics();
  for (const dense of [false, true]) {
    setTrafficDensityOverride(dense ? DENSEST_SKIP : null);
    const sim = new Simulation(9); sim.restartRun(3, 0); sim.coast(true);
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, analog: true }, drive = (n: number, out: number[] | null): void => { for (let i = 0; i < n; i++) { if (i % 30 === 0) { const z = sim.worldZ(), s = sim.snapshot; if (Math.abs(sim.road.offsetAt(s.carCurr.x, z) + 8.8) > 1) { sim.putOnRoad(z, -8.8, s.speed); } } const t = performance.now(); sim.step(input); out?.push(performance.now() - t); sim.takeShift(); } };
    drive(1200, null);
    const c = clock(), any = sim as unknown as Record<string, object>;
    c.wrap(any.colliders, 'update', 'road colliders'); c.wrap(sim.traffic, 'preStep', 'traffic before the step'); c.wrap(sim.traffic, 'postStep', 'traffic after the step'); c.wrap(sim.physics, 'step', 'Rapier'); c.wrap(sim.car, 'prePhysics', 'car'); c.wrap(sim, 'fillSnapshot', 'snapshot'); c.wrap(sim, 'detect', 'crash detector'); c.wrap(sim, 'updateGhost', 'ghost');
    const all: number[] = []; drive(6000, all);
    console.log(`== physics ${dense ? 'densest' : 'normal'}, ${sim.traffic.activeCount()} bodies\n${line('step', all)}\n${[...c.times].map(([k, l]) => line(k, l)).join('\n')}`);
  }
  setTrafficDensityOverride(null);
});

it('traffic look-ups', () => {
  setTrafficDensityOverride(DENSEST_SKIP);
  const cars: TrafficCar[] = [];
  for (const [name, from, to] of [['drawing Low', -80, 250], ['drawing Mid', -200, 420], ['drawing High', -200, 600], ['physics', -60, 120]] as const) {
    const l: number[] = []; let n = 0; for (let i = 0; i < 4000; i++) { const t = performance.now(); n = carsInRange(77, 60 + i / 60, 3000 + i * 0.7 + from, 3000 + i * 0.7 + to, cars); l.push(performance.now() - t); }
    console.log(line(`${name}, ${n} cars`, l.slice(1000)));
  }
  setTrafficDensityOverride(null);
});

it('a car or a character arrives', async () => {
  for (const level of [2, 1, 0] as const) for (const id of CAR_IDS) {
    const t0 = performance.now(); await loadCar(id, level); const load = performance.now() - t0; if (level === 2) showCar(id);
    const l: number[] = []; for (const s of [...steps(id, level), ...cabinSteps(id, level)]) { const t = performance.now(); s(); l.push(performance.now() - t); }
    console.log(`${id.padEnd(9)} level ${level}: load ${load.toFixed(0)}, steps ${l.map((x) => x.toFixed(1)).join(' ')}`);
  }
  for (const look of LOOK_IDS) { if (look === 'driver') continue; await loadPerson(look); console.log(look, [0, 1, 2].map((l) => { const t = performance.now(); personShapes(look, l as PersonLevel); return (performance.now() - t).toFixed(1); }).join(' ')); }
});
