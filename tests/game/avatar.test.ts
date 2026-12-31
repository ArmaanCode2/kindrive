// Avatars and seats (P3): pure data checks (no WebGL). The parts table is what P4's ragdolls reuse.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PASSENGER_SEATS } from '../../src/net/protocol';
import {
  AVATAR_PARTS, AvatarInstances, buildAvatarGeometries, EYE_FROM_HIP, NECK, seated, seatEye, seatHip, skinColor,
} from '../../src/render/avatar';
import { DRIVER_EYE } from '../../src/render/cameras';
import { newPosture } from '../../src/render/lookRound';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';

/** The box of a part as its eight corners in seat space. */
function corners(p: (typeof AVATAR_PARTS)[number]): THREE.Vector3[] {
  const a = new THREE.Vector3(...p.a), b = new THREE.Vector3(...p.b);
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

describe('avatar parts', () => {
  it('has a head, a torso and arms, in eleven parts', () => {
    const names = AVATAR_PARTS.map((p) => p.name);
    expect(names).toContain('head');
    expect(names).toContain('torso');
    expect(names.filter((n) => n.includes('Arm') || n.includes('forearm'))).toHaveLength(4);
    expect(names).toHaveLength(11);
  });

  it('puts the eye inside the head (the cockpit camera sits there with the own avatar hidden)', () => {
    const head = AVATAR_PARTS.find((p) => p.name === 'head')!;
    const c = corners(head);
    const box = new THREE.Box3().setFromPoints(c);
    expect(box.containsPoint(new THREE.Vector3(EYE_FROM_HIP.x, EYE_FROM_HIP.y, EYE_FROM_HIP.z))).toBe(true);
    // The head turns about the neck, which sits at the head's lower end.
    expect(NECK.y).toBeLessThan(EYE_FROM_HIP.y);
  });

  it('fits every seat: head under the roof, feet above the floor, inside the doors', () => {
    expect(SHAPES.brz.seats).toHaveLength(PASSENGER_SEATS + 1);
    // As they are drawn there: in low cars they are a little smaller, in a race car they lean back with their legs out ahead.
    const way = new THREE.Matrix4();
    for (const id of CAR_IDS) for (const seat of SHAPES[id].seats.keys()) {
      seated(id, seat, newPosture(), way);
      for (const p of AVATAR_PARTS) {
        for (const c of corners(p)) {
          const { x, y, z } = c.applyMatrix4(way);
          expect(y).toBeLessThan(SHAPES[id].height - ORIGIN + 0.01); // (under the roof itself: playerModels.test.ts)
          expect(y).toBeGreaterThan(-0.48); // floor, 9 cm above the road
          expect(Math.abs(x)).toBeLessThan(0.83); // door panels
          expect(z).toBeGreaterThan(-1.4); // rear of the cabin
        }
      }
    }
  });

  it('seats the driver at the cockpit camera\'s eye', () => {
    const eye = seatEye('brz', 0, new THREE.Vector3());
    expect(eye.distanceTo(DRIVER_EYE)).toBeLessThan(1e-9);
    const rear = seatEye('brz', 3, new THREE.Vector3());
    expect(rear.x).toBeLessThan(0); // right side (+X is left)
    expect(rear.z).toBeLessThan(eye.z - 0.5);
    // Rear seats look between the front headrests (cockpit headrests at x = +-0.37, ~0.13 m half-width).
    expect(Math.abs(rear.x)).toBeLessThan(0.37 - 0.13);
    expect(Math.abs(seatEye('brz', 2, new THREE.Vector3()).x)).toBeLessThan(0.37 - 0.13);
  });

  it('builds the body with and without arms, and a head around the neck pivot', () => {
    const g = buildAvatarGeometries();
    const verts = (geo: THREE.BufferGeometry) => geo.getAttribute('position').count;
    expect(verts(g.full)).toBe(verts(g.torsoLegs) + verts(g.arms));
    expect(g.head.getAttribute('color')).toBeTruthy();
    g.head.computeBoundingBox();
    expect(g.head.boundingBox!.min.y).toBeGreaterThan(-0.06); // the neck begins inside the collar
    expect(g.head.boundingBox!.max.y).toBeLessThan(0.3);
  });

  it('gives every slot a skin tone', () => {
    for (let i = 0; i < 8; i++) expect(skinColor(i)).toBeGreaterThan(0);
  });

  it('places instances without allocating new matrices per call', () => {
    const parent = new THREE.Group();
    const inst = new AvatarInstances(parent, new THREE.MeshBasicMaterial({ vertexColors: true }), 4, true);
    const car = new THREE.Matrix4().makeTranslation(10, 0, 20);
    inst.begin();
    inst.add(car, 0, 3, 0.5, 0.1, false, 0xff0000);
    inst.add(car, 2, 5, 0, 0, true, 0x00ff00);
    inst.add(car, 1, 6, 0, 0, true, 0x0000ff);
    inst.add(car, 3, 7, 0, 0, true, 0xffffff);
    inst.add(car, 3, 7, 0, 0, true, 0xffffff); // over capacity: ignored
    inst.end();
    expect(inst.body.count).toBe(4);
    expect(inst.head.count).toBe(4);
    expect(inst.arms!.count).toBe(3); // the driver's arms are the cockpit's
    const m = new THREE.Matrix4();
    inst.body.getMatrixAt(0, m);
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    expect(pos.x).toBeCloseTo(10 + seatHip('brz', 0)[0], 5); // float32 instance buffer
    expect(pos.z).toBeCloseTo(20 + seatHip('brz', 0)[2], 5);
  });
});
