// Stand-ins of friends' cars (game/bumpCars.ts) on a flat road, without a simulation around them: they keep to the friend's
// path, let go when touched and come back, and what only one page felt is made up for.
import { beforeAll, describe, expect, it } from 'vitest';
import { BUMP, BumpCars, carGap, type BumpTuning, type StandIn } from '../../src/game/bumpCars';
import type { BumpMessage } from '../../src/net/bumpMessage';
import type { CarStateRecord } from '../../src/net/contracts';
import { createRemoteCarTracker, decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/index';
import { CAR_STATE_BYTES } from '../../src/net/protocol';
import { GROUP, groups, initPhysics, PHYSICS_DT, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { halfLength, halfWidth } from '../../src/vehicle/shapes';
import { DRIVING } from '../../src/vehicle/cars';
import { PlayerCar, type DriveControls } from '../../src/vehicle/playerCar';

beforeAll(async () => {
  await initPhysics();
});

const DT = PHYSICS_DT;
const MASS = DRIVING.heavy.mass;
/** Half the length and the width of our car and of the other one. */
const SIZE = [2.2, 0.9, 2.2, 0.9] as const, HALF = [halfLength('fortuner'), halfWidth('fortuner')] as const, OURS = [...HALF, ...HALF] as const, LONG = 2 * HALF[0];

function flatWorld(): PhysicsWorld {
  const physics = new PhysicsWorld();
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(100, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
  );
  return physics;
}

type Pedals = Pick<DriveControls, 'throttle' | 'brake'>;

/** Our car driving straight on a flat road at `speed`, and the friend in slot 1. */
class Flat {
  readonly physics = flatWorld();
  readonly car: PlayerCar;
  readonly bumps: BumpCars;
  readonly friend: StandIn;
  readonly tracker = createRemoteCarTracker();
  readonly notes: BumpMessage[] = [];
  /** Run time, ms; well past the first seconds. */
  ms = 10_000;
  /** Height of a car that stands on its wheels. */
  readonly rest: number;
  private tick = 0;
  private readonly frame = new DataView(new ArrayBuffer(CAR_STATE_BYTES));

  constructor(readonly speed: number, tuning: BumpTuning = BUMP) {
    this.car = new PlayerCar(this.physics, { x: 0, y: 0.6, z: -900 });
    this.car.setCar('fortuner'); // (both weigh the same)
    this.car.setBumps(true);
    this.bumps = new BumpCars(this.physics, tuning);
    this.friend = this.bumps.friends[1];
    Object.assign(this.friend.friend, { inRun: true, direct: true, car: 'fortuner', tracker: this.tracker });
    for (let i = 0; i < 60; i++) {
      this.car.prePhysics({ throttle: 0, brake: 0, steer: 0, handbrake: true }, DT);
      this.physics.step();
      this.car.postPhysics();
    }
    this.rest = this.car.currPos.y;
    this.car.body.setLinvel({ x: 0, y: 0, z: speed }, true);
    this.car.syncWheels();
  }

  /** The friend's page says so (through the real frame): where it was at run time `runMs`, and how it moved. */
  hear(runMs: number, over: Partial<CarStateRecord>): void {
    const s: CarStateRecord = { ...newCarStateRecord(), playerId: 1, tick: ++this.tick, runMs, py: this.rest, ...over }, out = newCarStateRecord();
    encodeCarState(s, this.frame);
    expect(decodeCarState(this.frame, out)).toBe(true);
    this.tracker.push(out);
  }

  /** One physics step; the car holds its speed, or does what the pedals say. */
  step(pedals?: Pedals): void {
    this.ms += 1000 * DT;
    const throttle = this.speed > 1 ? Math.min(1, Math.max(0, 0.15 + 0.3 * (this.speed - this.car.speed))) : 0;
    this.car.prePhysics({ throttle, brake: 0, steer: 0, handbrake: this.speed <= 1, ...pedals }, DT);
    this.bumps.preStep(this.car, this.ms, DT, true);
    this.physics.step();
    this.car.postPhysics();
    this.bumps.postStep(this.ms);
    for (let i = 0; i < this.bumps.noteCount; i++) this.notes.push({ ...this.bumps.notes[i] });
  }

  get v(): { x: number; y: number; z: number } { return this.car.body.linvel(); }

  /** Room between our car and the stand-in, m. */
  get room(): number {
    const a = this.car.currPos, b = this.friend.curr;
    return carGap(b.x - a.x, b.z - a.z, 0, 1, 0, 1, ...OURS);
  }
}

/** The friend comes from behind, `faster` than us, until our page feels it. Its page goes on as told by `after`. */
function hitFromBehind(speed: number, faster: number, tuning: BumpTuning = BUMP): { w: Flat; startZ: number; startMs: number } {
  const w = new Flat(speed, tuning), startMs = w.ms, startZ = w.car.currPos.z - LONG - 0.4 * faster;
  for (let k = 0; k < 60 && w.friend.touches === 0; k++) {
    if (k % 3 === 0) w.hear(Math.round(w.ms), { pz: startZ + (speed + faster) * (Math.round(w.ms) - startMs) / 1000, vz: speed + faster, throttle: 0.3 });
    w.step();
  }
  expect(w.friend.touches).toBe(1);
  return { w, startZ, startMs };
}

describe('a stand-in nobody touches', () => {
  it('stays within 5 cm of the friend, also when it swings from side to side', () => {
    const w = new Flat(40), from = w.ms, z0 = w.car.currPos.z + 12;
    const at = (ms: number) => { // 1.5 m to each side in 6 s: a quick change of lanes
      const t = (ms - from) / 1000, s = 2 * Math.PI / 6;
      return { px: 6 + 1.5 * Math.sin(s * t), vx: 1.5 * s * Math.cos(s * t), pz: z0 + 40 * t, vz: 40, throttle: 0.35 };
    };
    const late: { due: number; ms: number }[] = [];
    let worst = 0, seen = 0;
    for (let k = 0; k < 360; k++) {
      if (k % 3 === 0) late.push({ due: w.ms + 50, ms: Math.round(w.ms) });
      while (late.length > 0 && late[0].due <= w.ms) { const s = late.shift()!; w.hear(s.ms, at(s.ms)); }
      w.step();
      if (!w.friend.solid || k < 30) continue;
      const p = w.friend.curr, real = at(w.ms);
      worst = Math.max(worst, Math.hypot(p.x - real.px, p.z - real.pz), Math.abs(p.y - w.rest));
      seen++;
    }
    expect(seen).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.05);
    expect(w.friend.touches).toBe(0);
    expect(w.friend.mode).toBe('following');
    w.physics.dispose();
  });

  it('passes our car with 10 cm between them and never touches it', () => {
    const w = new Flat(30), from = w.ms, z0 = w.car.currPos.z - 15;
    let least = Infinity;
    for (let k = 0; k < 300; k++) {
      const ms = Math.round(w.ms) - 50;
      if (k % 3 === 0) w.hear(ms, { px: 2 * HALF[1] + 0.1, pz: z0 + 36 * (ms - from) / 1000, vz: 36, throttle: 0.3 });
      w.step();
      if (w.friend.solid) least = Math.min(least, w.room);
    }
    expect(w.friend.curr.z).toBeGreaterThan(w.car.currPos.z + 5); // it did pass
    expect(least).toBeGreaterThan(0.05);
    expect(least).toBeLessThan(0.15);
    expect(w.friend.touches).toBe(0);
    expect(Math.abs(w.v.x)).toBeLessThan(0.02);
    expect(w.notes).toEqual([]);
    w.physics.dispose();
  });

  it('is not made inside our car: it waits until the two are apart', () => {
    const w = new Flat(0), z = w.car.currPos.z;
    let waited = 0, metAt = Number.NaN;
    for (let k = 0; k < 120; k++) {
      const left = 0.5 + k * 0.02;
      w.hear(Math.round(w.ms), { px: left, vx: 1.2, pz: z });
      w.step();
      if (w.friend.mode === 'waiting') waited++;
      else if (Number.isNaN(metAt)) metAt = left;
    }
    expect(waited).toBeGreaterThan(30);
    expect(metAt).toBeGreaterThan(1.8);
    expect(w.friend.solid).toBe(true);
    expect(w.friend.touches).toBe(0);
    expect(Math.hypot(w.v.x, w.v.z)).toBeLessThan(0.05);
    w.physics.dispose();
  });
});

describe('a stand-in that hits our car', () => {
  it('shares its speed as two cars do, and rolls on whatever older news say', () => {
    const { w, startZ, startMs } = hitFromBehind(25, 8), touched = w.friend.touchMs;
    expect(w.friend.mode).toBe('free');
    for (let k = 0; k < 6; k++) {
      const ms = Math.round(touched) - 40 + 5 * k; // from before the touch: full speed, through our car
      w.hear(ms, { pz: startZ + 33 * (ms - startMs) / 1000, vz: 33 });
      w.step();
      expect(w.friend.mode).toBe('free');
    }
    // Two cars of the same weight, no bounce: both at 29 m/s.
    expect(w.v.z).toBeGreaterThan(28);
    expect(w.v.z).toBeLessThan(30);
    expect(w.friend.body.linvel().z).toBeGreaterThan(28);
    expect(w.friend.body.linvel().z).toBeLessThan(30);
    expect(w.room).toBeGreaterThan(-0.05);
    w.physics.dispose();
  });

  it('comes back to the friend once news from after the touch are here', () => {
    const { w } = hitFromBehind(25, 8), touched = Math.round(w.friend.touchMs), z = w.friend.curr.z;
    // On its own page the friend was slowed the same, and brakes a little; it is half a metre further back than here.
    const real = (ms: number) => { const t = (ms - touched) / 1000; return { pz: z - 0.5 + 28.5 * t - t * t, vz: 28.5 - 2 * t, brake: 0.1 }; };
    let returned = Number.NaN, jump = 0, before = w.friend.curr.z;
    for (let k = 0; k < 60; k++) {
      const ms = Math.round(w.ms) - 60;
      if (k % 3 === 0 && ms > touched + 34) w.hear(ms, real(ms));
      const v = w.friend.body.linvel().z;
      w.step();
      if (Number.isNaN(returned) && w.friend.mode !== 'free') returned = w.ms - touched;
      jump = Math.max(jump, Math.abs(w.friend.curr.z - before - 0.5 * (v + w.friend.body.linvel().z) * DT));
      before = w.friend.curr.z;
    }
    expect(returned).toBeGreaterThan(90);
    expect(returned).toBeLessThan(170);
    expect(w.friend.mode).toBe('following');
    expect(Math.abs(w.friend.curr.z - real(w.ms).pz)).toBeLessThan(0.08);
    expect(jump).toBeLessThan(0.2);
    expect(w.friend.touches).toBe(1);
    w.physics.dispose();
  });

  it('is pulled back after 0.3 s even without news', () => {
    const { w } = hitFromBehind(25, 5), touched = w.friend.touchMs;
    while (w.ms - touched < BUMP.waitMs - 20) {
      w.step();
      expect(w.friend.mode).toBe('free');
    }
    for (let k = 0; k < 4 && w.friend.mode === 'free'; k++) w.step(); // (coming back, the cars may touch again)
    expect(w.friend.mode).not.toBe('free');
    w.physics.dispose();
  });

  it('pushes no harder than a car while it leans on ours', () => {
    // Its page has it come over until it is half a metre inside our car, and stay there.
    const w = new Flat(30), from = w.ms;
    let hardest = 0, fastest = 0;
    for (let k = 0; k < 300; k++) {
      const ms = Math.round(w.ms) - 50, t = (ms - from) / 1000, left = Math.max(1.3, 2.4 - 0.8 * t);
      if (k % 3 === 0) w.hear(ms, { px: left, vx: left > 1.3 ? -0.8 : 0, pz: w.car.currPos.z - w.v.z * 0.05, vz: w.v.z });
      const x = w.v.x;
      w.step();
      hardest = Math.max(hardest, Math.abs(w.v.x - x));
      fastest = Math.max(fastest, Math.abs(w.v.x));
    }
    expect(w.friend.touches).toBeGreaterThan(0);
    expect(hardest).toBeLessThan(0.6); // the first touch, at 0.8 m/s, gives each half of it
    expect(fastest).toBeLessThan(2);
    expect(w.room).toBeGreaterThan(-0.05);
    w.physics.dispose();
  });
});

describe('bumper to bumper on the brakes', () => {
  interface Moment { ours: number; z: number; v: number }

  /** Two real cars on one road, the friend's `ahead` of ours: what a stand-in has to come up to. From step 12 on they press these pedals. */
  function real(speed: number, ahead: number, ours: Pedals, friend: Pedals, steps: number): Moment[] {
    const physics = flatWorld(), a = new PlayerCar(physics, { x: 0, y: 0.6, z: -900 }), b = new PlayerCar(physics, { x: 0, y: 0.6, z: -900 + ahead });
    for (const car of [a, b]) { car.setCar('fortuner'); car.chassis.setCollisionGroups(groups(GROUP.CAR, GROUP.WORLD | GROUP.CAR)); }
    const step = (pa: Partial<DriveControls>, pb: Partial<DriveControls>) => {
      a.prePhysics({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...pa }, DT);
      b.prePhysics({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...pb }, DT);
      physics.step();
      a.postPhysics();
      b.postPhysics();
    };
    for (let i = 0; i < 60; i++) step({ handbrake: true }, { handbrake: true });
    for (const car of [a, b]) {
      car.body.setLinvel({ x: 0, y: 0, z: speed }, true);
      car.syncWheels();
    }
    const z0 = a.currPos.z, all: Moment[] = [];
    for (let k = 0; k <= steps; k++) {
      all.push({ ours: a.speed, z: b.currPos.z - z0, v: b.speed });
      step(k < 12 ? {} : ours, k < 12 ? {} : friend);
    }
    physics.dispose();
    return all;
  }

  const roll: Pedals = { throttle: 0, brake: 0 }, stop: Pedals = { throttle: 0, brake: 1 };
  it.each([
    ['the friend brakes in front of us', 28, LONG + 0.05, roll, stop], ['the friend brakes in front of us', 50, LONG + 0.05, roll, stop],
    ['we brake, and the friend rolls into us', 28, -LONG - 0.05, stop, roll], ['we brake, and the friend rolls into us', 50, -LONG - 0.05, stop, roll],
    ['both brake', 28, -LONG - 0.05, stop, stop], ['both brake', 50, -LONG - 0.05, stop, stop],
  ] as const)('%s, from %i m/s: our car is slowed as by a real one', (_what, speed, ahead, ours, friend) => {
    const steps = 84, truth = real(speed, ahead, ours, friend, steps), w = new Flat(speed, { ...BUMP, room: 0 }), z0 = w.car.currPos.z, start = w.ms; // (they start 5 cm apart)
    let off = 0, away = 0;
    for (let k = 0; k < steps; k++) {
      const sent = k - 3; // 50 ms on the way, one state every 50 ms
      if (sent >= 0 && sent % 3 === 0) w.hear(Math.round(start + sent * 1000 * DT), { pz: z0 + truth[sent].z, vz: truth[sent].v, ...(sent <= 12 ? roll : friend) });
      w.step(k < 12 ? roll : ours);
      off = Math.max(off, Math.abs(w.v.z - truth[k + 1].ours));
      if (w.friend.solid) away = Math.max(away, Math.abs(w.friend.curr.z - z0 - truth[k + 1].z));
    }
    console.log(`${_what} from ${speed} m/s: speed off by ${off.toFixed(2)} m/s at most, the friend by ${away.toFixed(2)} m`);
    expect(w.friend.touches).toBeGreaterThan(0);
    expect(off).toBeLessThan(1.5);
    expect(away).toBeLessThan(0.6);
    w.physics.dispose();
  });
});

/** A friend half a metre beside us (or `behind`) who tells us of a touch `ago` ms ago, `times` over; `over`: with this in the message. */
function told(jx: number, ago: number, { touchedToo = false, behind = 0, times = 1, over = {} }: { touchedToo?: boolean; behind?: number; times?: number; over?: Partial<BumpMessage> } = {}): { w: Flat; most: number; later: number; high: number } {
  const w = new Flat(25);
  const z = w.car.currPos.z, from = w.ms;
  const step = () => { w.hear(Math.round(w.ms), { px: behind > 0 ? 0 : -2.3, pz: z - behind + 25 * (w.ms - from) / 1000, vz: 25 }); w.step(); };
  for (let k = 0; k < 30; k++) step();
  expect(w.friend.solid).toBe(true);
  if (touchedToo) { w.friend.log[0] = w.ms - ago - 60; w.friend.log[1] = w.ms - ago - 40; }
  const y = w.car.currPos.y;
  for (let i = 0; i < times; i++) w.bumps.hear(1, { t: 'bump', car: 0, runMs: Math.round(w.ms - ago), jx, jy: 0, jz: 0, px: 0, py: -0.1, pz: 0.1, ...over });
  let most = 0, later = Number.NaN, high = 0;
  const start = w.ms;
  for (let k = 0; k < 20; k++) {
    step();
    most = Math.max(most, Math.abs(w.v.x));
    high = Math.max(high, w.car.currPos.y - y);
    if (Number.isNaN(later) && Math.abs(w.v.x) > 0.1) later = w.ms - start;
  }
  return { w, most, later, high };
}

describe('a touch only one page saw', () => {
  it('is told with the push the friend should have felt', () => {
    const { w } = hitFromBehind(25, 8), before = 25;
    for (let k = 0; k < 12; k++) w.step();
    expect(w.notes).toHaveLength(1);
    const n = w.notes[0];
    expect(n.car).toBe(1);
    expect(n.runMs).toBe(Math.round(w.friend.touchMs));
    // It lost what we got.
    expect(n.jz).toBeLessThan(-0.8 * MASS * 4);
    expect(n.jz).toBeGreaterThan(-1.2 * MASS * 4);
    expect(-n.jz / MASS).toBeCloseTo(w.v.z - before, 0);
    expect(Math.abs(n.px)).toBeLessThan(0.3);
    w.physics.dispose();
  });

  it('gives our car the push it missed, a little later and over a few steps', () => {
    const { w, most, later } = told(1.2 * MASS, 100);
    expect(w.bumps.notesUsed).toBe(1);
    expect(most).toBeGreaterThan(0.7); // (the tyres hold against it at once)
    expect(most).toBeLessThan(1.25);
    expect(later).toBeGreaterThanOrEqual(BUMP.noteWaitMs - 100 - 1);
    w.physics.dispose();
  });

  it('never gives more than a nudge', () => {
    const { w, most } = told(15 * MASS, 200);
    expect(most).toBeGreaterThan(2);
    expect(most).toBeLessThan(BUMP.noteMost + 0.05);
    w.physics.dispose();
  });

  it('is nothing new when our page felt it too, and nothing any more when it is long ago', () => {
    for (const [ago, too] of [[200, true], [900, false]] as const) {
      const { w, most } = told(1.2 * MASS, ago, { touchedToo: too });
      expect(w.bumps.notesUsed).toBe(0);
      expect(most).toBeLessThan(0.02);
      w.physics.dispose();
    }
  });
});

describe('a page that makes up touches', () => {
  it('moves nobody from afar', () => {
    const { w, most } = told(1.2 * MASS, 200, { behind: 10 });
    expect(w.bumps.notesUsed).toBe(0);
    expect(most).toBeLessThan(0.02);
    w.physics.dispose();
  });

  it('lifts and rolls nobody', () => {
    const { w, high } = told(0.5 * MASS, 200, { over: { jy: 15 * MASS, py: 1.5, pz: 3 } });
    expect(high).toBeLessThan(0.05);
    const q = w.car.body.rotation();
    expect(1 - 2 * (q.x * q.x + q.z * q.z)).toBeGreaterThan(0.995);
    w.physics.dispose();
  });

  it('gives one nudge, however often it says so', () => {
    const { w, most } = told(3 * MASS, 200, { times: 8 });
    expect(most).toBeGreaterThan(2);
    expect(most).toBeLessThan(BUMP.noteMost + 0.4); // (and what comes back in the time)
    w.physics.dispose();
  });
});

describe('room between two cars', () => {
  it('is what one would measure', () => {
    expect(carGap(0, 10, 0, 1, 0, 1, ...SIZE)).toBeCloseTo(10 - 4.4, 9); // bumper to bumper
    expect(carGap(1.9, 0, 0, 1, 0, 1, ...SIZE)).toBeCloseTo(0.1, 9); // side to side
    expect(carGap(1.5, 1, 0, 1, 0, 1, ...SIZE)).toBeCloseTo(-0.3, 9); // 0.3 m inside
    expect(carGap(0, 5, 0, 1, 1, 0, ...SIZE)).toBeCloseTo(5 - 2.2 - 0.9, 9); // one stands across
    const s = Math.SQRT1_2;
    expect(carGap(4, 0, 0, 1, s, s, ...SIZE)).toBeCloseTo(4 - 0.9 - (2.2 + 0.9) * s, 9);
    expect(carGap(-3, 2, s, s, 0, 1, ...SIZE)).toBeCloseTo(carGap(3, -2, 0, 1, s, s, ...SIZE), 9); // whoever asks
  });
});

describe('Pass the Bomb: what the room is told of a touch', () => {
  type Said = { car: number; ms: number; push: number; at: number };
  /** The friend comes from behind, `faster` than us, and a quarter of a second goes by after the touch (later it is pulled about by old news). */
  function touched(faster: number, tells = true, change: (w: Flat, k: number) => void = () => {}): { w: Flat; said: Said[] } {
    const w = new Flat(25), said: Said[] = [], startMs = w.ms, startZ = w.car.currPos.z - LONG - 0.4 * faster;
    w.bumps.tellsHits = tells;
    for (let k = 0, after = 0; k < 90 && after < 14; k++) {
      if (w.friend.touches > 0) after++;
      if (k % 3 === 0 && w.friend.touches === 0) w.hear(Math.round(w.ms), { pz: startZ + (25 + faster) * (Math.round(w.ms) - startMs) / 1000, vz: 25 + faster, throttle: 0.3 });
      change(w, k);
      w.step();
      for (let i = 0; i < w.bumps.hitCount; i++) said.push({ ...w.bumps.hits[i], at: w.ms });
    }
    return { w, said };
  }

  it('a hard one at once, once, with the time it began and how hard it was', () => {
    const { w, said } = touched(6);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ car: 1, ms: expect.any(Number) });
    expect(said[0].push).toBeGreaterThanOrEqual(1);
    expect(said[0].push).toBeLessThan(4); // (both weigh the same: each takes half)
    expect(said[0].at - said[0].ms).toBeLessThan(70);
    w.physics.dispose();
  });

  it('a soft one when it is summed up; one that nobody would feel is no news', () => {
    const { w, said } = touched(1.2);
    expect(said).toHaveLength(1);
    expect(said[0].push).toBeGreaterThanOrEqual(BUMP.noteFrom);
    expect(said[0].push).toBeLessThan(1);
    expect(said[0].at - said[0].ms).toBeGreaterThan(80);
    expect(said[0].at - said[0].ms).toBeLessThan(130);
    w.physics.dispose();
    const light = touched(0.4);
    for (const s of light.said) expect(s.push).toBeGreaterThanOrEqual(BUMP.noteFrom);
    light.w.physics.dispose();
  });

  it('a soft one that is over before that (they are out of the run) is told then, with its own push', () => {
    let since = -1;
    const { w, said } = touched(1.2, true, (x, k) => { if (since < 0 && x.friend.touches > 0) since = k; if (since >= 0 && k >= since + 2) x.friend.friend.inRun = false; });
    expect(said).toHaveLength(1);
    expect(said[0].push).toBeGreaterThanOrEqual(BUMP.noteFrom);
    expect(said[0].at - said[0].ms).toBeLessThan(80);
    w.physics.dispose();
  });

  it('nothing at all in the other modes', () => {
    const { w, said } = touched(6, false);
    expect(w.friend.touches).toBeGreaterThan(0);
    expect([said, w.friend.hitX, w.friend.hitZ, w.friend.hit]).toEqual([[], 0, 0, 'done']);
    w.physics.dispose();
  });

  it('the pair of a pass drives through each other; after it the friend is solid only where there is room, and nobody is thrown', () => {
    const w = new Flat(25), z = w.car.currPos.z, from = w.ms, f = w.friend;
    // It leans on our bumper, then sits half inside our car, then goes on past it.
    const gap = (t: number): number => (t < 500 ? -LONG - 0.05 : t < 2500 ? -LONG + 2 : -LONG + 2 + 0.006 * (t - 2500));
    let passedAt = Number.NaN, inside = 0, least = Infinity;
    for (let k = 0; k < 360; k++) {
      const t = w.ms - from;
      if (k % 3 === 0) w.hear(Math.round(w.ms), { pz: z + 25 * t / 1000 + gap(t), vz: t < 2500 ? 25 : 31, throttle: 0.3 });
      f.friend.through = t >= 500 && t < 2000;
      w.step();
      if (f.friend.through) expect(f.solid).toBe(false);
      if (t >= 2000 && !f.solid) { inside++; expect(Math.abs(w.v.z - 25)).toBeLessThan(1); }
      if (t >= 2000 && f.solid && Number.isNaN(passedAt)) { passedAt = t; least = w.room; }
    }
    expect(inside).toBeGreaterThan(30);
    expect(passedAt).toBeGreaterThan(2500);
    expect(least).toBeGreaterThan(0);
    expect(w.notes.length).toBeLessThan(3);
    w.physics.dispose();
  });
});
