// Ragdoll drawing (P4): one instanced unit box per body part (plus hair and nose), placed from the
// ragdoll part poses. A ragdoll whose parts sit at their seated rest poses must look exactly like the
// seated avatar it replaces.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newPose, type Pose } from '../../src/game/snapshot';
import { AVATAR_DECOR, AVATAR_PARTS, SEAT_HIPS, skinColor } from '../../src/render/avatar';
import {
  partRestPose, RAGDOLL_BOXES, RAGDOLL_CAP, RAGDOLL_CAP_LOW, ragdollPelvis, RagdollView, seatedPartPoses, type RagdollPoses,
} from '../../src/render/ragdollView';

type Box = { a: readonly number[]; b: readonly number[]; w: number; h: number; pad: number };

/** Eight corners of a part box in seat space (same construction as the avatar's partBox). */
function seatCorners(p: Box): THREE.Vector3[] {
  const a = new THREE.Vector3(p.a[0], p.a[1], p.a[2]), b = new THREE.Vector3(p.b[0], p.b[1], p.b[2]);
  const z = b.clone().sub(a).normalize();
  const x = new THREE.Vector3(1, 0, 0).addScaledVector(z, -z.x).normalize();
  const y = z.clone().cross(x);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const half = a.distanceTo(b) / 2 + p.pad;
  const out: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    out.push(mid.clone().addScaledVector(x, sx * p.w / 2).addScaledVector(y, sy * p.h / 2).addScaledVector(z, sz * half));
  }
  return out;
}

/** Corners of instance k of the view's unit box, in world space, in the same order. */
function instanceCorners(view: RagdollView, k: number): THREE.Vector3[] {
  const m = new THREE.Matrix4();
  view.mesh.getMatrixAt(k, m);
  const out: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    out.push(new THREE.Vector3(sx / 2, sy / 2, sz / 2).applyMatrix4(m));
  }
  return out;
}

const carPose = (): Pose => {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.9, -0.15, 'YXZ'));
  return { x: 3, y: 1.1, z: -40, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
};

function ragdoll(id: number, seat: number, car = carPose()): RagdollPoses {
  const parts = AVATAR_PARTS.map(() => newPose());
  seatedPartPoses(car, seat, parts);
  return { id, seat, parts };
}

describe('ragdoll part frames', () => {
  it('draws 11 parts plus hair and nose per ragdoll', () => {
    expect(RAGDOLL_BOXES).toBe(AVATAR_PARTS.length + AVATAR_DECOR.length);
    expect(RAGDOLL_CAP).toBe(8);
    expect(RAGDOLL_CAP_LOW).toBe(4);
  });

  it('puts each part frame at its box centre, +Z along its joints', () => {
    const p = newPose();
    for (let i = 0; i < AVATAR_PARTS.length; i++) {
      const part = AVATAR_PARTS[i];
      partRestPose(i, p);
      expect(p.x).toBeCloseTo((part.a[0] + part.b[0]) / 2, 12);
      expect(p.y).toBeCloseTo((part.a[1] + part.b[1]) / 2, 12);
      const z = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw));
      const ab = new THREE.Vector3(part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]).normalize();
      expect(z.dot(ab)).toBeCloseTo(1, 9);
    }
  });

  it('seats a ragdoll exactly where the avatar sits in that seat', () => {
    const car = carPose();
    const carM = new THREE.Matrix4().compose(new THREE.Vector3(car.x, car.y, car.z), new THREE.Quaternion(car.qx, car.qy, car.qz, car.qw), new THREE.Vector3(1, 1, 1));
    const view = new RagdollView(new THREE.Group());
    for (const seat of [0, 1, 2, 3]) {
      view.begin();
      view.add(ragdoll(1, seat, car), 1);
      view.end();
      // The avatar: seat-space boxes placed by car x T(hip) (AvatarInstances.add, head straight ahead).
      const seatM = new THREE.Matrix4().makeTranslation(SEAT_HIPS[seat].x, SEAT_HIPS[seat].y, SEAT_HIPS[seat].z).premultiply(carM);
      const boxes: Box[] = [...AVATAR_PARTS, ...AVATAR_DECOR];
      for (let k = 0; k < boxes.length; k++) {
        const want = seatCorners(boxes[k]).map((c) => c.applyMatrix4(seatM));
        const got = instanceCorners(view, k);
        for (let c = 0; c < 8; c++) expect(got[c].distanceTo(want[c])).toBeLessThan(1e-5);
      }
    }
  });
});

describe('RagdollView', () => {
  it('is one instanced mesh for every ragdoll (one draw call), hidden when there are none', () => {
    const parent = new THREE.Group();
    const view = new RagdollView(parent);
    expect(parent.children).toHaveLength(1);
    expect(view.mesh.isInstancedMesh).toBe(true);
    view.begin();
    view.end();
    expect(view.mesh.visible).toBe(false);
    expect(view.mesh.count).toBe(0);
    const list = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ragdoll(i, i % 4));
    expect(view.draw(list, list.length, 1)).toBe(8);
    expect(view.mesh.visible).toBe(true);
    expect(view.mesh.count).toBe(8 * RAGDOLL_BOXES);
  });

  it('respects the cap (Low: 4) and the count it is given', () => {
    const view = new RagdollView(new THREE.Group());
    view.setCap(RAGDOLL_CAP_LOW);
    const list = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ragdoll(i, 0));
    expect(view.draw(list, 8, 1)).toBe(4);
    expect(view.mesh.count).toBe(4 * RAGDOLL_BOXES);
    view.setCap(RAGDOLL_CAP);
    expect(view.draw(list, 3, 1)).toBe(3); // entries past `count` are stale pool slots
    view.setCap(99);
    expect(view.draw(list, 8, 1)).toBe(8); // never above its capacity
  });

  it('colours shirt, trousers, skin, hair and nose like the avatar of the assigned player', () => {
    const view = new RagdollView(new THREE.Group());
    view.assign(42, 5, 0x3366cc);
    view.draw([ragdoll(42, 0)], 1, 1);
    const c = new THREE.Color();
    const at = (name: string) => {
      const i = AVATAR_PARTS.findIndex((p) => p.name === name);
      view.mesh.getColorAt(i >= 0 ? i : AVATAR_PARTS.length + AVATAR_DECOR.findIndex((d) => d.name === name), c);
      return c.clone();
    };
    const shirt = new THREE.Color(0x3366cc), skin = new THREE.Color(skinColor(5));
    expect(at('torso').getHex()).toBe(shirt.getHex());
    expect(at('upperArmL').getHex()).toBe(shirt.getHex());
    const pelvis = at('pelvis');
    expect(pelvis.r).toBeCloseTo(shirt.r * 0.3, 5);
    expect(at('shinR').b).toBeCloseTo(shirt.b * 0.3, 5);
    expect(at('head').getHex()).toBe(skin.getHex());
    expect(at('hair').r).toBeCloseTo(skin.r * 0.22, 5);
    expect(at('nose').g).toBeCloseTo(skin.g * 0.85, 5);
  });

  it('draws unassigned ragdolls in a neutral colour, and forgets the oldest assignment when full', () => {
    const view = new RagdollView(new THREE.Group());
    for (let i = 0; i < 40; i++) view.assign(100 + i, i % 8, 0xff0000);
    const c = new THREE.Color();
    view.draw([ragdoll(139, 0)], 1, 1);
    view.mesh.getColorAt(1, c);
    expect(c.getHex()).toBe(0xff0000);
    view.draw([ragdoll(100, 0)], 1, 1); // long since overwritten
    view.mesh.getColorAt(1, c);
    expect(c.getHex()).not.toBe(0xff0000);
    view.release(139);
    view.draw([ragdoll(139, 0)], 1, 1);
    view.mesh.getColorAt(1, c);
    expect(c.getHex()).not.toBe(0xff0000);
  });

  it('interpolates between the previous and current step when given both', () => {
    const view = new RagdollView(new THREE.Group());
    const r = ragdoll(1, 0, { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    const prev = r.parts.map((p) => ({ ...p }));
    for (const p of r.parts) p.x += 1;
    const withPrev: RagdollPoses = { ...r, prev };
    view.draw([withPrev], 1, 0.25);
    const m = new THREE.Matrix4();
    view.mesh.getMatrixAt(0, m);
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    expect(pos.x).toBeCloseTo(prev[0].x + 0.25, 5);
    const out = { x: 0, y: 0, z: 0 };
    ragdollPelvis(withPrev, 0.25, out);
    expect(out.x).toBeCloseTo(prev[0].x + 0.25, 9);
    ragdollPelvis(r, 0.25, out); // no prev: the current pose
    expect(out.x).toBeCloseTo(r.parts[0].x, 9);
  });

  it('skips a ragdoll with missing or broken part poses instead of drawing garbage', () => {
    const view = new RagdollView(new THREE.Group());
    const bad = ragdoll(1, 0);
    bad.parts[3].x = Number.NaN;
    const short: RagdollPoses = { id: 2, seat: 0, parts: bad.parts.slice(0, 5) };
    expect(view.draw([bad, short, ragdoll(3, 1)], 3, 1)).toBe(1);
    expect(view.mesh.count).toBe(RAGDOLL_BOXES);
  });
});
