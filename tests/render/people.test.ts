// The characters (src/render/people): light enough, in the seat of every car with room for the head, whole when they are thrown about,
// and never in the way of the driver of before.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { AVATAR_PARTS, NECK_J } from '../../src/game/body';
import { CHARACTERS_ON, LOOK_IDS, lookNamed, type CharacterId } from '../../src/game/characters';
import { AvatarInstances, headUp, personLevel, seated, seatSize } from '../../src/render/avatar';
import { leanBack, newPosture } from '../../src/render/lookRound';
import { hasPerson, isCharacter, loadPerson, personPack, personShapes, type PersonLevel } from '../../src/render/people';
import { playerCar } from '../../src/render/playerModels';
import { partRestPose, RagdollView } from '../../src/render/ragdollView';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();

const WHO = LOOK_IDS.filter(isCharacter) as CharacterId[], LEVELS = [0, 1, 2] as const, both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
beforeAll(async () => { expect(WHO.some((id) => hasPerson(id))).toBe(false); await Promise.all(WHO.map(loadPerson)); }, 60000);
const points = (g: THREE.BufferGeometry): THREE.Vector3[] => { const p = g.getAttribute('position'), seen = new Set<number>(g.index!.array as unknown as number[]); return [...seen].map((i) => new THREE.Vector3().fromBufferAttribute(p, i)); };

describe.runIf(CHARACTERS_ON).each(WHO)('%s', (id) => {
  it('gets lighter from level to level', () => {
    const n = LEVELS.map((l) => personShapes(id, l).skinned.index!.count / 3);
    expect(n[0]).toBeLessThan(33000); expect(n[1]).toBeLessThan(15000); expect(n[2]).toBeLessThan(7000); expect(n[0]).toBeGreaterThan(n[1]); expect(n[1]).toBeGreaterThan(n[2]);
  });
  it('is made soundly: every point has a colour, looks somewhere, and is held by parts that hang together', () => {
    for (const l of LEVELS) {
      const g = personShapes(id, l).skinned, n = g.getAttribute('position').count, normal = g.getAttribute('normal'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight'); let last = 0;
      for (const i of g.index!.array) last = Math.max(last, i);
      expect(last).toBeLessThan(n); expect(g.getAttribute('color').count).toBe(n);
      for (let i = 0; i < n; i += 7) { expect(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1)).toBeLessThan(0.03); expect(weight.getX(i) + weight.getY(i)).toBeCloseTo(1, 2); expect(Math.max(bone.getX(i), bone.getY(i))).toBeLessThan(AVATAR_PARTS.length); }
      const s = personShapes(id, l); expect(s.full.index!.count + s.head.index!.count).toBe(g.index!.count); expect(s.torsoLegs.index!.count + s.arms.index!.count).toBe(s.full.index!.count);
    }
  });
  it('fits every seat of every car: under the roof, over the floor, between the doors', () => {
    const { head, full } = personShapes(id, 1), top = points(head).filter((p) => p.y > 0.66), whole = points(full), at = new THREE.Vector3(), way = new THREE.Matrix4();
    const tight = new Map<string, number>(); // (every seat that is too low, with how much is missing, mm)
    for (const car of CAR_IDS) {
      const c = playerCar(car, 2), roof = [c.body, c.glass].map((g) => new THREE.Mesh(g, both)), ray = new THREE.Raycaster();
      for (const [seat, hip] of SHAPES[car].seats.entries()) {
        const size = seatSize(car, seat); seated(car, seat, newPosture(), way); expect(Math.min(...whole.map((p) => at.copy(p).applyMatrix4(way).y)), car).toBeGreaterThan(-0.5);
        // Straight ahead and looking to either side.
        for (const yaw of [0, 0.7, -0.7]) for (let i = 0; i < top.length; i += Math.ceil(top.length / 60)) {
          const p = top[i].clone().sub(new THREE.Vector3(...NECK_J)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw).add(new THREE.Vector3(...NECK_J)).multiplyScalar(size), at = new THREE.Vector3(p.x + hip[0], p.y + hip[1] + ORIGIN + headUp(car, seat), p.z + hip[2] - leanBack(car, seat));
          expect(Math.abs(at.x), `${car}: beside the seat`).toBeLessThan(SHAPES[car].width / 2 - 0.05);
          ray.set(new THREE.Vector3(at.x, 3, at.z), new THREE.Vector3(0, -1, 0)); // (from above: the first thing is the roof, not a headrest)
          const over = ray.intersectObjects(roof)[0];
          const short = over ? at.y + 0.005 - over.point.y : 9, key = `${car} ${seat}`;
          if (short > 0) tight.set(key, Math.max(tight.get(key) ?? 0, Math.round(short * 1000)));
        }
      }
    }
    expect([...tight]).toEqual([]);
  });
  it('stays whole when thrown about: no triangle is pulled long', () => {
    const view = new RagdollView(new THREE.Group()), bend = (i: number, a: number, s: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(a * Math.sin(i * 2.1 + s), 0.5 * a * Math.cos(i * 1.3 + s), 0.4 * a * Math.sin(i + s)));
    view.assign(1, 3, 0xff0000, id);
    // Every part turned about the joint it hangs on, as a body falls: first the trunk, then what hangs on it.
    const up: Record<string, string> = { torso: 'pelvis', head: 'torso', upperArmL: 'torso', upperArmR: 'torso', forearmL: 'upperArmL', forearmR: 'upperArmR', thighL: 'pelvis', thighR: 'pelvis', shinL: 'thighL', shinR: 'thighR' };
    for (const level of LEVELS) for (const s of [0, 2]) {
      view.level = level as PersonLevel;
      const world = new Map<string, THREE.Matrix4>(), parts = AVATAR_PARTS.map((p, i) => {
        const j = new THREE.Vector3(...p.a), m = (world.get(up[p.name]) ?? new THREE.Matrix4()).clone().multiply(new THREE.Matrix4().makeTranslation(j)).multiply(new THREE.Matrix4().makeRotationFromQuaternion(bend(i, 0.75, s))).multiply(new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)); world.set(p.name, m);
        const r = partRestPose(i, { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }), at = new THREE.Vector3(r.x, r.y, r.z).applyMatrix4(m), q = new THREE.Quaternion().setFromRotationMatrix(m).multiply(new THREE.Quaternion(r.qx, r.qy, r.qz, r.qw));
        return { x: at.x, y: at.y, z: at.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
      });
      view.draw([{ id: 1, seat: 0, parts }], 1, 1);
      const mesh = view.meshes[0], g = mesh.geometry, rest = g.getAttribute('position'), t = g.index!; expect(g).toBe(personShapes(id, level).skinned);
      mesh.skeleton.update(); const a = [0, 1, 2].map(() => new THREE.Vector3()), b = [0, 1, 2].map(() => new THREE.Vector3()); let worst = 0;
      for (let i = 0; i < t.count; i += 3) { for (const k of [0, 1, 2]) { a[k].fromBufferAttribute(rest, t.getX(i + k)); mesh.applyBoneTransform(t.getX(i + k), b[k].copy(a[k])); } for (const k of [0, 1, 2]) worst = Math.max(worst, b[k].distanceTo(b[(k + 1) % 3]) - a[k].distanceTo(a[(k + 1) % 3])); }
      expect(worst, `level ${level}`).toBeLessThan(0.12);
    }
  });
  it('has arms and hands of its own for the first person', () => {
    const p = personPack(id)!; expect(p.hand).toHaveLength(3); expect(p.sleeve[p.sleeve.length - 1].to).toBe(1);
    p.sleeve.forEach((r, i) => { expect(r.to).toBeGreaterThan(i ? p.sleeve[i - 1].to : 0); expect(r.wide).toBeGreaterThan(0.6); expect(r.wide).toBeLessThan(2); });
  });
});

describe.runIf(CHARACTERS_ON)('the people in the seats', () => {
  const add = (all: AvatarInstances, look: 'driver' | CharacterId, level: PersonLevel): void => all.add(new THREE.Matrix4(), 0, 2, 0.3, 0.1, true, 0x2244aa, 'brz', look, level);
  it('are the driver until the character is ready, then the character, in as much detail as there is', () => {
    const root = new THREE.Group(), all = new AvatarInstances(root, new THREE.MeshLambertMaterial(), 8, true), id = WHO[0];
    all.begin(); add(all, id, 0); all.end(); expect(all.body.count).toBe(1); expect(root.children).toHaveLength(3);
    all.prepare(id, 2); all.prepare(id, 2); expect(root.children).toHaveLength(6);
    all.begin(); add(all, id, 0); add(all, 'driver', 0); all.end(); expect(all.body.count).toBe(1); expect((root.children[3] as THREE.InstancedMesh).count).toBe(1);
    all.prepare(id, 0); all.begin(); add(all, id, 0); add(all, id, 2); all.end(); expect(all.body.count).toBe(0); expect((root.children[3] as THREE.InstancedMesh).count).toBe(1); expect((root.children[6] as THREE.InstancedMesh).count).toBe(1);
  });
  it('are drawn with fewer triangles from further away, and never finer than the quality level', () => {
    expect([personLevel(0, 3), personLevel(0, 20), personLevel(0, 60)]).toEqual([0, 1, 2]); expect([personLevel(1, 3), personLevel(2, 3)]).toEqual([1, 2]);
  });
  it('a head turns about the neck, wherever it was modelled', () => {
    const root = new THREE.Group(), all = new AvatarInstances(root, new THREE.MeshLambertMaterial(), 8, true), id = WHO[0], m = new THREE.Matrix4(); all.prepare(id, 2); all.begin(); add(all, id, 2); all.end();
    (root.children[5] as THREE.InstancedMesh).getMatrixAt(0, m); const hip = SHAPES.brz.seats[0], neck = new THREE.Vector3(...NECK_J).applyMatrix4(m); expect(neck.distanceTo(new THREE.Vector3(...hip).addScaledVector(new THREE.Vector3(...NECK_J), seatSize('brz', 0)))).toBeLessThan(1e-6);
  });
});

it.runIf(CHARACTERS_ON)('only names we know are somebody', () => {
  expect(CHARACTERS_ON).toBe(true); for (const id of LOOK_IDS) expect(lookNamed(id)).toBe(id);
  for (const v of ['omen', '__proto__', 7, null, undefined, {}]) expect(lookNamed(v)).toBeUndefined();
});
