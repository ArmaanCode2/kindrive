// The trial of the traffic (traffictrial.ts) as a table: levels, speeds. Only when asked for, no room server needed:
// TRIAL=traffic SEEDS=12 KM=10 LEVELS=normal,packed KMH=120,150,180 npm run bots -- tools/traffictrial.bots.ts
// TRIAL=realtraffic: with real cars (CARS). TRIAL=meet: whether anybody ever stands in anybody else.
// TRIAL=join: starting late, coming back after a crash. TRIAL=pile: somebody stops in it.
// TRIAL=cost: what looking it up costs. OTHERS: other numbers for the level FLOW (a
// full one: of its Thread, or of FULL), each set tried in turn: FLOW=busy OTHERS='over=30+5;room=10+5/cell=200'.
import { beforeAll, describe, it } from 'vitest';
import { initPhysics } from '../src/physics/physics';
import { carsInRange, FLOWS, FULL, OUR_LANE_INDEXES, setTrafficAmount, setTrafficDensityOverride, type TrafficCar, type TrafficLevel } from '../src/traffic/conveyor';
import type { CarId } from '../src/vehicle/cars';
import { closest, drive, driveCar, joinIn, perKm, pileUp, row, together, TOLD } from './traffictrial';

beforeAll(async () => { await initPhysics(); });

const env = (k: string, d: string): string => process.env[k] ?? d;
const SEEDS = Number(env('SEEDS', '12')), KM = Number(env('KM', '10'));

describe('the traffic', () => {
  it.runIf(process.env.TRIAL === 'traffic' && process.env.OTHERS === undefined)('how one gets through it', () => {
    // (skip0.28: every place on our side empty with this chance, as the benchmark has it.)
    for (const name of env('LEVELS', 'calm,light,normal,busy,packed').split(',')) for (const amount of env('AMOUNTS', 'normal').split(',') as ('normal' | 'rising' | 'light')[]) {
      const skip = name.startsWith('skip') ? Number(name.slice(4)) : null;
      setTrafficAmount(amount, skip === null ? name as TrafficLevel : 'normal'); setTrafficDensityOverride(skip);
      let there = 0; for (let s = 0; s < 20; s++) there += perKm(300 + s * 17, 120, 5000) / 20;
      for (const kmh of env('KMH', '120,150,180').split(',').map(Number)) {
        const began = performance.now(), list = Array.from({ length: SEEDS }, (_, s) => drive(1000 + s * 7919, kmh / 3.6, KM));
        process.stdout.write(`${row(`${name}/${amount} ${there.toFixed(0)} cars/km, wants ${kmh}`, together(list))} | ${((performance.now() - began) / 1000).toFixed(1)} s\n${process.env.TELL ? TOLD.splice(0).map((s) => `   ${s} |\n`).join('') : ''}`);
      }
    }
    setTrafficDensityOverride(null); setTrafficAmount('normal');
  });
  it.runIf(process.env.TRIAL === 'traffic' && process.env.OTHERS !== undefined)('how it should be', () => {
    const level = env('FLOW', 'packed') as TrafficLevel, of: object = FLOWS[level].thread ?? FLOWS[level], usual = [JSON.stringify(of), JSON.stringify(FULL)];
    for (const other of process.env.OTHERS!.split('/')) {
      Object.assign(of, JSON.parse(usual[0])); Object.assign(FULL, JSON.parse(usual[1]));
      for (const s of other.split(';').filter(Boolean)) { const [k, v] = s.split('='), n = v.split('+').map(Number); Object.assign(k in FULL ? FULL : of, { [k]: n.length > 1 ? n : n[0] }); }
      setTrafficAmount('normal', level);
      let there = 0; for (let s = 0; s < 20; s++) there += perKm(300 + s * 17, 120, 5000) / 20;
      for (const kmh of env('KMH', '120,150,180').split(',').map(Number)) process.stdout.write(`${row(`${other || 'as it is'} ${there.toFixed(0)} cars/km, wants ${kmh}`, together(Array.from({ length: SEEDS }, (_, s) => drive(1000 + s * 7919, kmh / 3.6, KM))))}\n`);
    }
    Object.assign(of, JSON.parse(usual[0])); Object.assign(FULL, JSON.parse(usual[1])); setTrafficAmount('normal');
  });
  it.runIf(process.env.TRIAL === 'realtraffic')('how a real car gets through it', () => {
    for (const level of env('LEVELS', 'normal,busy,packed').split(',') as TrafficLevel[]) for (const car of env('CARS', 'fortuner,brz').split(',') as CarId[]) for (const kmh of env('KMH', '120,150,180').split(',').map(Number)) {
      const list = Array.from({ length: SEEDS }, (_, s) => driveCar(car, 2000 + s * 7919, kmh / 3.6, KM, level, env('WEATHER', 'clear') as 'clear' | 'rain'));
      const d = together(list);
      process.stdout.write(`${level}, ${car}, ${env('WEATHER', 'clear')}, wants ${kmh} | ${d.km.toFixed(0)} km | ${d.kmh.toFixed(0)} km/h, slowest ${d.slowest.toFixed(0)} | changes/min ${d.changes.toFixed(1)} | wrecks ${d.hits}, run into from behind ${d.rear}, no way seen ${d.trapped} | brushed ${list.reduce((n, x) => n + x.touches, 0)}, crashed ${list.filter((x) => x.crashed).length} of ${SEEDS}\n${process.env.TELL ? TOLD.splice(0).map((s) => `   ${s} |\n`).join('') : ''}`);
    }
  });
  it.runIf(process.env.TRIAL === 'join')('who starts late or comes back is not run into', () => {
    for (const level of env('LEVELS', 'calm,light,normal,busy,packed').split(',') as TrafficLevel[]) for (const car of env('CARS', 'fortuner,brz').split(',') as CarId[]) for (const [stands, own] of [[10, true], [null, true], [null, false]] as const) {
      const all = Array.from({ length: SEEDS }, (_, s) => joinIn(car, 3000 + s * 7919, s % 8, level, stands, 60 + s * 5.3, 2200 + s * 210, own)), ghosts = all.map((r) => r.ghost).sort((a, b) => a - b);
      process.stdout.write(`${level}, ${car}, ${stands === null ? `back on the road at 82 km/h in ${own ? 'its own lane' : 'the lane with room'}` : `stands ${stands} s at the start`} | ${SEEDS} times | run into from behind ${all.filter((r) => r.rear).length} | wrecks made ${all.reduce((n, r) => n + r.hits, 0)} | ghost for ${ghosts[ghosts.length >> 1].toFixed(1)} s, at most ${ghosts[ghosts.length - 1].toFixed(1)}\n`);
    }
  });
  it.runIf(process.env.TRIAL === 'pile')('what becomes of somebody who stops in the middle of it', () => {
    for (const level of env('LEVELS', 'normal,busy,packed').split(',') as TrafficLevel[]) {
      const all = Array.from({ length: SEEDS }, (_, s) => pileUp(s % 2 ? 'brz' : 'fortuner', 4000 + s * 7919, level, s % 3, 25)), most = (f: (r: typeof all[number]) => number): number => Math.max(...all.map(f));
      process.stdout.write(`${level}, stands in a lane for 25 s | ${SEEDS} times | wrecks ${(all.reduce((n, r) => n + r.hits, 0) / SEEDS).toFixed(1)}, at most ${most((r) => r.hits)} | bodies at most ${most((r) => r.bodies)} | cars near by without one ${most((r) => r.missing)}\n`);
    }
  });
  it.runIf(process.env.TRIAL === 'cost')('what looking it up costs', () => {
    const list: TrafficCar[] = [];
    for (const level of Object.keys(FLOWS) as TrafficLevel[]) {
      setTrafficAmount('normal', level);
      // A minute at 150 km/h as a page on High asks: the picture, two steps of the physics, now and then who comes from behind.
      const each = new Float64Array(60 * 60), far = [0, 0, 0, 0, 0, 0], RANGES = [[80, 250], [80, 337], [200, 420], [200, 567], [200, 600], [200, 700]]; let seen = 0, most = 0, bodies = 0;
      for (let s = 1; s <= 40; s++) for (let t = 60; t < 260; t += 5) RANGES.forEach(([behind, ahead], k) => { far[k] = Math.max(far[k], carsInRange(s, t, 41.7 * t - behind, 41.7 * t + ahead, list)); });
      for (let round = 0; round < 3; round++) for (let f = 0; f < each.length; f++) {
        const t = 60 + f / 60, z = 41.7 * t, a = performance.now(), n = carsInRange(5, t, z - 200, z + 600, list);
        const m = carsInRange(5, t, z - 60, z + 120, list, OUR_LANE_INDEXES); carsInRange(5, t + 1 / 60, z - 60, z + 120, list, OUR_LANE_INDEXES);
        each[f] = performance.now() - a; seen += n; most = Math.max(most, n); bodies = Math.max(bodies, m);
      }
      each.sort();
      process.stdout.write(`${level} | cars from 200 m behind to 600 m ahead ${(seen / each.length / 3).toFixed(0)}, at most ${most} | bodies at most ${bodies} | a frame's look-ups ${(each[each.length >> 1] * 1000).toFixed(0)} us, one in a hundred ${(each[Math.floor(each.length * 0.99)] * 1000).toFixed(0)}, worst ${(each[each.length - 1] * 1000).toFixed(0)} | most cars on the picture: Low ${far[0]}, far view ${far[1]}; Mid ${far[2]}, ${far[3]}; High ${far[4]}, ${far[5]}\n`);
    }
    setTrafficAmount('normal');
  });
  it.runIf(process.env.TRIAL === 'meet')('nobody is ever in anybody else', () => {
    for (const level of Object.keys(FLOWS) as TrafficLevel[]) for (const amount of ['normal', 'rising'] as const) {
      setTrafficAmount(amount, level);
      let least = Infinity, where = ''; const began = performance.now();
      for (let s = 0; s < SEEDS; s++) { const c = closest(1 + s * 104729, KM); if (c.gap < least) { least = c.gap; where = c.where; } }
      process.stdout.write(`${level}/${amount}: ${SEEDS} runs of ${KM} km, closest ${least.toFixed(2)} m: ${where} | ${((performance.now() - began) / 1000).toFixed(1)} s\n`);
    }
    setTrafficAmount('normal');
  });
});
