import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BodyMotion } from '../../src/render/bodyMotion';
import { CameraRig, widerAt } from '../../src/render/cameras';

const AHEAD = new THREE.Quaternion(), G = 9.81;
/** Drive for `seconds` with this acceleration (car standing along +Z), and look at the body each frame. */
function drive(side: number, pull: number, seconds: number, fps: number, m = new BodyMotion(), v = new THREE.Vector3(0, 0, 20), each: (m: BodyMotion) => void = () => {}) {
  for (let i = 0; i < Math.round(seconds * fps); i++) { v.x += (side * G) / fps; v.z += (pull * G) / fps; m.step(AHEAD, v, 1 / fps); each(m); }
  const e = new THREE.Euler().setFromQuaternion(m.turn); return { m, v, roll: e.z, pitch: e.x };
}

describe('the body on its springs', () => {
  it('leans out of a bend, dives when braking and sits down when the engine pulls', () => {
    expect(drive(1, 0, 1, 60).roll).toBeGreaterThan(0.028); // to the left: the left side comes up
    expect(drive(-1, 0, 1, 60).roll).toBeLessThan(-0.028);
    expect(drive(0, -1, 1, 60).pitch).toBeGreaterThan(0.02); // nose down
    expect(drive(0, 0.6, 1, 60).pitch).toBeLessThan(-0.01);
  });
  it('leans most in the heavy car and least in the sports car', () => {
    const of = (id: 'swift' | 'fortuner' | 'brz') => { const m = new BodyMotion(); m.setCar(id); return drive(1, 0, 1.2, 60, m).roll; };
    expect(of('fortuner')).toBeGreaterThan(of('swift')); expect(of('brz')).toBeLessThan(0.7 * of('swift'));
  });
  it('swings a little past its place, comes back, and never goes far', () => {
    let most = 0; const end = drive(1, 0, 1.5, 120, undefined, undefined, (m) => { most = Math.max(most, new THREE.Euler().setFromQuaternion(m.turn).z); });
    expect(most).toBeGreaterThan(end.roll * 1.04); expect(most).toBeLessThan(end.roll * 1.4);
    expect(Math.abs(drive(30, 0, 1, 60).roll)).toBeLessThan(0.14);
  });
  it('looks the same at 40 and 144 frames a second, and with physics that moves in steps of 1/60 s', () => {
    expect(Math.abs(drive(1, 0, 1.2, 40).roll - drive(1, 0, 1.2, 144).roll)).toBeLessThan(0.006);
    const m = new BodyMotion(), v = new THREE.Vector3(0, 0, 20); let last = 0, jump = 0;
    for (let i = 0; i < 288; i++) { v.x = (G * Math.floor((i / 144) * 60)) / 60; m.step(AHEAD, v, 1 / 144); const r = new THREE.Euler().setFromQuaternion(m.turn).z; if (i) jump = Math.max(jump, Math.abs(r - last)); last = r; }
    expect(jump).toBeLessThan(0.004);
  });
  it('stands still in a pause, and does not fly up when the car is put somewhere else', () => {
    const { m, v } = drive(1, 0, 0.3, 60), was = m.turn.clone(); m.step(AHEAD, v.set(0, 0, 0), 0); expect(m.turn.equals(was)).toBe(true);
    m.reset(); m.step(AHEAD, v.set(0, 0, 60), 1 / 60); m.step(AHEAD, v.set(0, 0, -20), 1 / 60); m.step(AHEAD, v, 1 / 60); expect(Math.abs(new THREE.Euler().setFromQuaternion(m.turn).x)).toBeLessThan(0.02);
  });
});

describe('the chase camera', () => {
  const run = (fps: number, seconds: number, speed: (t: number) => number, yaw: (t: number) => number) => {
    const rig = new CameraRig(16 / 9, 2000), pos = new THREE.Vector3(0, 0.57, 0), rot = new THREE.Quaternion(), vel = new THREE.Vector3(); let most = 0; rig.steady = true;
    for (let i = 0; i <= seconds * fps; i++) { const t = i / fps, a = yaw(t), v = speed(t); vel.set(Math.sin(a) * v, 0, Math.cos(a) * v); pos.addScaledVector(vel, 1 / fps); rot.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a); rig.update(pos, rot, vel, v, 1 / fps); most = Math.max(most, Math.hypot(rig.camera.position.x - pos.x, rig.camera.position.z - pos.z)); }
    return { rig, pos, most, last: Math.hypot(rig.camera.position.x - pos.x, rig.camera.position.z - pos.z) };
  };
  it('stays with the car: no further behind at 200 km/h than at 50, and at most 0.7 m further under full power', () => {
    expect(Math.abs(run(60, 2, () => 55, () => 0).last - run(60, 2, () => 14, () => 0).last)).toBeLessThan(0.01);
    const pull = run(60, 3, (t) => 5 + 9 * t, () => 0), still = run(60, 2, () => 14, () => 0).last; expect(pull.most - still).toBeGreaterThan(0.25); expect(pull.most - still).toBeLessThan(0.75);
  });
  it('is low, and widens with speed', () => {
    expect(run(60, 1, () => 30, () => 0).rig.camera.position.y).toBeLessThan(2.4);
    expect(widerAt(0)).toBe(0); expect(widerAt(100 / 3.6)).toBeGreaterThan(6); expect(widerAt(130 / 3.6)).toBeGreaterThan(8.5); expect(widerAt(250 / 3.6)).toBeLessThan(17);
  });
  it('swings round a little later than the car turns in, so one sees it turn', () => {
    const r = run(60, 1, () => 30, (t) => 0.4 * t), behind = Math.atan2(r.pos.x - r.rig.camera.position.x, r.pos.z - r.rig.camera.position.z);
    expect(0.4 - behind).toBeGreaterThan(0.03); expect(0.4 - behind).toBeLessThan(0.12);
  });
  it('trembles at speed, but not for people whose system asks for less motion', () => {
    const at = (steady: boolean, v: number) => { const rig = new CameraRig(1.8, 2000), pos = new THREE.Vector3(0, 0.57, 0), ys: number[] = []; rig.steady = steady; for (let i = 0; i < 90; i++) { rig.update(pos, AHEAD, new THREE.Vector3(0, 0, v), v, 1 / 60); ys.push(rig.camera.position.y); } return Math.max(...ys) - Math.min(...ys); };
    expect(at(false, 60)).toBeGreaterThan(0.004); expect(at(false, 60)).toBeLessThan(0.03); expect(at(true, 60)).toBeLessThan(1e-9); expect(at(false, 15)).toBeLessThan(1e-9);
  });
});
