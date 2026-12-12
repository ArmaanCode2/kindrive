// Camera shake and the ragdoll camera (P4). three.js math runs in Node; no WebGL needed.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraRig, SHAKE_DECAY_S, SHAKE_MAX, shakeAmplitude, shakeEnvelope, shakeOffset, type ShakeOffset,
} from '../../src/render/cameras';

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

  it('starts from where the camera was (no jump) and settles behind and above the moving pelvis', () => {
    const rig = new CameraRig(1, 500);
    drive(rig, 60); // chase camera behind a car going +Z, now near z = 20
    const before = rig.camera.position.clone();
    rig.followRagdoll();
    const pelvis = new THREE.Vector3(0, 1.5, 21);
    const pos = new THREE.Vector3(0, 0.57, 20), rot = new THREE.Quaternion(), vel = new THREE.Vector3();
    rig.setRagdollTarget(pelvis.x, pelvis.y, pelvis.z);
    rig.update(pos, rot, vel, 0, DT);
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(0.5);
    // The ragdoll flies off along +X at 8 m/s (sideways to where the car was going) and lands.
    for (let i = 0; i < 180; i++) {
      pelvis.x += 8 * DT;
      pelvis.y = Math.max(0.15, pelvis.y - 0.02);
      rig.setRagdollTarget(pelvis.x, pelvis.y, pelvis.z);
      rig.update(pos, rot, vel, 0, DT);
    }
    const cam = rig.camera.position;
    expect(cam.x).toBeLessThan(pelvis.x - 2); // behind the motion
    expect(cam.y).toBeGreaterThan(pelvis.y + 1); // above
    const d = cam.distanceTo(pelvis);
    expect(d).toBeGreaterThan(3);
    expect(d).toBeLessThan(8);
    // Looking at the pelvis.
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const to = pelvis.clone().sub(cam).normalize();
    expect(fwd.dot(to)).toBeGreaterThan(0.95);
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
      const j = i % 2 === 0 ? 0.3 : -0.3;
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
    expect(rig.camera.position.y).toBeGreaterThan(pos.y + 1);
  });
});
