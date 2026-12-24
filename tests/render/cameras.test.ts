// Camera shake and the ragdoll camera (P4). three.js math runs in Node; no WebGL needed.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraRig, SHOW, SHAKE_DECAY_S, SHAKE_MAX, shakeAmplitude, shakeEnvelope, shakeOffset, type ShakeOffset, panelShare } from '../../src/render/cameras';
import { CRASH_SHOTS } from '../../src/render/crashCamera';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';

const DT = 1 / 60;
const newOffset = (): ShakeOffset => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 });

/** Drive a rig along +Z at 20 m/s for `frames` frames starting at z0. */
function drive(rig: CameraRig, frames: number, z0 = 0, onFrame?: (i: number) => void): void {
  const pos = new THREE.Vector3(0, 0.57, z0);
  const rot = new THREE.Quaternion();
  const vel = new THREE.Vector3(0, 0, 20);
  for (let i = 0; i < frames; i++) {
    onFrame?.(i);
    pos.z += 20 * DT;
    rig.update(pos, rot, vel, 20, DT);
  }
}

describe('shake math', () => {
  it('maps speed change to amplitude: nothing for bumps, more for harder hits, capped', () => {
    expect(shakeAmplitude(0)).toBe(0);
    expect(shakeAmplitude(2)).toBe(0);
    expect(shakeAmplitude(4)).toBeGreaterThan(0.02);
    expect(shakeAmplitude(9)).toBeGreaterThan(shakeAmplitude(4));
    expect(shakeAmplitude(30)).toBe(SHAKE_MAX);
    expect(shakeAmplitude(Number.NaN)).toBe(0);
  });

  it('decays to exactly nothing in ~0.4 s', () => {
    expect(SHAKE_DECAY_S).toBeCloseTo(0.4, 6);
    expect(shakeEnvelope(0)).toBe(1);
    expect(shakeEnvelope(SHAKE_DECAY_S)).toBe(0);
    expect(shakeEnvelope(5)).toBe(0);
    let last = 1;
    for (let t = 0; t < 0.5; t += 0.01) {
      expect(shakeEnvelope(t)).toBeLessThanOrEqual(last);
      last = shakeEnvelope(t);
    }
  });

  it('keeps offsets within the decaying amplitude, deterministic, zero once decayed', () => {
    const a = newOffset(), b = newOffset();
    for (let t = 0; t < 0.6; t += 0.005) {
      shakeOffset(0.1, t, a);
      shakeOffset(0.1, t, b);
      expect(a).toEqual(b);
      const env = 0.1 * shakeEnvelope(t);
      expect(Math.hypot(a.x, a.y, a.z)).toBeLessThanOrEqual(env * 1.75 + 1e-12);
      expect(Math.abs(a.roll)).toBeLessThanOrEqual(env + 1e-12);
    }
    shakeOffset(0.1, 0, a);
    expect(Math.hypot(a.x, a.y, a.z)).toBeGreaterThan(0.01); // a kick right away
    shakeOffset(0.1, SHAKE_DECAY_S, a);
    expect(a).toEqual(newOffset());
  });
});

describe('looking up from behind the car', () => {
  it('keeps the camera over the road with every car, and still looks up', () => {
    for (const mode of ['chase', 'behind', 'wide'] as const) for (const id of CAR_IDS) {
      const rig = new CameraRig(16 / 9, 500), at = new THREE.Vector3(0, 0, 1), up = (): number => at.set(0, 0, -1).applyQuaternion(rig.camera.quaternion).y;
      rig.steady = true; rig.setMode(mode); rig.follow(SHAPES[id].length, SHAPES[id].height); drive(rig, 60); const before = up();
      rig.look(0, -9, true, DT); drive(rig, 60, 20);
      expect(rig.camera.position.y - 0.57 + ORIGIN, `${id}, ${mode}`).toBeGreaterThan(0.45); expect(up() - before, `${id}, ${mode}`).toBeGreaterThan(0.08);
    }
  });
});

describe('CameraRig shake', () => {
  for (const mode of ['chase', 'cockpit'] as const) {
    it(`shakes the ${mode} camera, then returns exactly to the unshaken path`, () => {
      const calm = new CameraRig(16 / 9, 500), shaken = new CameraRig(16 / 9, 500);
      calm.setMode(mode);
      shaken.setMode(mode);
      drive(calm, 30);
      drive(shaken, 30);
      shaken.shake(9);
      const pc = new THREE.Vector3(), ps = new THREE.Vector3();
      let maxDiff = 0, maxAngle = 0;
      for (let i = 0; i < 40; i++) {
        drive(calm, 1, 10 + i * 20 * DT);
        drive(shaken, 1, 10 + i * 20 * DT);
        maxDiff = Math.max(maxDiff, pc.copy(calm.camera.position).distanceTo(ps.copy(shaken.camera.position)));
        maxAngle = Math.max(maxAngle, calm.camera.quaternion.angleTo(shaken.camera.quaternion));
      }
      expect(maxDiff).toBeGreaterThan(0.02);
      expect(maxAngle).toBeGreaterThan(0.005);
      // 40 frames (0.67 s) later the shake is over and the smoothing was never disturbed.
      expect(calm.camera.position.distanceTo(shaken.camera.position)).toBeLessThan(1e-9);
      expect(calm.camera.quaternion.angleTo(shaken.camera.quaternion)).toBeLessThan(1e-6);
    });
  }

  it('a smaller hit does not cut a bigger shake short; reset clears it', () => {
    const rig = new CameraRig(1, 500), ref = new CameraRig(1, 500);
    drive(rig, 5);
    drive(ref, 5);
    rig.shake(12);
    ref.shake(12);
    rig.shake(4);
    drive(rig, 3);
    drive(ref, 3);
    expect(rig.camera.position.distanceTo(ref.camera.position)).toBeLessThan(1e-9);
    rig.reset();
    expect(rig.shaking).toBe(false);
  });
});

describe('ragdoll camera', () => {
  it('takes over as an exterior view and gives back the player view afterwards', () => {
    const rig = new CameraRig(1, 500);
    rig.setMode('cockpit');
    rig.followRagdoll();
    expect(rig.followingRagdoll).toBe(true);
    expect(rig.mode).toBe('chase'); // game.ts draws the car and no cockpit pass
    rig.next(); // the camera key does nothing meanwhile
    expect(rig.mode).toBe('chase');
    rig.setMode('wide'); // a settings change is kept for later
    expect(rig.mode).toBe('chase');
    rig.endRagdoll();
    expect(rig.followingRagdoll).toBe(false);
    expect(rig.mode).toBe('wide');
    rig.followRagdoll();
    rig.reset();
    expect(rig.followingRagdoll).toBe(false);
    expect(rig.mode).toBe('wide');
  });

  /** A crash seen from `mode`: the body leaves the car at 25 m/s and comes to rest on the road. Calls `each` every frame. */
  const crash = (mode: 'chase' | 'behind' | 'cockpit' | 'wide', seed: number, each: (rig: CameraRig, body: THREE.Vector3, i: number) => void, around: CameraRig['crash']['around'] = null) => {
    const rig = new CameraRig(16 / 9, 500); rig.steady = true; rig.crash.around = around; rig.setMode(mode);
    const pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion(), vel = new THREE.Vector3(0, 0, 25), body = new THREE.Vector3();
    for (let i = 0; i < 60; i++) { pos.z += 25 * DT; rig.update(pos, rot, vel, 25, DT); }
    rig.followRagdoll(seed, vel); body.set(0.37, 0.75, pos.z - 0.32); const out = new THREE.Vector3(1.5, 3, 24);
    for (let i = 0; i < 420; i++) {
      out.y -= 9.8 * DT; body.addScaledVector(out, DT); if (body.y < 0.15) { body.y = 0.15; out.y = Math.max(0, -out.y * 0.2); const k = Math.max(0, 1 - 9 * DT / Math.max(0.01, Math.hypot(out.x, out.z))); out.x *= k; out.z *= k; }
      rig.setRagdollTarget(body.x, body.y, body.z); rig.update(pos, rot, vel, 0, DT); each(rig, body, i);
    }
    return rig;
  };

  it('stays inside a tunnel: the last word has who knows its walls', () => {
    const room = { clear: () => 1, floor: () => 0, keep: (p: THREE.Vector3) => { p.x = Math.min(p.x, 1.2); p.y = Math.min(p.y, 2); } };
    for (const mode of ['chase', 'behind', 'cockpit', 'wide'] as const) for (let seed = 0; seed < 2 * CRASH_SHOTS; seed++) crash(mode, seed, (rig) => { expect(rig.camera.position.x).toBeLessThan(1.2 + 1e-6); expect(rig.camera.position.y).toBeLessThan(2 + 1e-6); }, room);
  });

  it('goes on from every view without a cut, comes close to the body, stays there and looks at it', () => {
    // (In the game something always answers what stands in the way: `open`, nothing does.)
    const open = { clear: () => 1, floor: () => 0 };
    for (const around of [null, open]) for (const mode of ['chase', 'behind', 'cockpit', 'wide'] as const) for (let seed = 0; seed < 2 * CRASH_SHOTS; seed++) {
      const last = new THREE.Vector3(), look = new THREE.Quaternion(); let fov = 0, step = 0, turn = 0, wide = 0;
      crash(mode, seed, (rig, body, i) => {
        const c = rig.camera;
        if (i > 0) { step = Math.max(step, c.position.distanceTo(last)); turn = Math.max(turn, look.angleTo(c.quaternion)); wide = Math.max(wide, Math.abs(c.fov - fov)); }
        last.copy(c.position); look.copy(c.quaternion); fov = c.fov;
        if (i > 110) { const d = c.position.distanceTo(body); expect(d, `${mode} ${seed} at ${i}`).toBeGreaterThan(0.9); expect(d).toBeLessThan(4.4); expect(new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion).dot(body.clone().sub(c.position).normalize())).toBeGreaterThan(0.94); }
        expect(c.position.y).toBeGreaterThan(0.3);
      }, around);
      expect(step, `${mode} ${seed}: jumps`).toBeLessThan(1.35); // (the body itself moves 0.4 m in a frame)
      expect(turn, `${mode} ${seed}: turns`).toBeLessThan(0.25); expect(wide).toBeLessThan(2.5);
    }
  });
  it('shows it from five sides, left and right, as the crash decides', () => {
    const seen = new Set<string>(); for (let seed = 0; seed < 40; seed++) { let at = ''; const rig = crash('chase', seed, (r, body, i) => { if (i === 60) at = `${Math.sign(r.camera.position.x - body.x)}`; }); seen.add(`${rig.crash.shot} ${at}`); }
    expect(new Set([...seen].map((x) => x[0])).size).toBe(CRASH_SHOTS); expect(seen.size).toBeGreaterThanOrEqual(8);
  });
  it('comes closer when something stands in the way, takes another side when one is walled up, and stays over the ground', () => {
    const wall = { clear: (a: THREE.Vector3, b: THREE.Vector3) => (b.x < -1 && a.x > b.x ? (a.x + 1) / (a.x - b.x) : 1), floor: () => 0.5 };
    for (let seed = 0; seed < 10; seed++) crash('chase', seed, (rig, _b, i) => { if (i > 60) { expect(rig.camera.position.x).toBeGreaterThan(-1.05); expect(rig.camera.position.y).toBeGreaterThan(0.8); } }, wall);
  });
  it('knows when the body has come to rest', () => { let first = -1; crash('chase', 3, (rig, _b, i) => { if (first < 0 && !rig.crash.moving) first = i; }); expect(first).toBeGreaterThan(150); expect(first).toBeLessThan(300); });

  it('a body that is known only a while after the crash: the camera goes on from where it is, without a cut', () => {
    const rig = new CameraRig(16 / 9, 500); rig.steady = true;
    const pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion(), vel = new THREE.Vector3(0, 0, 25);
    for (let i = 0; i < 60; i++) { pos.z += 25 * DT; rig.update(pos, rot, vel, 25, DT); }
    rig.followRagdoll(3, vel);
    for (let i = 0; i < 40; i++) rig.update(pos, rot, vel, 0, DT); // it goes by the car
    const at = rig.camera.position.clone(), look = rig.camera.quaternion.clone(), fov = rig.camera.fov;
    rig.setRagdollTarget(0.5, 0.4, pos.z + 6); rig.update(pos, rot, vel, 0, DT);
    expect(rig.camera.position.distanceTo(at)).toBeLessThan(0.02);
    expect(rig.camera.quaternion.angleTo(look)).toBeLessThan(0.02);
    expect(rig.camera.fov).toBeCloseTo(fov, 1);
  });

  it('the car on show stands beside the menu in half a screen too, and in the middle of a narrow window', () => {
    const at = (width: number, height: number) => {
      const rig = new CameraRig(width / height, 500); rig.steady = true; rig.panel = panelShare(width); rig.show(true, false);
      const pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion();
      for (let i = 0; i < 5; i++) rig.update(pos, rot, new THREE.Vector3(), 0, DT);
      rig.camera.updateMatrixWorld();
      return (pos.clone().project(rig.camera).x + 1) / 2;
    };
    for (const [w, h] of [[960, 1000], [1280, 1360], [1280, 1024], [1920, 1080]]) {
      expect(at(w, h)).toBeGreaterThan(panelShare(w) + 0.12);
      expect(at(w, h)).toBeLessThan(0.85);
    }
    expect(at(600, 900)).toBeCloseTo(0.5, 1);
  });

  it('is smooth: a jittery pelvis moves the camera far less than the jitter', () => {
    const rig = new CameraRig(1, 500);
    drive(rig, 30);
    rig.followRagdoll();
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion(), vel = new THREE.Vector3();
    for (let i = 0; i < 120; i++) {
      rig.setRagdollTarget(0, 0.3, 12);
      rig.update(pos, rot, vel, 0, DT);
    }
    const settled = rig.camera.position.clone();
    let maxStep = 0;
    const last = settled.clone();
    for (let i = 0; i < 60; i++) {
      const j = i % 2 === 0 ? 0.08 : -0.08; // 0.28 m to and fro every frame
      rig.setRagdollTarget(j, 0.3 + j, 12 + j);
      rig.update(pos, rot, vel, 0, DT);
      maxStep = Math.max(maxStep, rig.camera.position.distanceTo(last));
      last.copy(rig.camera.position);
    }
    expect(maxStep).toBeLessThan(0.1);
  });

  it('follows floating-origin shifts without lag, and copes with a target at the camera', () => {
    const rig = new CameraRig(1, 500);
    drive(rig, 30);
    rig.followRagdoll();
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion(), vel = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      rig.setRagdollTarget(0, 0.3, 12);
      rig.update(pos, rot, vel, 0, DT);
    }
    const before = rig.camera.position.clone();
    rig.shiftZ(-1000);
    rig.setRagdollTarget(0, 0.3, 12 - 1000);
    rig.update(pos, rot, vel, 0, DT);
    expect(rig.camera.position.z).toBeCloseTo(before.z - 1000, 1);
    expect(Math.abs(rig.camera.position.x - before.x)).toBeLessThan(0.05);
    // Degenerate: target exactly at the camera.
    const c = rig.camera.position;
    rig.setRagdollTarget(c.x, c.y, c.z);
    rig.update(pos, rot, vel, 0, DT);
    expect(Number.isFinite(rig.camera.position.x + rig.camera.quaternion.w)).toBe(true);
  });

  it('without a target yet, follows the car position it is given', () => {
    const rig = new CameraRig(1, 500);
    rig.setMode('cockpit');
    drive(rig, 10);
    rig.followRagdoll();
    const pos = new THREE.Vector3(5, 0.57, 40), rot = new THREE.Quaternion(), vel = new THREE.Vector3();
    for (let i = 0; i < 200; i++) rig.update(pos, rot, vel, 0, DT);
    expect(rig.camera.position.distanceTo(pos)).toBeLessThan(8);
    expect(rig.camera.position.y).toBeGreaterThan(pos.y);
  });
});

describe('the car on show (menu and lobby)', () => {
  const pos = new THREE.Vector3(-7, 0.57, 20), rot = new THREE.Quaternion(), still = new THREE.Vector3();

  it('stands ahead of the car, whole and beside the panel in a wide window, in the middle of a narrow one', () => {
    for (const aspect of [16 / 9, 0.6]) {
      const rig = new CameraRig(aspect, 500);
      rig.show(true);
      for (let i = 0; i < 60 * SHOW.period; i++) {
        rig.update(pos, rot, still, 0, DT);
        rig.camera.updateMatrixWorld();
        expect(rig.camera.position.z).toBeGreaterThan(pos.z + 3);
        for (const x of [-0.95, 0.95]) for (const y of [-0.5, 0.9]) for (const z of [-2.2, 2.2]) {
          const p = new THREE.Vector3(pos.x + x, pos.y + y, pos.z + z).project(rig.camera);
          expect(Math.abs(p.x), `${aspect} ${x} ${y} ${z}`).toBeLessThan(1);
          expect(Math.abs(p.y)).toBeLessThan(1);
          if (aspect > 1) expect(p.x).toBeGreaterThan(-0.45); // the panel ends there
        }
      }
      const middle = pos.clone().project(rig.camera).x;
      if (aspect > 1) expect(middle).toBeCloseTo(SHOW.side, 1);
      else expect(middle).toBeCloseTo(0, 6);
    }
  });

  it('leaves room beside the car for the friends behind it', () => {
    const rig = new CameraRig(16 / 9, 500);
    rig.show(true);
    rig.update(pos, rot, still, 0, DT);
    rig.show(true, true); // a friend came
    for (let i = 0; i < 60 * SHOW.period; i++) {
      rig.update(pos, rot, still, 0, DT);
      if (i < 300) continue;
      rig.camera.updateMatrixWorld();
      const at = (z: number, x = 0) => new THREE.Vector3(pos.x + x, pos.y, pos.z + z).project(rig.camera).x;
      expect(at(2.2, -0.95)).toBeGreaterThan(-0.5);
      const own = at(-2.2, 0.95);
      for (const behind of [6.6, 13.2, 46]) {
        expect(at(-behind + 2.2, 0.95), `${behind} m behind`).toBeGreaterThan(own); // seen beside ours
        expect(at(-behind)).toBeLessThan(1);
      }
    }
  });

  it('moves slowly, eased at both ends, and nearly not at all from one picture to the next', () => {
    const rig = new CameraRig(16 / 9, 500), last = new THREE.Vector3(); let step = 0, near = 99, far = 0;
    rig.show(true);
    for (let i = 0; i < 60 * SHOW.period; i++) {
      rig.update(pos, rot, still, 0, DT);
      if (i > 0) step = Math.max(step, rig.camera.position.distanceTo(last));
      last.copy(rig.camera.position); near = Math.min(near, rig.camera.position.y - pos.y); far = Math.max(far, rig.camera.position.y - pos.y);
    }
    expect(step).toBeLessThan(0.01); expect(near).toBeGreaterThan(0.45); expect(far).toBeLessThan(1.1); expect(far - near).toBeGreaterThan(0.4);
  });

  it('the low view stands behind any car just over its roof: the road ahead is seen past it', () => {
    for (const id of CAR_IDS) {
      const { length, height } = SHAPES[id], rig = new CameraRig(16 / 9, 500), at = new THREE.Vector3(0, ORIGIN, 100);
      rig.follow(length, height); for (let i = 0; i < 120; i++) rig.update(at, rot, still, 0, DT);
      const p = rig.camera.position; expect(p.y).toBeGreaterThan(height + 0.1); expect(p.y).toBeLessThan(height + 0.2); expect(100 - p.z - length / 2).toBeCloseTo(2.6, 2);
      expect(rig.camera.getWorldDirection(new THREE.Vector3()).y).toBeGreaterThan(-0.08);
    }
  });

  it('gives the view of the driver back, and the camera key does nothing meanwhile', () => {
    const rig = new CameraRig(16 / 9, 500);
    rig.setMode('wide');
    rig.show(true);
    rig.next();
    rig.update(pos, rot, still, 0, DT);
    rig.show(false);
    rig.update(pos, rot, still, 0, DT);
    expect(rig.mode).toBe('wide');
    expect(rig.camera.position.z).toBeLessThan(pos.z);
  });
});
