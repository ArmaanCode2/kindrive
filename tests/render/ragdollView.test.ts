// Ragdoll drawing (P4, P7C): one smooth body per person on a skeleton of the eleven ragdoll parts. A ragdoll whose parts
// sit at their seated rest poses must look exactly like the seated avatar it replaces.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newPose, type Pose } from '../../src/game/snapshot';
import { AVATAR_PARTS, SEAT_HIPS, skinColor } from '../../src/render/avatar';
import { personMesh, SHADE } from '../../src/render/person';
import { partRestPose, RAGDOLL_CAP, RAGDOLL_CAP_LOW, ragdollPelvis, RagdollView, seatedPartPoses, type RagdollPoses } from '../../src/render/ragdollView';

const shownBodies = (view: RagdollView): THREE.SkinnedMesh[] => view.meshes.filter((m) => m.visible);
/** Where the skeleton puts point `i` of a body. */
function placed(mesh: THREE.SkinnedMesh, i: number): THREE.Vector3 {
  mesh.skeleton.update();
  return mesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i));
}
/** Colour of the points of one part (`skin`: of the head's skin, else of the suit) with this shade. */
function colorAt(mesh: THREE.SkinnedMesh, part: string, shade: number, skin = 0): THREE.Color {
  const m = personMesh(), bone = AVATAR_PARTS.findIndex((p) => p.name === part), c = mesh.geometry.getAttribute('color');
  for (let i = 0; i < m.shade.length; i++) if ((m.weight[i * 2] > 0.5 ? m.bone[i * 2] : m.bone[i * 2 + 1]) === bone && m.skin[i] === skin && Math.abs(m.shade[i] - shade) < 1e-6) return new THREE.Color().fromBufferAttribute(c, i);
  throw new Error(`no such point on ${part}`);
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
  it('draws eight people, four on Low', () => {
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
      // The avatar: the seated body placed by car x T(hip) (AvatarInstances.add, head straight ahead).
      const seatM = new THREE.Matrix4().makeTranslation(SEAT_HIPS[seat].x, SEAT_HIPS[seat].y, SEAT_HIPS[seat].z).premultiply(carM), p = personMesh().position;
      for (let i = 0; i < p.length / 3; i += 13) expect(placed(view.meshes[0], i).distanceTo(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).applyMatrix4(seatM))).toBeLessThan(1e-4);
    }
  });

  it('bends like skin: an elbow bent by a right angle opens nowhere and keeps its thickness', () => {
    const view = new RagdollView(new THREE.Group()), r = ragdoll(1, 0, { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }), k = AVATAR_PARTS.findIndex((p) => p.name === 'forearmL'), f = r.parts[k], elbow = new THREE.Vector3(...AVATAR_PARTS[k].a).add(SEAT_HIPS[0]);
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.4), at = new THREE.Vector3(f.x, f.y, f.z).sub(elbow).applyQuaternion(turn).add(elbow), q = turn.multiply(new THREE.Quaternion(f.qx, f.qy, f.qz, f.qw));
    Object.assign(f, { x: at.x, y: at.y, z: at.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
    view.draw([r], 1, 1);
    const m = personMesh(), mesh = view.meshes[0]; let longest = 0;
    for (let i = 0; i < m.index.length; i += 3) { if (!m.arm[m.index[i]]) continue; const [a, b, c] = [0, 1, 2].map((j) => placed(mesh, m.index[i + j])); longest = Math.max(longest, a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)); }
    expect(longest).toBeLessThan(0.13);
  });
});

describe('a person', () => {
  it('is one closed skin of a few thousand triangles, every point held by its parts, all faces outward', () => {
    const m = personMesh(), n = m.shade.length; expect(m.index.length / 3).toBeGreaterThan(1500); expect(m.index.length / 3).toBeLessThan(6500);
    for (let i = 0; i < n; i++) { expect(m.weight[i * 2] + m.weight[i * 2 + 1]).toBeCloseTo(1, 6); expect(m.bone[i * 2]).toBeLessThan(AVATAR_PARTS.length); expect(m.bone[i * 2 + 1]).toBeLessThan(AVATAR_PARTS.length); }
    // The volume a closed skin encloses is positive only if its faces look outward.
    let volume = 0; const p = m.position;
    for (let i = 0; i < m.index.length; i += 3) { const [a, b, c] = [m.index[i] * 3, m.index[i + 1] * 3, m.index[i + 2] * 3]; volume += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
    expect(volume).toBeGreaterThan(0.05); expect(volume).toBeLessThan(0.11); // (a person of 78 kg has 0.075 cubic metres)
  });
  it('fills the boxes physics knows: nothing sticks far out of them', () => {
    const m = personMesh(), v = new THREE.Vector3(), pose = newPose();
    for (let i = 0; i < m.shade.length; i++) { let best = Infinity; AVATAR_PARTS.forEach((part, k) => { partRestPose(k, pose); v.set(m.position[i * 3] - pose.x, m.position[i * 3 + 1] - pose.y, m.position[i * 3 + 2] - pose.z).applyQuaternion(new THREE.Quaternion(-pose.qx, -pose.qy, -pose.qz, pose.qw)); const long = Math.hypot(part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]) / 2 + part.pad; best = Math.min(best, Math.max(Math.abs(v.x) - part.w / 2, Math.abs(v.y) - part.h / 2, Math.abs(v.z) - long)); }); expect(best).toBeLessThan(0.17); }
  });
});

describe('RagdollView', () => {
  it('makes all bodies at load, one draw call each, hidden when there are none', () => {
    const parent = new THREE.Group(), view = new RagdollView(parent);
    expect(parent.children).toHaveLength(8); for (const m of view.meshes) { expect(m.isSkinnedMesh).toBe(true); expect(m.userData.warm).toBe(true); expect(m.frustumCulled).toBe(false); }
    view.begin(); view.end(); expect(shownBodies(view)).toHaveLength(0);
    const list = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ragdoll(i, i % 4));
    expect(view.draw(list, list.length, 1)).toBe(8); expect(shownBodies(view)).toHaveLength(8); expect(parent.children).toHaveLength(8);
    expect(view.draw(list, 2, 1)).toBe(2); expect(shownBodies(view)).toHaveLength(2);
  });

  it('respects the cap (Low: 4) and the count it is given', () => {
    const view = new RagdollView(new THREE.Group());
    view.setCap(RAGDOLL_CAP_LOW);
    const list = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ragdoll(i, 0));
    expect(view.draw(list, 8, 1)).toBe(4);
    expect(shownBodies(view)).toHaveLength(4);
    view.setCap(RAGDOLL_CAP);
    expect(view.draw(list, 3, 1)).toBe(3); // entries past `count` are stale pool slots
    view.setCap(99);
    expect(view.draw(list, 8, 1)).toBe(8); // never above its capacity
  });

  it('wears the suit and the skin of the player it was assigned to', () => {
    const view = new RagdollView(new THREE.Group());
    view.assign(42, 5, 0x3366cc);
    view.draw([ragdoll(42, 0)], 1, 1);
    const mesh = view.meshes[0], suit = new THREE.Color(0x3366cc), skin = new THREE.Color(skinColor(5));
    expect(colorAt(mesh, 'torso', SHADE.suit, 0).getHex()).toBe(suit.getHex()); expect(colorAt(mesh, 'upperArmL', SHADE.suit).getHex()).toBe(suit.getHex());
    expect(colorAt(mesh, 'shinR', SHADE.trousers).b).toBeCloseTo(suit.b * SHADE.trousers, 5); expect(colorAt(mesh, 'forearmL', SHADE.glove).b).toBeCloseTo(suit.b * SHADE.glove, 5);
    expect(colorAt(mesh, 'head', 1, 1).getHex()).toBe(skin.getHex()); expect(colorAt(mesh, 'head', SHADE.hair, 1).r).toBeCloseTo(skin.r * SHADE.hair, 5);
  });

  it('draws unassigned ragdolls in a neutral colour, and forgets the oldest assignment when full', () => {
    const view = new RagdollView(new THREE.Group()), suit = () => colorAt(view.meshes[0], 'torso', SHADE.suit).getHex();
    for (let i = 0; i < 40; i++) view.assign(100 + i, i % 8, 0xff0000);
    view.draw([ragdoll(139, 0)], 1, 1); expect(suit()).toBe(0xff0000);
    view.draw([ragdoll(100, 0)], 1, 1); expect(suit()).not.toBe(0xff0000); // long since overwritten
    view.release(139);
    view.draw([ragdoll(139, 0)], 1, 1); expect(suit()).not.toBe(0xff0000);
  });

  it('interpolates between the previous and current step when given both', () => {
    const view = new RagdollView(new THREE.Group());
    const r = ragdoll(1, 0, { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    const prev = r.parts.map((p) => ({ ...p }));
    for (const p of r.parts) p.x += 1;
    const withPrev: RagdollPoses = { ...r, prev };
    view.draw([withPrev], 1, 0.25);
    const pos = new THREE.Vector3().setFromMatrixPosition(view.meshes[0].skeleton.bones[0].matrixWorld);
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
    expect(shownBodies(view)).toHaveLength(1);
  });
});
