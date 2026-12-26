// The cars against the targets of their category, driven with the keyboard on a flat dry road.
import { beforeAll, describe, expect, it } from 'vitest';
import { smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, carNamed, CARS, DRIVING, type CarId, type Category, type Tune } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';
import { halfLength } from '../../src/vehicle/shapes';
import { conditionsAt, newConditions, wetGrip } from '../../src/world/conditions';

const DT = 1 / 60, KMH = 3.6;
beforeAll(async () => { await initPhysics(); });

interface Keys { throttle?: number; brake?: number; steer?: number; handbrake?: boolean }
class Track {
  readonly physics = new PhysicsWorld();
  readonly car: PlayerCar;
  private steer = 0;
  constructor(id: CarId = 'fortuner', assists = true, slope = 0) {
    const q = { x: -Math.sin(slope / 2), y: 0, z: 0, w: Math.cos(slope / 2) };
    this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 0.5, 9000).setTranslation(0, -0.5 / Math.cos(slope), 0).setRotation(q)
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
    this.car = new PlayerCar(this.physics, { x: 0, y: 0.6, z: 0 }, q);
    this.car.setCar(id);
    if (!assists) Object.assign(this.car.assists, { abs: false, traction: false, stability: false, steering: false });
    this.keys({}, 1);
  }
  keys(k: Keys, seconds: number, each?: () => boolean | void): void {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      this.steer = smoothSteer(this.steer, k.steer ?? 0, DT, this.car.speed);
      this.car.prePhysics({ throttle: k.throttle ?? 0, brake: k.brake ?? 0, steer: this.steer, handbrake: k.handbrake ?? false }, DT);
      this.physics.step();
      this.car.postPhysics();
      if (each?.()) return;
    }
  }
  /** Rolling at this speed, wheels and gear with it. */
  at(kmh: number): this {
    this.car.body.setLinvel({ x: 0, y: 0, z: kmh / KMH }, true);
    this.car.syncWheels();
    this.keys({ throttle: 0.6 }, 0.3);
    return this;
  }
  get v() { return this.car.body.linvel(); }
  get x() { return this.car.body.translation().x; }
  get z() { return this.car.body.translation().z; }
  get yaw() { const q = this.car.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); }
  /** Between where it points and where it goes, rad. */
  get slide() { const a = Math.atan2(this.v.x, this.v.z) - this.yaw; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); }
  done(): void { this.physics.dispose(); }
}

const TARGETS: Record<Category, { to100: [number, number]; top: [number, number]; stop: [number, number]; side: [number, number] }> = {
  hatchback: { to100: [5.2, 6.6], top: [195, 210], stop: [28, 37], side: [1, 1.25] },
  heavy: { to100: [6, 7.6], top: [192, 206], stop: [29, 38], side: [0.95, 1.25] },
  sports: { to100: [2.8, 3.6], top: [260, 275], stop: [24, 32], side: [1.15, 1.5] },
};
const between = (x: number, [lo, hi]: [number, number]) => { expect(x).toBeGreaterThanOrEqual(lo); expect(x).toBeLessThanOrEqual(hi); };

describe.each(CAR_IDS)('the %s meets its targets', (id) => {
  it('0-100 km/h and top speed', () => {
    const t = new Track(id);
    let s = 0, to100 = 0;
    t.keys({ throttle: 1 }, 55, () => { s += DT; if (!to100 && t.car.speed * KMH >= 100) to100 = s; });
    between(to100, TARGETS[CARS[id].category].to100);
    between(t.car.speed * KMH, TARGETS[CARS[id].category].top);
    t.done();
  });

  it('100-0 km/h, straight, and it stays stopped', () => {
    const t = new Track(id).at(101);
    t.keys({ brake: 1 }, 1, () => t.car.speed * KMH <= 100);
    const z = t.z;
    t.keys({ brake: 1 }, 8, () => t.car.speed < 0.3);
    between(t.z - z, TARGETS[CARS[id].category].stop);
    expect(Math.abs(t.x)).toBeLessThan(0.3);
    t.keys({}, 2);
    expect(Math.abs(t.car.speed)).toBeLessThan(0.02);
    t.done();
  });

  it('sideways grip at 100 km/h', () => {
    const t = new Track(id).at(100);
    let g = 0, n = 0;
    t.keys({ throttle: 0.5, steer: 1 }, 1);
    let p = t.v, px = p.x, pz = p.z;
    t.keys({ throttle: 0.5, steer: 1 }, 1.5, () => { p = t.v; g += Math.abs((p.x - px) * p.z - (p.z - pz) * p.x) / Math.hypot(p.x, p.z) / DT / 9.81; n++; px = p.x; pz = p.z; });
    between(g / n, TARGETS[CARS[id].category].side);
    t.done();
  });

  // (Hatchback and heavy car top out at 200 km/h.)
  it.each(CARS[id].category === 'sports' ? [130, 150, 180, 200] : [130, 150, 180])('a keyboard lane change at %i km/h ends straight, one or two lanes over', (kmh) => {
    const t = new Track(id).at(kmh);
    const x = t.x;
    let slide = 0, turned = 0;
    const each = () => { slide = Math.max(slide, t.slide); turned = Math.max(turned, Math.abs(t.yaw)); };
    t.keys({ throttle: 0.6, steer: 1 }, 0.5, each);
    t.keys({ throttle: 0.6, steer: -1 }, 0.5, each);
    t.keys({ throttle: 0.6 }, 1.2, each);
    expect(t.x - x).toBeGreaterThan(2.5);
    expect(t.x - x).toBeLessThan(7.2);
    expect(Math.abs(t.yaw)).toBeLessThan(0.05);
    expect(slide).toBeLessThan(0.12);
    expect(turned).toBeLessThan(0.23);
    t.done();
  });

  it('answers the key fast enough to weave: one lane sideways within a second at 130 km/h', () => {
    const t = new Track(id).at(130);
    const x = t.x;
    let s = 0;
    t.keys({ throttle: 0.6, steer: 1 }, 2, () => { s += DT; return t.x - x > 3.6; });
    expect(s).toBeLessThan(1);
    t.done();
  });

  it.each([60, 100, 150, 185])('full steering held at %i km/h, on and off the throttle: it slides wide, it does not spin', (kmh) => {
    for (const throttle of [1, 0]) {
      const t = new Track(id).at(kmh);
      let slide = 0;
      t.keys({ throttle, steer: 1 }, 4, () => { slide = Math.max(slide, t.slide); });
      expect(slide).toBeLessThan(0.23);
      t.done();
    }
  });

  it('braking hard in a bend stays on course with the assists', () => {
    const t = new Track(id).at(130);
    let slide = 0;
    t.keys({ throttle: 0.5, steer: 0.6 }, 1);
    t.keys({ brake: 1, steer: 0.6 }, 2, () => { slide = Math.max(slide, t.slide); });
    expect(slide).toBeLessThan(0.25);
    t.done();
  });

  it('the handbrake swings the tail out and the car can be caught again', () => {
    const t = new Track(id).at(80);
    let slide = 0;
    t.keys({ steer: 1, handbrake: true }, 0.8, () => { slide = Math.max(slide, t.slide); });
    expect(slide).toBeGreaterThan(0.35);
    t.keys({ throttle: 0.4 }, 2.5);
    expect(t.car.speed).toBeGreaterThan(5);
    expect(t.slide).toBeLessThan(0.15);
    t.done();
  });
});

it('a car stored by name: only the ones there are', () => {
  expect(carNamed('brz')).toBe('brz');
  for (const name of ['truck', '', '__proto__', null, undefined]) expect(carNamed(name)).toBeUndefined();
});

describe('the nose follows the key', () => {
  it.each(CAR_IDS)('%s: at once, without swinging far past the bend it settles into, and straight again as soon as the key is up', (id) => {
    for (const kmh of CARS[id].category === 'hatchback' ? [60, 100, 150] : [60, 100, 150, 200]) { // (200 is all a hatchback has)
      const t = new Track(id).at(kmh), yaw: number[] = [];
      t.keys({ throttle: 0.6, steer: 1 }, 1.2, () => { yaw.push(t.car.body.angvel().y); });
      const steady = yaw.slice(50, 70).reduce((a, b) => a + b) / 20;
      expect(yaw.findIndex((y) => y > 0.5 * steady) / 60, `${kmh}: half of it`).toBeLessThan(0.12);
      expect(Math.max(...yaw) / steady, `${kmh}: too far`).toBeLessThan(kmh < 150 ? 1.3 : 1.2); // (it was 1.6, then 1.34 at 200 km/h: the car twitched)
      t.keys({ throttle: 0.6 }, 0.25);
      expect(Math.abs(t.car.body.angvel().y), `${kmh}: straight again`).toBeLessThan(0.12 * steady);
      t.done();
    }
  });
  it.each(CAR_IDS)('%s: in the slipstream it gains speed faster, and has a higher top speed', (id) => {
    const after = (draft: number, from: number, seconds: number) => { const t = new Track(id).at(from); t.car.draft = draft; t.keys({ throttle: 1 }, seconds); const v = t.car.speed * KMH; t.done(); return v; };
    expect(after(1, 170, 3) - after(0, 170, 3)).toBeGreaterThan(3);
    expect(after(1, 190, 25) - after(0, 190, 25)).toBeGreaterThan(10);
  });
  it('a tap moves the car a little, a held key a lot', () => {
    const side = (held: number) => { const t = new Track('fortuner').at(130), x = t.x; t.keys({ throttle: 0.6, steer: 1 }, held); t.keys({ throttle: 0.6 }, 1 - held); const by = t.x - x; t.done(); return by; };
    expect(side(0.08)).toBeGreaterThan(0.2); expect(side(0.08)).toBeLessThan(1.4); expect(side(0.4)).toBeGreaterThan(3 * side(0.08));
  });
});

describe('assists off', () => {
  it('the same lane change at 150 km/h can throw the car into a slide', () => {
    const t = new Track('fortuner', false).at(150);
    let slide = 0;
    const each = () => { slide = Math.max(slide, t.slide); };
    t.keys({ throttle: 0.6, steer: 1 }, 0.5, each);
    t.keys({ throttle: 0.6, steer: -1 }, 0.5, each);
    t.keys({ throttle: 0.6 }, 1.5, each);
    expect(slide).toBeGreaterThan(0.2);
    t.done();
  });

  it('the sports car swings its tail out under full throttle in a bend; the assists hold it', () => {
    const slide = (assists: boolean) => {
      const t = new Track('brz', assists).at(60);
      let most = 0;
      t.keys({ throttle: 0.3, steer: 1 }, 0.6);
      t.keys({ throttle: 1, steer: 1 }, 2, () => { most = Math.max(most, t.slide); });
      t.done();
      return most;
    };
    expect(slide(false)).toBeGreaterThan(0.3);
    expect(slide(true)).toBeLessThan(0.15);
  });

  it('without ABS a full pedal locks the wheels: longer, and no steering', () => {
    const stop = (abs: boolean, steer: number) => {
      const t = new Track('fortuner').at(100);
      t.car.assists.abs = abs;
      const z = t.z;
      let locked = 0;
      t.keys({ brake: 1, steer }, 8, () => { if (t.car.speed > 10 && t.car.wheels[0].omega === 0) locked++; return t.car.speed < 0.3; });
      const out = { length: t.z - z, side: t.x, locked };
      t.done();
      return out;
    };
    expect(stop(true, 0).locked).toBe(0);
    expect(stop(false, 0).locked).toBeGreaterThan(30);
    expect(stop(false, 0).length).toBeGreaterThan(stop(true, 0).length + 4);
    expect(Math.abs(stop(false, 1).side)).toBeLessThan(0.5 * Math.abs(stop(true, 1).side));
  });

  it('without traction control the sports car spins its wheels when starting off', () => {
    const spin = (traction: boolean) => {
      const t = new Track('brz');
      t.car.assists.traction = traction;
      let most = 0;
      t.keys({ throttle: 1 }, 1.5, () => { most = Math.max(most, t.car.wheels[2].omega * 0.34 - t.car.speed); });
      t.done();
      return most;
    };
    expect(spin(true)).toBeLessThan(1.5);
    expect(spin(false)).toBeGreaterThan(3);
  });
});

describe('aids switched while driving', () => {
  it.each(CAR_IDS)('%s, off and on again at 130 km/h: no jolt on the throttle, on the brake or in a bend', (id) => {
    for (const keys of [{ throttle: 1 }, { brake: 0.5 }, { throttle: 0.5, steer: 0.4 }, { throttle: 0.5, steer: 1 }]) {
      const t = new Track(id).at(130);
      t.keys(keys, 0.5);
      for (const on of [false, true]) {
        Object.assign(t.car.assists, { abs: on, traction: on, stability: on, steering: on });
        let v = t.v, x = v.x, z = v.z, most = 0;
        t.keys(keys, 0.7, () => { v = t.v; most = Math.max(most, Math.hypot(v.x - x, v.z - z) * 60); x = v.x; z = v.z; });
        expect(most).toBeLessThan(1.6 * 9.81); // (no more than the tyres can do)
      }
      t.done();
    }
  });
});

describe('a car out of control', () => {
  /** Going this way over the road, pointing along +Z. */
  const sliding = (t: Track, side: number, ahead: number, turning = 0) => {
    t.car.body.setLinvel({ x: side, y: 0, z: ahead }, true);
    t.car.body.setAngvel({ x: 0, y: turning, z: 0 }, true);
    t.car.syncWheels();
  };

  it('the steering help never turns the wheels past their stop, and lets go smoothly as the car stops', () => {
    for (const ahead of [12, 6, 3.5]) for (const side of [15, -15]) {
      const t = new Track();
      t.car.assists.stability = false;
      sliding(t, side, ahead);
      t.keys({}, DT);
      let last = t.car.steerAngle, jump = 0;
      t.keys({}, 3, () => {
        expect(Math.abs(t.car.steerAngle)).toBeLessThanOrEqual((35 * Math.PI) / 180 + 1e-9);
        jump = Math.max(jump, Math.abs(t.car.steerAngle - last));
        last = t.car.steerAngle;
      });
      expect(jump).toBeLessThan(0.15);
      t.done();
    }
  });

  it('S brakes while the car slides sideways at speed; it reverses only once it is slow', () => {
    const t = new Track('fortuner', false);
    sliding(t, 30, 0.5);
    let reversed = false;
    t.keys({ brake: 1 }, 1, () => { reversed ||= t.car.drivetrain.gear < 0; });
    expect(reversed).toBe(false);
    t.keys({ brake: 1 }, 6);
    expect(t.car.speed).toBeLessThan(-3);
    t.done();
  });

  it('by hand: sideways at speed it keeps its gear, so it can drive on when it is straight again', () => {
    const t = new Track('fortuner', false);
    t.car.drivetrain.manual = true;
    t.at(140);
    const gear = t.car.drivetrain.gear;
    expect(gear).toBeGreaterThan(2);
    t.car.body.setLinvel({ x: 38, y: 0, z: 0.2 }, true); // (sideways from one moment to the next)
    t.keys({}, 0.2);
    expect(t.car.drivetrain.gear).toBe(gear);
    t.done();
  });

  it.each(CAR_IDS)('%s at rest with only two wheels on the road: it does not shake', (id) => {
    for (const end of [1, -1]) {
      const t = new Track(id);
      // The other end lies on a smooth block, like a nose on a barrier: on its last 12 cm, so that the wheels behind it hang. (On 20 cm the wheels of the shortest car stand on it.)
      t.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3, 0.2, 0.4).setTranslation(0, 0.55, end * Math.min(2, halfLength(id) + 0.28)).setFriction(0).setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
      const a = -end * 0.25;
      t.car.body.setTranslation({ x: 0, y: 1.1, z: 0 }, true);
      t.car.body.setRotation({ x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) }, true);
      t.keys({}, 3);
      expect(t.car.wheels.filter((w) => w.load > 0)).toHaveLength(2);
      t.car.body.setLinvel({ x: 0.1, y: 0, z: 0 }, true);
      t.keys({}, 0.5);
      let most = 0;
      t.keys({}, 1, () => { most = Math.max(most, Math.abs(t.v.x)); });
      expect(most).toBeLessThan(0.005);
      t.done();
    }
  });
});

describe('the ground rules', () => {
  it.each(CAR_IDS)('%s: a small push sideways or along dies out within a second, with hardly a swing back', (id) => {
    for (const [x, z] of [[0.3, 0], [0, 0.3], [0.2, -0.2]]) {
      const t = new Track(id);
      t.keys({}, 2);
      t.car.body.setLinvel({ x, y: 0, z }, true);
      let back = 0;
      t.keys({}, 1, () => { back = Math.max(back, -Math.sign(x) * t.v.x, -Math.sign(z) * t.v.z); });
      expect(back).toBeLessThan(0.05);
      expect(Math.hypot(t.v.x, t.v.z)).toBeLessThan(0.005);
      t.done();
    }
  });

  it('the suspension\'s own grip is off: on perfect ice nothing slows a car that slides sideways', () => {
    const t = new Track();
    t.car.roadGrip = 0;
    t.car.body.setLinvel({ x: 10, y: 0, z: 0 }, true);
    t.keys({}, 1);
    expect(t.v.x).toBeGreaterThan(9.5); // (the air takes a little)
    t.done();
  });

  it('a wet road (less grip) lengthens the way to a stop', () => {
    const stop = (grip: number) => { const t = new Track().at(100); t.car.roadGrip = grip; const z = t.z; t.keys({ brake: 1 }, 12, () => t.car.speed < 0.3); const d = t.z - z; t.done(); return d; };
    expect(stop(0.6)).toBeGreaterThan(1.4 * stop(1));
  });

  it.each([3, 8])('stands still on a %i degree slope for a minute, no pedal touched', (deg) => {
    const t = new Track('fortuner', true, (deg * Math.PI) / 180);
    t.keys({}, 2);
    const z = t.z, x = t.x;
    let v = 0;
    t.keys({}, 60, () => { v = Math.max(v, Math.abs(t.car.speed)); });
    expect(Math.hypot(t.z - z, t.x - x)).toBeLessThan(0.1);
    expect(v).toBeLessThan(0.01);
    t.done();
  });

  it.each(CAR_IDS)('%s stands still across and aslant on an 8 degree slope', (id) => {
    const slope = (8 * Math.PI) / 180, s = Math.sin(slope / 2), c = Math.cos(slope / 2);
    for (const heading of [Math.PI / 2, Math.PI / 4, Math.PI]) {
      const t = new Track(id, true, slope);
      const hs = Math.sin(heading / 2), hc = Math.cos(heading / 2); // slope x heading
      t.car.body.setRotation({ x: -s * hc, y: c * hs, z: -s * hs, w: c * hc }, true);
      t.car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      t.keys({}, 2);
      const z = t.z, x = t.x;
      t.keys({}, 20); // (it creeps by 1 to 3 mm a second here; the steepest road in the game has 2.9 degrees:
      // the springs push at the start of a step, the tyres all through it, so the body never reads as quite still)
      expect(Math.hypot(t.z - z, t.x - x)).toBeLessThan(0.08);
      expect(Math.hypot(t.v.x, t.v.z)).toBeLessThan(0.01);
      t.done();
    }
  });

  it('braking moves weight to the front wheels, a left bend to the right ones', () => {
    const t = new Track().at(100);
    const load = (...i: number[]) => i.reduce((s, k) => s + t.car.wheels[k].load, 0);
    t.keys({ brake: 1 }, 0.5);
    expect(load(0, 1)).toBeGreaterThan(1.4 * load(2, 3));
    t.at(100);
    t.keys({ throttle: 0.4, steer: 1 }, 1);
    expect(load(1, 3)).toBeGreaterThan(1.5 * load(0, 2));
    t.done();
  });

  it('nothing rings: a second after the wheel is let go the car runs straight, at 5 and at 200 km/h', () => {
    for (const kmh of [5, 40, 200]) {
      const t = new Track().at(kmh);
      t.keys({ throttle: 0.3, steer: 1 }, 1);
      t.keys({ throttle: 0.3 }, 1);
      let most = 0;
      t.keys({ throttle: 0.3 }, 1, () => { most = Math.max(most, Math.abs(t.car.body.angvel().y)); });
      expect(most).toBeLessThan(0.03);
      t.done();
    }
  });

  it('all cars sit at the same height and keep it when changed', () => {
    const height = CAR_IDS.map((id) => { const t = new Track(id); t.keys({}, 2); const y = t.car.body.translation().y; t.done(); return y; });
    for (const y of height) expect(Math.abs(y - height[1])).toBeLessThan(0.01);
    const t = new Track('swift');
    t.car.setCar('brz');
    t.keys({}, 2);
    expect(t.car.body.translation().y).toBeCloseTo(height[2], 2);
    expect(t.car.body.mass()).toBeCloseTo(DRIVING.sports.mass, 0);
    t.done();
  });

  it('S from a standstill reverses, W stops it and drives on', () => {
    const t = new Track();
    t.keys({ brake: 1 }, 4);
    expect(t.car.speed).toBeLessThan(-7);
    expect(t.car.drivetrain.gear).toBe(-1);
    t.keys({ throttle: 1 }, 4);
    expect(t.car.speed).toBeGreaterThan(8);
    expect(t.car.drivetrain.gear).toBeGreaterThan(0);
    t.done();
  });
});

describe.each(['runner', 'police'] as const)('police chase: the car of the %s, with the keyboard', (tune: Tune) => {
  const storm = conditionsAt(1, { weather: 'storm', time: 'day' }, 60, newConditions());
  const car = (kmh: number, wet: boolean): { t: Track; keys: (k: Keys, seconds: number) => void; slide: () => number } => {
    const t = new Track('brz'), grip = (): void => { t.car.roadGrip = wet ? wetGrip(storm, t.car.speed) : 1; }; let slide = 0;
    t.car.setCar('brz', tune); grip(); t.keys({}, 1); if (kmh > 0) t.at(kmh);
    return { t, keys: (k, seconds) => t.keys(k, seconds, () => { grip(); if (t.car.speed > 3) slide = Math.max(slide, t.slide); }), slide: () => slide };
  };
  it.each([['dry', false], ['in a storm', true]] as const)('full pedal out of a stand, %s: straight, and a swerve on the way is caught again', (_, wet) => {
    const c = car(0, wet); c.keys({ throttle: 1 }, 4);
    expect(Math.abs(c.t.x)).toBeLessThan(0.3); expect(c.t.car.speed * KMH).toBeGreaterThan(wet ? 60 : 80);
    c.t.done();
    const d = car(0, wet); d.keys({ throttle: 1, steer: 1 }, 0.4); d.keys({ throttle: 1, steer: -1 }, 0.4); d.keys({ throttle: 1 }, 3);
    expect(d.slide()).toBeLessThan(0.26); expect(Math.abs(d.t.yaw)).toBeLessThan(0.08); // (the sports car: 0.24)
    d.t.done();
  });
  it.each([130, 180, 220])('a lane change on the full pedal in a storm at %i km/h ends straight', (kmh) => {
    const c = car(kmh, true), x = c.t.x;
    c.keys({ throttle: 1, steer: 1 }, 0.5); c.keys({ throttle: 1, steer: -1 }, 0.5); c.keys({ throttle: 1 }, 1.5);
    expect(c.t.x - x).toBeGreaterThan(2); expect(Math.abs(c.t.yaw)).toBeLessThan(0.05); expect(c.slide()).toBeLessThan(0.12);
    c.t.done();
  });
  it.each([40, 80, 120, 200])('full steering held on the full pedal in a storm at %i km/h: it slides wide, it does not spin', (kmh) => {
    const c = car(kmh, true); c.keys({ throttle: 1, steer: 1 }, 4); expect(c.slide()).toBeLessThan(0.23); c.t.done();
  });
});
