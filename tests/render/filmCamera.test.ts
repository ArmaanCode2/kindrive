// Camera moves for the moments nobody drives by them (filmCamera.ts), alone and in the rig.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { gateZ } from '../../src/game/race';
import { CameraRig, SHOW, shakeOffset } from '../../src/render/cameras';
import { dolly, hand, push, spring, startSeconds, TRACKSIDE, type Roadside, type Sprung } from '../../src/render/filmCamera';
import { terrainHeight } from '../../src/world/chunkGeometry';
import { underBridge } from '../../src/world/landmarks';
import { Road, ROAD, roadSeedOf } from '../../src/world/road';

const DT = 1 / 60, UP = THREE.Object3D.DEFAULT_UP;

describe('the spring', () => {
  it('goes the same way at 30, 60 and 144 pictures a second, and never past its goal', () => {
    const at = (fps: number): Sprung => { const s = { x: 2, v: -3 }; for (let i = 0; i < fps; i++) spring(s, 5, 0.18, 1 / fps); return s; };
    const a = at(60);
    for (const fps of [30, 144]) { expect(at(fps).x).toBeCloseTo(a.x, 9); expect(at(fps).v).toBeCloseTo(a.v, 9); }
    const s = { x: 0, v: 0 }; let last = 0;
    for (let i = 0; i < 120; i++) { spring(s, 1, 0.18, DT); expect(s.x).toBeGreaterThan(last); expect(s.x).toBeLessThanOrEqual(1); last = s.x; }
    expect(last).toBeGreaterThan(0.999);
    const still = { x: 1, v: 2 }; spring(still, 0, 0.18, 0); expect(still).toEqual({ x: 1, v: 2 }); // a pause
  });
  it('a push goes out as far as asked and comes back', () => {
    const s = { x: 0, v: 0 }; let most = 0; push(s, 1, 0.12);
    for (let i = 0; i < 240; i++) most = Math.max(most, spring(s, 0, 0.12, 1 / 240));
    expect(most).toBeGreaterThan(0.99); expect(most).toBeLessThanOrEqual(1); expect(Math.abs(s.x)).toBeLessThan(0.001);
  });
});

describe('the hand and the rails', () => {
  it('sways a little and smoothly, each part in its own way, and the same every time', () => {
    let apart = 0;
    for (let i = 0; i < 6000; i++) {
      const t = i * DT;
      for (let n = 1; n < 6; n++) { expect(Math.abs(hand(t, n))).toBeLessThanOrEqual(1); expect(Math.abs(hand(t + DT, n) - hand(t, n))).toBeLessThan(0.1); }
      apart = Math.max(apart, Math.abs(hand(t, 1) - hand(t, 2)));
    }
    expect(apart).toBeGreaterThan(0.8); expect(hand(12.3, 4)).toBe(hand(12.3, 4));
  });
  it('the rails go there and back', () => { expect(dolly(0, 36)).toBe(0); expect(dolly(18, 36)).toBeCloseTo(1, 12); expect(dolly(36, 36)).toBeCloseTo(0, 12); });
});

describe('from the car on show into the view of its driver', () => {
  const shown = new THREE.Vector3(-12.35, 0.57, 20), straight = new THREE.Quaternion(), none = new THREE.Vector3();
  /** The camera as seen from a car: x to its left, y up, z ahead. */
  const from = (rig: CameraRig, pos: THREE.Vector3, rot: THREE.Quaternion) => rig.camera.position.clone().sub(pos).applyQuaternion(rot.clone().invert());

  /** A run starts on another road: another place, another heading. Calls `each` for every frame of the way. */
  const go = (mode: 'chase' | 'cockpit' | 'wide', friends: boolean, seconds: number, showFor: number, each: (rig: CameraRig, at: THREE.Vector3, i: number) => void, hurryAt = Number.POSITIVE_INFINITY) => {
    const rig = new CameraRig(16 / 9, 500), plain = new CameraRig(16 / 9, 500), pos = new THREE.Vector3(-6.2, 3.57, 26), rot = new THREE.Quaternion().setFromAxisAngle(UP, 0.3);
    for (const r of [rig, plain]) { r.setMode(mode); r.show(true, friends); for (let i = 0; i < showFor; i++) r.update(shown, straight, none, 0, DT); }
    const first = from(rig, shown, straight), look = rig.camera.quaternion.clone(), fov = rig.camera.fov;
    rig.reset(); plain.reset(); // as a new run does
    rig.show(false, false, seconds); plain.show(false);
    let n = 0;
    for (; n === 0 || rig.arriving; n++) {
      if (n >= hurryAt) rig.hurry();
      rig.update(pos, rot, none, 0, DT); plain.update(pos, rot, none, 0, DT);
      const at = from(rig, pos, rot);
      if (n === 0) {
        expect(at.distanceTo(first)).toBeLessThan(1e-6); // the car stays where it was in the picture
        expect(rot.clone().invert().multiply(rig.camera.quaternion).angleTo(look)).toBeLessThan(1e-6); expect(rig.camera.fov).toBeCloseTo(fov, 9);
      }
      each(rig, at, n);
      if (n > 300) throw new Error('it never arrives');
    }
    const near = rig.camera.position.distanceTo(plain.camera.position), turn = rig.camera.quaternion.angleTo(plain.camera.quaternion);
    rig.update(pos, rot, none, 0, DT); plain.update(pos, rot, none, 0, DT);
    expect(rig.camera.position.distanceTo(plain.camera.position)).toBeLessThan(1e-9); // exactly the driver's view
    expect(rig.camera.quaternion.angleTo(plain.camera.quaternion)).toBeLessThan(1e-6); expect(rig.camera.fov).toBeCloseTo(plain.camera.fov, 9); expect(rig.camera.near).toBe(0.5);
    return { n, near, turn };
  };

  it('begins and ends exactly at the two views, without a jump, over the ground and round the car, not through it', () => {
    for (const mode of ['chase', 'wide', 'cockpit'] as const) for (const friends of [false, true]) for (const showFor of [1, 400, 1080]) {
      const last = new THREE.Vector3(), look = new THREE.Quaternion(), name = `${mode} ${friends} ${showFor}`; let step = 0, turn = 0, entered = false;
      const end = go(mode, friends, friends ? 1.5 : 1.1, showFor, (rig, at, i) => {
        if (i > 0) { step = Math.max(step, at.distanceTo(last)); turn = Math.max(turn, look.angleTo(rig.camera.quaternion)); }
        last.copy(at); look.copy(rig.camera.quaternion);
        expect(at.y, name).toBeGreaterThan(0.3); // 0.87 m over the road
        const inside = Math.abs(at.x) < 0.95 && Math.abs(at.z) < 2.25 && at.y < 0.9;
        if (mode !== 'cockpit') { expect(inside, name).toBe(false); if (friends && Math.abs(at.x) > 1.8 && Math.abs(at.z) < 2.7) expect(at.y, `${name}: over the car beside it`).toBeGreaterThan(1.5); }
        else {
          if (inside && !entered) { entered = true; expect(Math.abs(at.z), `${name}: by the window`).toBeLessThan(0.5); expect(at.y).toBeGreaterThan(0.4); }
          if (entered) expect(inside).toBe(true); // in, and not out again
          if (Math.abs(at.x) > 1.05) expect(rig.seated).toBe(false); // the car is still drawn from outside
          if (friends && Math.abs(at.z) < 2.3) expect(at.x, `${name}: between two cars`).toBeLessThan(2.2);
        }
      });
      expect(step, `${name}: jumps`).toBeLessThan(0.7); expect(turn, `${name}: turns`).toBeLessThan(0.16);
      expect(end.near).toBeLessThan(0.05); expect(end.turn).toBeLessThan(0.03); expect(entered).toBe(mode === 'cockpit');
    }
  });

  it('takes its time, and only a third of a second more once the player drives', () => {
    expect(go('chase', false, 1.1, 60, () => {}).n).toBeGreaterThan(64); expect(go('chase', false, 1.1, 60, () => {}).n).toBeLessThan(69);
    for (const at of [0, 10, 40]) expect(go('chase', false, 1.1, 60, () => {}, at).n - at).toBeLessThan(24);
  });

  it('is over before a run in a room starts, and is a cut when there is no time', () => {
    expect(startSeconds(null)).toBeCloseTo(1.1, 6);
    for (const left of [0.7, 1.2, 2.9, 9]) { expect(startSeconds(left)).toBeLessThanOrEqual(left - 0.25 + 1e-9); expect(startSeconds(left)).toBeGreaterThan(0.3); expect(startSeconds(left)).toBeLessThanOrEqual(1.5); }
    for (const left of [0.5, 0, -3, Number.NaN]) expect(startSeconds(left)).toBe(0);
  });

  it('is a cut for who wants no movement, after a restart, and when another view is chosen on the way', () => {
    const at = (prepare: (rig: CameraRig) => void) => { const rig = new CameraRig(16 / 9, 500); prepare(rig); rig.show(true); rig.update(shown, straight, none, 0, DT); rig.show(false, false, 1.1); return rig; };
    expect(at(() => {}).arriving).toBe(true); expect(at((r) => { r.steady = true; }).arriving).toBe(false); expect(at((r) => { r.movement = 0; }).arriving).toBe(false);
    const rig = at(() => {}); rig.reset(); expect(rig.arriving).toBe(false); rig.show(false, false, 1.1); expect(rig.arriving).toBe(false); // R: it was not on show
    const other = at(() => {}); other.next(); expect(other.arriving).toBe(false);
  });
});

describe('beside the road', () => {
  const world = (seed: number, gate = Number.NaN): Roadside => ({ road: new Road(roadSeedOf(seed)), originZ: () => 0, gate: () => gate, clear: () => 1 });
  /** A rig that watches from beside the road. */
  const watcher = (b: Roadside): CameraRig => { const rig = new CameraRig(16 / 9, 900); rig.trackside.beside = b; rig.watch(true); rig.setMode('trackside'); return rig; };
  /** Drives a car at `z` in its lane, at `speed`, and lets the rig see it. */
  class Car {
    readonly pos = new THREE.Vector3(); readonly rot = new THREE.Quaternion(); readonly vel = new THREE.Vector3();
    constructor(readonly road: Road, public z: number, readonly lane: number) {}
    drive(rig: CameraRig, speed: number, dt: number): void {
      const t = this.road.tangent(this.z), p = this.road.pointAt(this.z += speed * t.z * dt, this.lane), way = this.road.tangent(this.z);
      this.pos.set(p.x, p.y + 0.57, p.z); this.vel.set(way.x * speed, this.road.elevationSlope(this.z) * way.z * speed, way.z * speed); this.rot.setFromAxisAngle(UP, Math.atan2(way.x, way.z));
      rig.update(this.pos, this.rot, this.vel, speed, dt); rig.camera.updateMatrixWorld();
    }
  }
  const seen = new THREE.Vector3();

  it('never stands in the road or the ground, keeps the car in the picture all the way past, and never looks away', () => {
    let posts = 0, stands = 0, all = 0;
    for (const seed of [1, 2, 3, 4]) for (const [speed, lane, fps] of [[14, -9.6, 60], [32, -6.2, 60], [55, -2.9, 60], [40, -9.6, 30]] as const) {
      const b = world(seed), rig = watcher(b), car = new Car(b.road, 300, lane), cam = rig.camera, name = `${seed} ${speed}`;
      let side = 0, up = 0, off0 = 0, least = 90, widest = 0;
      for (let i = 0; i < (2000 / speed) * fps; i++) {
        const before = rig.trackside.posts;
        car.drive(rig, speed, 1 / fps); all++;
        if (!rig.standing) continue; // (nowhere to stand just here: from behind)
        stands++;
        const p = rig.trackside.post, off = b.road.offsetAt(p.x, p.z);
        if (rig.trackside.posts !== before) {
          posts++;
          expect(-off, name).toBeGreaterThan(ROAD.outerEdge + 0.6); expect(-off).toBeLessThan(ROAD.outerEdge + 4);
          expect(p.y, name).toBeGreaterThan(terrainHeight(b.road, p.z, off) + 0.5); expect(underBridge(b.road.seed, p.z, off)).toBe(false);
          expect(p.y - b.road.elevation(p.z)).toBeGreaterThan(0.7); expect(p.y - b.road.elevation(p.z)).toBeLessThan(3.4);
          expect(p.z - car.pos.z, name).toBeGreaterThan(60); expect(p.z - car.pos.z).toBeLessThan(120);
        }
        seen.copy(car.pos).project(cam);
        side = Math.max(side, seen.z < 1 ? Math.abs(seen.x) : 9); up = Math.max(up, Math.abs(seen.y)); // (9: behind the camera)
        off0 = Math.max(off0, cam.position.distanceTo(p)); least = Math.min(least, cam.fov); widest = Math.max(widest, cam.fov);
      }
      expect(side, `${name}: to the side`).toBeLessThan(0.8); expect(up, `${name}: up or down`).toBeLessThan(0.8); expect(off0).toBeLessThan(0.02);
      expect(least).toBeGreaterThanOrEqual(TRACKSIDE.narrow - 1e-9); expect(widest).toBeLessThanOrEqual(TRACKSIDE.wide + 1e-9); expect(widest - least).toBeGreaterThan(20);
    }
    expect(posts).toBeGreaterThan(16 * 10); expect(stands / all).toBeGreaterThan(0.8);
  });

  it('a car that brakes hard, and one that crashes, stay in the picture', () => {
    const b = world(2);
    for (const crash of [false, true]) {
      const rig = watcher(b), car = new Car(b.road, 300, -6.2); let speed = 45;
      for (let i = 0; i < 130; i++) car.drive(rig, speed, DT); // just by the camera
      expect(rig.standing).toBe(true); rig.trackside.wreck = crash;
      for (let i = 0; i < 300; i++) { speed = crash ? 0 : Math.max(0, speed - 9 * DT); car.drive(rig, speed, DT); if (rig.standing) { seen.copy(car.pos).project(rig.camera); expect(Math.abs(seen.x)).toBeLessThan(0.85); expect(Math.abs(seen.y)).toBeLessThan(0.85); } }
    }
  });

  it('shows a car that stands or has turned round from behind, stays with a wreck, and goes on when the car does', () => {
    const b = world(2), rig = watcher(b), car = new Car(b.road, 300, -6.2), drive = (speed: number, seconds: number) => { for (let i = 0; i < seconds * 60; i++) car.drive(rig, speed, DT); };
    drive(0, 1); expect(rig.standing).toBe(false); expect(rig.camera.position.distanceTo(car.pos)).toBeLessThan(7); // at the start, in the countdown
    drive(35, 3); expect(rig.standing).toBe(true); expect(rig.velocity.length()).toBe(0); expect(rig.mode).toBe('trackside');
    drive(0, 3); expect(rig.standing).toBe(true); drive(0, 2); expect(rig.standing).toBe(false); expect(rig.velocity.length()).toBe(0);
    drive(35, 4); expect(rig.standing).toBe(true); drive(-12, 2); expect(rig.standing).toBe(false); expect(rig.velocity.length()).toBeCloseTo(12, 0);
    drive(35, 4); expect(rig.standing).toBe(true); const posts = rig.trackside.posts;
    rig.trackside.wreck = true; drive(0, 12); expect(rig.standing).toBe(true); expect(rig.trackside.posts).toBe(posts);
  });

  it('takes another place for another car, and moves along with the world\'s origin', () => {
    const b = world(3), rig = watcher(b), car = new Car(b.road, 400, -6.2), other = new Car(b.road, 560, -9.6);
    rig.trackside.follow(1); for (let i = 0; i < 60; i++) car.drive(rig, 30, DT);
    const posts = rig.trackside.posts; rig.trackside.follow(1); car.drive(rig, 30, DT); expect(rig.trackside.posts).toBe(posts);
    rig.trackside.follow(2); other.drive(rig, 30, DT); expect(rig.trackside.posts).toBe(posts + 1); expect(rig.trackside.cut).toBe(true);
    expect(rig.trackside.post.z).toBeGreaterThan(615); seen.copy(other.pos).project(rig.camera); expect(Math.abs(seen.x)).toBeLessThan(0.8);
    const z = rig.trackside.post.z; rig.shiftZ(-1000); expect(rig.trackside.post.z).toBeCloseTo(z - 1000, 9);
  });

  it('stands at the finish when the car comes near it, on the side the banner is painted on, and sees it through', () => {
    let good = 0; const gate = gateZ(5);
    for (let seed = 1; seed <= 10; seed++) {
      const b = world(seed, gate), rig = watcher(b), car = new Car(b.road, gate - 700 - seed * 13, -6.2); let at = 0, stays = false;
      while (car.z < gate + 30) { car.drive(rig, 40, DT); if (at === 0 && car.z >= gate) at = rig.standing ? gate - rig.trackside.post.z : -1; stays = rig.standing && gate - rig.trackside.post.z === at; }
      if (at > 18 && at < 48 && stays) good++;
    }
    expect(good).toBeGreaterThanOrEqual(6); // (a bridge or a sign can stand in the way)
  });

  it('is there for who watches only: C goes on to it, a driver gets the own view back, and it is remembered', () => {
    const rig = new CameraRig(16 / 9, 500); rig.setMode('cockpit');
    for (const mode of ['wide', 'chase', 'behind', 'cockpit'] as const) { rig.next(); expect(rig.mode).toBe(mode); }
    rig.watch(true); expect(rig.mode).toBe('cockpit'); rig.next(); rig.next(); expect(rig.mode).toBe('trackside'); expect(rig.standing).toBe(false); // (no road yet)
    rig.watch(false); expect(rig.mode).toBe('cockpit'); rig.watch(true); expect(rig.mode).toBe('trackside');
    rig.next(); expect(rig.mode).toBe('chase'); rig.watch(false); expect(rig.mode).toBe('chase'); rig.watch(true); expect(rig.mode).toBe('chase');
  });
});

describe('how much the camera moves', () => {
  /** Two rigs through the same drive: on show, then fast through a bend, past a truck, a close pass and a hit. */
  const pair = (a: (r: CameraRig) => void, b: (r: CameraRig) => void, each: (a: CameraRig, b: CameraRig, i: number) => void, mode: 'chase' | 'cockpit' = 'chase') => {
    const rigs = [new CameraRig(16 / 9, 500), new CameraRig(16 / 9, 500)] as const, pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion(), vel = new THREE.Vector3(); let yaw = 0;
    a(rigs[0]); b(rigs[1]);
    for (const r of rigs) { r.setMode(mode); r.show(true); }
    for (let i = 0; i < 240; i++) {
      const v = i < 60 ? 0 : 50;
      if (i >= 60) yaw += 0.2 * DT;
      if (i === 60) for (const r of rigs) r.show(false);
      if (i === 150) for (const r of rigs) { r.gust = 1; r.nudge(1); }
      if (i === 180) for (const r of rigs) r.shake(9);
      vel.set(Math.sin(yaw) * v, 0, Math.cos(yaw) * v); pos.addScaledVector(vel, DT); rot.setFromAxisAngle(UP, yaw);
      for (const r of rigs) r.update(pos, rot, vel, v, DT);
      each(rigs[0], rigs[1], i);
    }
  };
  const lean = (r: CameraRig) => new THREE.Vector3(1, 0, 0).applyQuaternion(r.camera.quaternion).y; // up on the right: it leans to the left

  it('0 % is as steady as for people whose system asks for less motion', () => {
    for (const mode of ['chase', 'cockpit'] as const) pair((r) => { r.steady = true; }, (r) => { r.movement = 0; }, (a, b, i) => {
      expect(a.camera.position.distanceTo(b.camera.position), `${i}`).toBeLessThan(1e-12); expect(a.camera.quaternion.angleTo(b.camera.quaternion)).toBeLessThan(1e-6); expect(a.camera.fov).toBe(b.camera.fov);
      if (mode === 'chase' && i >= 60) expect(Math.abs(lean(a))).toBeLessThan(1e-6);
    }, mode);
  });
  it('the car on show is still then, in the one view it always had', () => {
    const rig = new CameraRig(16 / 9, 500), pos = new THREE.Vector3(1, 0.57, 2), rot = new THREE.Quaternion(), at = new THREE.Vector3(); rig.movement = 0; rig.show(true);
    for (let i = 0; i < 600; i++) { rig.update(pos, rot, new THREE.Vector3(), 0, DT); if (i === 0) at.copy(rig.camera.position); expect(rig.camera.position.distanceTo(at)).toBe(0); }
    expect(rig.camera.fov).toBe(SHOW.fov); expect(at.y).toBeCloseTo(pos.y + SHOW.height, 9); expect(Math.hypot(at.x - pos.x, at.z - pos.z)).toBeCloseTo(SHOW.distance, 9);
  });
  it('leans into a bend by at most 0.6 degrees, and stays where it was', () => {
    let most = 0;
    pair(() => {}, (r) => { r.steady = true; }, (a, b, i) => {
      if (i < 62 || i >= 150) return;
      most = Math.max(most, lean(a)); expect(lean(a)).toBeGreaterThan(-0.001);
      expect(a.camera.position.distanceTo(b.camera.position)).toBeLessThan(0.02); // the trembling only: no lag
      expect(new THREE.Vector3(0, 0, -1).applyQuaternion(a.camera.quaternion).angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(b.camera.quaternion))).toBeLessThan(0.001);
    });
    expect(most).toBeGreaterThan(0.006); expect(most).toBeLessThan(0.0115);
  });
  it('half of it is half as much', () => {
    const far = (m: number) => { let most = 0; pair((r) => { r.movement = m; }, (r) => { r.steady = true; }, (a, b, i) => { if (i >= 180) most = Math.max(most, a.camera.position.distanceTo(b.camera.position)); }); return most; };
    const all = far(1); expect(all).toBeGreaterThan(0.03); expect(far(0.5) / all).toBeCloseTo(0.5, 1);
  });
  it('a close pass on the left nudges it to the right by 2 cm at most, and it comes back', () => {
    const drive = (nudge: number) => { const rig = new CameraRig(1.8, 500), pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion(), xs: number[] = []; for (let i = 0; i < 90; i++) { if (i === 10 && nudge) rig.nudge(nudge); rig.update(pos, rot, new THREE.Vector3(0, 0, 20), 20, DT); xs.push(rig.camera.position.x); } return xs; };
    const xs = drive(1.4), most = Math.min(...xs); // (ahead is +z: the right is -x)
    expect(most).toBeLessThan(-0.018); expect(most).toBeGreaterThanOrEqual(-0.0201); expect(Math.abs(xs[89])).toBeLessThan(0.001); expect(Math.max(...drive(-0.9))).toBeGreaterThan(0.018); expect(Math.max(...drive(0).map(Math.abs))).toBeLessThan(1e-12);
  });
  it('shakes at no more than 8 a second, or 30 pictures a second make jitter of it', () => {
    const o = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 }, turns = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 }, last = { ...o };
    for (let t = 0; t < 0.39; t += 0.001) { shakeOffset(0.1, t, o); for (const k of ['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const) { if (last[k] * o[k] < 0) turns[k]++; last[k] = o[k]; } }
    for (const n of Object.values(turns)) { expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(7); }
  });
});
