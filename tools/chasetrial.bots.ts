// The trial of the police chase (chasetrial.ts), over police cars, clocks, traffic and how well both sides drive. Only when asked for, a
// share of it per process:
// (TRIAL=cars: how the two cars drive, dry and in a storm.)
// TRIAL=chase PART=0 PARTS=4 npm run bots -- tools/chasetrial.bots.ts   (no room server needed). RIDES: chases for each. ONLY: parts of the names (or =whole ones), with ; between them. WHO: alike, good runners, good police.
import { beforeAll, describe, it } from 'vitest';
import { CATCH_MS } from '../src/game/chase';
import { smoothSteer } from '../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../src/physics/physics';
import type { TrafficLevel } from '../src/traffic/conveyor';
import { POLICE_MORE } from '../src/vehicle/cars';
import { PlayerCar } from '../src/vehicle/playerCar';
import { conditionsAt, newConditions, wetGrip } from '../src/world/conditions';
import { chase, closing, type Game, type Rules, type Skills } from './chasetrial';

beforeAll(async () => { await initPhysics(); });
const wanted = (process.env.ONLY ?? '').split(';');
const PART = Number(process.env.PART ?? 0), PARTS = Number(process.env.PARTS ?? 1), RIDES = Number(process.env.RIDES ?? 12);
const DRIVERS = (process.env.DRIVERS ?? '2,3,5,8').split(',').map(Number), LEVELS = (process.env.LEVELS ?? 'normal,packed').split(',') as TrafficLevel[];

const NOW: Rules = { top: POLICE_MORE.top, power: POLICE_MORE.engine, grip: POLICE_MORE.grip, catchMs: CATCH_MS, crash: 'back', backS: 3.5, slip: true };
/** Until 2026-12-25, what has been tried then, and what is in the game. */
const RULES: [string, Rules][] = ([
  ['before', { top: 1.05, power: 1.05, grip: 1, catchMs: 8000, crash: 'joins', backS: 4.5, keepMs: 0, within: 30, gapMs: 1000, far: 400, near: 200 }],
  ['now', NOW],
  // A runner who crashes on purpose at 6 s, and then stays behind the police or drives on: under which rule is that no way out?
  ['now, dodge', { ...NOW, dodgeMs: 6000 }],
  ['now, dodge and on', { ...NOW, dodgeMs: 6000, hideS: 0 }],
  ['keep 40, dodge', { ...NOW, keepMs: 40_000, dodgeMs: 6000 }],
  ['runs out, dodge', { ...NOW, runsOut: true, dodgeMs: 6000 }],
  ['turns', { ...NOW, turnsM: 30 }],
  ['turns, dodge', { ...NOW, turnsM: 30, dodgeMs: 6000 }],
  ['turns, dodge and on', { ...NOW, turnsM: 30, dodgeMs: 6000, hideS: 0 }],
  // (In the game: whoever was right behind them comes back with them.)
  ['with', { ...NOW, together: true }],
  ['with, dodge', { ...NOW, together: true, dodgeMs: 6000 }],
  ['with, dodge and on', { ...NOW, together: true, dodgeMs: 6000, hideS: 0 }],
  ['with 12, dodge', { ...NOW, together: true, withM: 12, dodgeMs: 6000 }],
  ['with, dodge at 3', { ...NOW, together: true, dodgeMs: 3000, hideS: 0 }],
  ['jump 7, dodge', { ...NOW, jumpMs: 7000, dodgeMs: 6000 }],
  ['12 30', { ...NOW, top: 1.12, power: 1.3, grip: 1 }],
  ['18 50', { ...NOW, top: 1.18, power: 1.5 }],
  ['now, 6 s', { ...NOW, catchMs: 6000 }],
  ['now, open road rules', { ...NOW, within: 30, gapMs: 1000, far: 400, near: 200 }],
  ['now, head 5', { ...NOW, headS: 5 }],
] as [string, Rules][]).filter(([name]) => wanted.some((w) => (w.startsWith('=') ? name === w.slice(1) : name.includes(w))));
const SKILLS: [string, Skills][] = [['alike', { runners: 0.6, police: 0.6 }], ['good runners', { runners: 0.95, police: 0.4 }], ['good police', { runners: 0.4, police: 0.95 }]].filter(([who]) => (process.env.WHO ?? String(who)).includes(String(who))) as [string, Skills][];

const middle = (list: number[]): string => { const l = list.filter((x) => x === x).sort((a, b) => a - b); return l.length ? `${l[l.length >> 1].toFixed(0)} (${l.length} of ${list.length})` : `- (0 of ${list.length})`; };

describe('police chase', () => {
  it.runIf(process.env.TRIAL === 'chase')('how long a gap of 300 m lasts', () => {
    for (const [name, rules] of RULES) for (const level of ['calm', ...LEVELS] as TrafficLevel[]) {
      const all: number[] = [];
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) all.push(closing(500 + 17 * i, rules, 0.7, level));
      process.stdout.write(`CLOSING ${name} | ${level} | seconds ${middle(all)} | ${all.map((x) => x.toFixed(0)).join(' ')}\n`);
    }
  });
  it.runIf(process.env.TRIAL === 'cars')('how the two cars drive, beside the sports car, with the keyboard', () => {
    const storm = conditionsAt(1, { weather: 'storm', time: 'day' }, 60, newConditions()), DT = 1 / 60;
    for (const [name, tune] of [['runner', 'runner'], ['police', 'police'], ['sports car', 'own']] as const) for (const wet of [false, true]) {
      const said: string[] = [], drive = (kmh: number, run: (keys: (throttle: number, brake: number, to: number, seconds: number, each?: () => boolean | void) => void, car: PlayerCar, most: () => number) => string): void => {
        const physics = new PhysicsWorld(); physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
        const car = new PlayerCar(physics, { x: 0, y: 0.6, z: -8000 }, { x: 0, y: 0, z: 0, w: 1 }); car.setCar('brz', tune); let steer = 0, slide = 0;
        const keys = (throttle: number, brake: number, to: number, seconds: number, each?: () => boolean | void): void => { for (let i = 0; i < seconds * 60; i++) {
          steer = smoothSteer(steer, to, DT, car.speed); car.roadGrip = wet ? wetGrip(storm, car.speed) : 1; car.prePhysics({ throttle, brake, steer, handbrake: false }, DT); physics.step(); car.postPhysics();
          const v = car.body.linvel(), q = car.body.rotation(), a = Math.atan2(v.x, v.z) - Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); if (car.speed > 3) slide = Math.max(slide, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
          if (each?.()) return;
        } };
        keys(0, 0, 0, 1); if (kmh > 0) { car.body.setLinvel({ x: 0, y: 0, z: kmh / 3.6 }, true); car.syncWheels(); keys(0.6, 0, 0, 0.3); }
        slide = 0; said.push(run(keys, car, () => (slide * 180) / Math.PI)); physics.dispose();
      };
      drive(0, (keys, car) => { let s = 0, a = 0, b = 0; keys(1, 0, 0, 55, () => { s += DT; if (!a && car.speed >= 100 / 3.6) a = s; if (!b && car.speed >= 200 / 3.6) b = s; }); return `0 to 100 ${a.toFixed(1)} s, to 200 ${b.toFixed(1)} s, top ${(car.speed * 3.6).toFixed(0)} km/h, off the line ${Math.abs(car.body.translation().x).toFixed(2)} m`; });
      drive(101, (keys, car) => { keys(0, 1, 0, 1, () => car.speed * 3.6 <= 100); const z = car.body.translation().z; keys(0, 1, 0, 9, () => car.speed < 0.3); return `100 to 0 in ${(car.body.translation().z - z).toFixed(0)} m`; });
      drive(0, (keys, _car, most) => { keys(1, 0, 1, 0.4); keys(1, 0, -1, 0.4); keys(1, 0, 0, 3); return `start with a swerve: slides ${most().toFixed(1)} degrees`; });
      for (const kmh of [130, 180, 220]) drive(kmh, (keys, car, most) => { const x = car.body.translation().x; keys(1, 0, 1, 0.5); keys(1, 0, -1, 0.5); keys(1, 0, 0, 1.5); return `lane change at ${kmh}: ${(car.body.translation().x - x).toFixed(1)} m, ${most().toFixed(1)} degrees`; });
      for (const kmh of [40, 80, 120, 200]) drive(kmh, (keys, _car, most) => { keys(1, 0, 1, 4); return `full lock and pedal at ${kmh}: ${most().toFixed(1)} degrees`; });
      process.stdout.write(`CAR ${name} | ${wet ? 'storm' : 'dry'} | ${said.join(' | ')}\n`);
    }
  });
  it.runIf(process.env.TRIAL === 'chase')('how chases end', () => {
    for (const [name, rules] of RULES) for (const level of LEVELS) for (const drivers of DRIVERS) for (const [who, skills] of SKILLS) {
      const games: Game[] = [], sum = (of: keyof Game): number => games.reduce((s, g) => s + g[of], 0);
      for (let i = 0; i < RIDES; i++) if (i % PARTS === PART) games.push(chase(1000 + 13 * i, drivers, rules, skills, level));
      process.stdout.write(`TRIAL ${name} | ${level} | ${drivers} drivers | ${who} | chases ${games.length} | won by runners ${sum('won')} | runners ${sum('runners')} | away ${sum('away')} | caught ${sum('caught')} | crashed ${sum('crashed')} | police crashed ${sum('policeCrashed')} | seconds ${sum('seconds').toFixed(0)} | clocks ${sum('clocks')} | slipped ${sum('slipped')} | first ${games.map((g) => g.first.toFixed(0)).join(' ')}\n`);
    }
  });
});
