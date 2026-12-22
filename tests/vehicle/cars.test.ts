// The three cars against the targets of the plan (section P6), driven with the keyboard on a flat dry road.
import { beforeAll, describe, expect, it } from 'vitest';
import { smoothSteer } from '../../src/input/steering';
import { GROUP, groups, initPhysics, PhysicsWorld, RAPIER } from '../../src/physics/physics';
import { CAR_IDS, CARS, type CarId } from '../../src/vehicle/cars';
import { PlayerCar } from '../../src/vehicle/playerCar';

const DT = 1 / 60, KMH = 3.6;
beforeAll(async () => { await initPhysics(); });

interface Keys { throttle?: number; brake?: number; steer?: number; handbrake?: boolean }
class Track {
  readonly physics = new PhysicsWorld();
  readonly car: PlayerCar;
  private steer = 0;
  constructor(id: CarId = 'sedan', assists = true, slope = 0) {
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

const TARGETS: Record<CarId, { to100: [number, number]; top: [number, number]; stop: [number, number]; side: [number, number] }> = {
  hatchback: { to100: [7.5, 9.5], top: [180, 200], stop: [34, 42], side: [0.85, 1.05] },
  sedan: { to100: [5.5, 7], top: [205, 225], stop: [32, 40], side: [0.9, 1.1] },
  sports: { to100: [3.8, 5], top: [230, 245], stop: [29, 37], side: [1, 1.25] },
};
const between = (x: number, [lo, hi]: [number, number]) => { expect(x).toBeGreaterThanOrEqual(lo); expect(x).toBeLessThanOrEqual(hi); };

describe.each(CAR_IDS)('the %s meets its targets', (id) => {
  it('0-100 km/h and top speed', () => {
    const t = new Track(id);
    let s = 0, to100 = 0;
    t.keys({ throttle: 1 }, 55, () => { s += DT; if (!to100 && t.car.speed * KMH >= 100) to100 = s; });
    between(to100, TARGETS[id].to100);
    between(t.car.speed * KMH, TARGETS[id].top);
    t.done();
  });

  it('100-0 km/h, straight, and it stays stopped', () => {
    const t = new Track(id).at(101);
    t.keys({ brake: 1 }, 1, () => t.car.speed * KMH <= 100);
    const z = t.z;
    t.keys({ brake: 1 }, 8, () => t.car.speed < 0.3);
    between(t.z - z, TARGETS[id].stop);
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
    between(g / n, TARGETS[id].side);
    t.done();
  });

  it.each([130, 150, 180])('a keyboard lane change at %i km/h ends straight, one or two lanes over', (kmh) => {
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

  it('full steering held at 150 km/h, on and off the throttle: it slides wide, it does not spin', () => {
    for (const throttle of [1, 0]) {
      const t = new Track(id).at(150);
      let slide = 0;
      t.keys({ throttle, steer: 1 }, 4, () => { slide = Math.max(slide, t.slide); });
      expect(slide).toBeLessThan(0.2);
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

describe('assists off', () => {
  it('the same lane change at 150 km/h can throw the car into a slide', () => {
    const t = new Track('sedan', false).at(150);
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
      const t = new Track('sports', assists).at(60);
      let most = 0;
      t.keys({ throttle: 0.3, steer: 1 }, 0.6);
      t.keys({ throttle: 1, steer: 1 }, 2, () => { most = Math.max(most, t.slide); });
      t.done();
      return most;
    };
    expect(slide(false)).toBeGreaterThan(0.4);
    expect(slide(true)).toBeLessThan(0.15);
  });

  it('without ABS a full pedal locks the wheels: longer, and no steering', () => {
    const stop = (abs: boolean, steer: number) => {
      const t = new Track('sedan').at(100);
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
      const t = new Track('sports');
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

describe('the ground rules', () => {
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
    const t = new Track('sedan', true, (deg * Math.PI) / 180);
    t.keys({}, 2);
    const z = t.z, x = t.x;
    let v = 0;
    t.keys({}, 60, () => { v = Math.max(v, Math.abs(t.car.speed)); });
    expect(Math.hypot(t.z - z, t.x - x)).toBeLessThan(0.1);
    expect(v).toBeLessThan(0.01);
    t.done();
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
    const t = new Track('hatchback');
    t.car.setCar('sports');
    t.keys({}, 2);
    expect(t.car.body.translation().y).toBeCloseTo(height[2], 2);
    expect(t.car.body.mass()).toBeCloseTo(CARS.sports.mass, 0);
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
