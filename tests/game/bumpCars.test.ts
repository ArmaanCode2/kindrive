// Stand-ins of friends' cars (game/bumpCars.ts) on a flat road, without a simulation around them: they keep to the friend's
// path, let go when touched and come back, and what only one page felt is made up for.
import { beforeAll, describe, expect, it } from 'vitest';
import { BUMP, BumpCars, carGap, type BumpTuning, type StandIn } from '../../src/game/bumpCars';
import type { BumpMessage } from '../../src/net/bumpMessage';
import type { CarStateRecord } from '../../src/net/contracts';
import { createRemoteCarTracker, decodeCarState, encodeCarState, newCarStateRecord } from '../../src/net/index';
import { CAR_STATE_BYTES } from '../../src/net/protocol';
import { GROUP, groups, initPhysics, PHYSICS_DT, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CARS } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';

beforeAll(async () => {
  await initPhysics();
});

const DT = PHYSICS_DT;
const MASS = CARS.sedan.mass;

/** Our car driving straight on a flat road at `speed`, and the friend in slot 1. */
class Flat {
  readonly physics = new PhysicsWorld();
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
    this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.5, 2000).setTranslation(0, -0.5, 0).setFriction(1).setCollisionGroups(groups(GROUP.WORLD, 0xffff)),
    );
    this.car = new PlayerCar(this.physics, { x: 0, y: 0.6, z: -900 });
    this.car.setBumps(true);
    this.bumps = new BumpCars(this.physics, tuning);
    this.friend = this.bumps.friends[1];
    Object.assign(this.friend.friend, { inRun: true, direct: true, car: 'sedan', tracker: this.tracker });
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

  /** One physics step; the car holds its speed. */
  step(on = true): void {
    this.ms += 1000 * DT;
    const throttle = this.speed > 1 ? Math.min(1, Math.max(0, 0.15 + 0.3 * (this.speed - this.car.speed))) : 0;
    this.car.prePhysics({ throttle, brake: 0, steer: 0, handbrake: this.speed <= 1 }, DT);
    this.bumps.preStep(this.car, this.ms, DT, on);
    this.physics.step();
    this.car.postPhysics();
    this.bumps.postStep(this.ms);
    for (let i = 0; i < this.bumps.noteCount; i++) this.notes.push({ ...this.bumps.notes[i] });
  }

  get v(): { x: number; y: number; z: number } { return this.car.body.linvel(); }

  /** Room between our car and the stand-in, m. */
  get room(): number {
    const a = this.car.currPos, b = this.friend.curr;
    return carGap(b.x - a.x, b.z - a.z, 0, 1, 0, 1);
  }
}

/** The friend comes from behind, `faster` than us, until our page feels it. Its page goes on as told by `after`. */
function hitFromBehind(speed: number, faster: number, tuning: BumpTuning = BUMP): { w: Flat; startZ: number; startMs: number } {
  const w = new Flat(speed, tuning), startMs = w.ms, startZ = w.car.currPos.z - 4.4 - 0.4 * faster;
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
      return { px: 6 + 1.5 * Math.sin(s * t), vx: 1.5 * s * Math.cos(s * t), pz: z0 + 40 * t, vz: 40 };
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
      if (k % 3 === 0) w.hear(ms, { px: 1.9, pz: z0 + 36 * (ms - from) / 1000, vz: 36 });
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
    for (let k = 0; k < 4; k++) w.step();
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

  /** A friend 10 m behind who tells us of a touch `ago` ms ago. */
  function told(jx: number, ago: number, touchedToo = false): { w: Flat; most: number; later: number } {
    const w = new Flat(25);
    const z = w.car.currPos.z, from = w.ms;
    const step = () => { w.hear(Math.round(w.ms), { pz: z - 10 + 25 * (w.ms - from) / 1000, vz: 25 }); w.step(); };
    for (let k = 0; k < 30; k++) step();
    expect(w.friend.solid).toBe(true);
    if (touchedToo) { w.friend.log[0] = w.ms - ago - 60; w.friend.log[1] = w.ms - ago - 40; }
    w.bumps.hear(1, { t: 'bump', car: 0, runMs: Math.round(w.ms - ago), jx, jy: 0, jz: 0, px: 0, py: -0.1, pz: 0.1 });
    let most = 0, later = Number.NaN;
    const start = w.ms;
    for (let k = 0; k < 20; k++) {
      step();
      most = Math.max(most, Math.abs(w.v.x));
      if (Number.isNaN(later) && Math.abs(w.v.x) > 0.1) later = w.ms - start;
    }
    return { w, most, later };
  }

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
      const { w, most } = told(1.2 * MASS, ago, too);
      expect(w.bumps.notesUsed).toBe(0);
      expect(most).toBeLessThan(0.02);
      w.physics.dispose();
    }
  });
});

describe('room between two cars', () => {
  it('is what one would measure', () => {
    expect(carGap(0, 10, 0, 1, 0, 1)).toBeCloseTo(10 - 4.4, 9); // bumper to bumper
    expect(carGap(1.9, 0, 0, 1, 0, 1)).toBeCloseTo(0.1, 9); // side to side
    expect(carGap(1.5, 1, 0, 1, 0, 1)).toBeCloseTo(-0.3, 9); // 0.3 m inside
    expect(carGap(0, 5, 0, 1, 1, 0)).toBeCloseTo(5 - 2.2 - 0.9, 9); // one stands across
    const s = Math.SQRT1_2;
    expect(carGap(4, 0, 0, 1, s, s)).toBeCloseTo(4 - 0.9 - (2.2 + 0.9) * s, 9);
    expect(carGap(-3, 2, s, s, 0, 1)).toBeCloseTo(carGap(3, -2, 0, 1, s, s), 9); // whoever asks
  });
});
