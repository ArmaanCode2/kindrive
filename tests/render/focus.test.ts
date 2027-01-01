import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Focus, type Subject } from '../../src/render/focus';

const camera = (x: number, y: number, z: number): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 600); c.position.set(x, y, z); c.lookAt(0, 0, 0); c.updateMatrixWorld(); return c; };
const subject = (o: Partial<Subject> = {}): Subject => ({ kind: 'car', row: 0, at: new THREE.Vector3(), turn: new THREE.Quaternion(), half: new THREE.Vector3(0.9, 0.7, 2.2), left: 0, ...o });
const run = (f: Focus, c: THREE.PerspectiveCamera, s: Subject, seconds: number, out: THREE.Vector3): THREE.Vector3 => { for (let i = 0; i < Math.round(seconds * 60); i++) f.update(c, s, 1 / 60, out); return out; };

describe('what is in focus', () => {
  it('has the whole car sharp, from its first corner to its last, from wherever it is looked at', () => {
    for (const at of [[4, 1, 7], [7, 0.5, 4], [0, 1, 9], [-6, 2, -5]] as const) for (const turned of [0, 0.4, 2]) {
      const c = camera(at[0], at[1], at[2]), s = subject({ turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turned) }), out = run(new Focus(), c, s, 2, new THREE.Vector3());
      const look = c.getWorldDirection(new THREE.Vector3());
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
        const deep = new THREE.Vector3(x, y, z).multiply(s.half).applyQuaternion(s.turn).sub(c.position).dot(look);
        expect(deep).toBeGreaterThan(out.x); expect(deep).toBeLessThan(out.y);
      }
      expect(out.y - out.x).toBeLessThan(6); // (and not much more than the car)
    }
  });

  it('comes over half a second, with nothing in the first moment, and takes in the row of friends', () => {
    const f = new Focus(), c = camera(4, 1, 7), out = new THREE.Vector3();
    expect(run(f, c, subject(), 1 / 60, out).z).toBeLessThan(0.0002);
    const half = run(f, c, subject(), 0.25, out).z, all = run(f, c, subject(), 0.3, out).z;
    expect(half).toBeGreaterThan(0.3 * all); expect(half).toBeLessThan(0.8 * all); expect(all).toBeLessThan(0.02);
    const alone = out.y; run(f, c, subject({ row: 6.6 }), 2, out); expect(out.y).toBeGreaterThan(alone + 4);
  });

  it('is gone before the way into the seat ends, however short that is, and at once where there is no way', () => {
    const c = camera(4, 1, 7);
    for (const seconds of [1.4, 0.35]) {
      const f = new Focus(), out = run(f, c, subject(), 1, new THREE.Vector3()); let before = out.z;
      for (let t = 0; t < seconds; t += 1 / 60) { const z = f.update(c, subject({ kind: null, left: 1 - t / seconds }), 1 / 60, out).z; expect(z).toBeLessThanOrEqual(before); before = z; if (1 - t / seconds < 0.25) expect(z).toBe(0); }
    }
    const f = new Focus(), out = run(f, c, subject(), 1, new THREE.Vector3()); expect(f.update(c, subject({ kind: null }), 1 / 60, out).z).toBe(0);
    // A picture that comes late, as the first of a run does, takes no more of it than a short one.
    const late = new Focus(), all = run(late, c, subject(), 1, out).z; expect(late.update(c, subject({ kind: null, left: 1 }), 0.8, out).z).toBeGreaterThan(0.8 * all);
  });

  it('goes over softly from the car to the body, and blurs less there', () => {
    const f = new Focus(), c = camera(0, 1, 8), out = run(f, c, subject(), 1, new THREE.Vector3()), show = out.z, s = subject({ kind: 'body', at: new THREE.Vector3(0, 0, 4.5) });
    let near = out.x;
    for (let i = 0; i < 60; i++) { f.update(c, s, 1 / 60, out); expect(Math.abs(out.x - near)).toBeLessThan(0.5); near = out.x; }
    expect(out.x).toBeLessThan(3); expect(out.y).toBeGreaterThan(6); expect(out.z).toBeLessThan(0.6 * show); expect(out.z).toBeGreaterThan(0);
  });

  it('goes, by and by, where the card does not keep up with it, and is tried again with another quality', () => {
    const f = new Focus(), c = camera(4, 1, 7), out = run(f, c, subject(), 1, new THREE.Vector3()), all = out.z, weigh = (ms: number, seconds: number): void => { for (let i = 0; i < seconds * 60; i++) f.weigh(ms, 16.7, 1 / 60); };
    weigh(12, 60); weigh(300, 0.1); weigh(-1, 5); expect(f.update(c, subject(), 1 / 60, out).z).toBe(all); // (room enough; one picture that took long; a card that tells nothing)
    weigh(22, 6); let before = out.z;
    expect(f.update(c, subject(), 1 / 60, out).z).toBeGreaterThan(0.8 * all);
    for (let i = 0; i < 40; i++) { const z = f.update(c, subject(), 1 / 60, out).z; expect(z).toBeLessThanOrEqual(before); before = z; }
    expect(before).toBe(0);
    f.retry(); expect(run(f, c, subject(), 1, out).z).toBe(all);
  });

  it('stands still in a pause, and says no number that is none', () => {
    const f = new Focus(), c = camera(0, 0.4, 1), out = run(f, c, subject(), 1, new THREE.Vector3()), was = out.toArray();
    f.update(c, subject(), 0, out); expect(out.toArray()).toEqual(was); expect(out.x).toBeGreaterThan(0); expect(out.toArray().every(Number.isFinite)).toBe(true);
  });
});
