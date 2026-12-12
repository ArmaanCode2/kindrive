// Low-poly people for the seats (P3): 11 body parts (head, torso, pelvis, upper arms, forearms, thighs,
// shins) as boxes between joints, plus hair and a nose on the head so its direction reads from outside.
// AVATAR_PARTS is the shared definition P4's ragdolls reuse (one rigid body per part).
//
// Seat space: origin at the seat's hip point, car axes (+Z forward, +X left, +Y up), metres. Seats are
// given in car-local coordinates relative to the physics body origin, as in the cockpit model; seat 0 is
// the driver's (left-hand drive: +X side), 1 the front passenger's, 2 rear left, 3 rear right.
//
// Drawing: all avatars of a pass share one InstancedMesh for bodies and one for heads (heads turn with
// the player's head direction), so 1 or 8 players cost the same draw calls. Shirts take the player's
// car colour (per-instance colour over white vertex colours); trousers are a dark shade of it; heads take
// a skin tone. Placement reuses scratch objects: no allocation per frame.
import * as THREE from 'three';
import { merge } from './carModel';

import { AVATAR_PARTS, EYE_FROM_HIP_J, NECK_J, SEAT_HIP_POINTS, type AvatarPart, type V3 } from '../game/body';

export { AVATAR_PARTS, type AvatarPart };

/** A box on the head that is not a body part of its own (seat space, like AVATAR_PARTS). */
export interface AvatarDecor { name: string; w: number; h: number; a: V3; b: V3; pad: number; shade: number }

/** Hair and nose: decoration boxes on the head (they move with it; ragdolls draw them too). */
export const AVATAR_DECOR: readonly AvatarDecor[] = [
  // Hair: a cap over the top and back of the head.
  { name: 'hair', w: 0.18, h: 0.2, a: [0, 0.66, 0.09], b: [0, 0.75, 0.115], pad: 0, shade: 0.22 },
  // Nose: shows which way the head points.
  { name: 'nose', w: 0.035, h: 0.045, a: [0, 0.6, 0.2], b: [0, 0.6, 0.24], pad: 0, shade: 0.85 },
];
export const AVATAR_DECOR_BOXES = AVATAR_DECOR.length;

/**
 * The frame of a box spanning joints a..b: origin at the midpoint, +Z along a->b, +X the space's X axis
 * made perpendicular to Z, +Y = Z x X. Box parts are w (X) by h (Y) by boxLength (Z) in this frame.
 * This is also a ragdoll part's body frame (see ragdollView.ts).
 */
export function boxFrame(a: V3, b: V3, out: THREE.Matrix4): THREE.Matrix4 {
  const z = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const x = new THREE.Vector3(1, 0, 0).addScaledVector(z, -z.x).normalize();
  const y = z.clone().cross(x);
  return out.makeBasis(x, y, z).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

/** Length of a part's box along its joints (the joint distance plus padding at both ends). */
export function boxLength(a: V3, b: V3, pad: number): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + pad * 2;
}

/** The head turns about this point (seat space). */
export const NECK = new THREE.Vector3(...NECK_J);
/** Eye position from the hip point; the driver's eye is the cockpit camera's DRIVER_EYE. */
export const EYE_FROM_HIP = new THREE.Vector3(...EYE_FROM_HIP_J);

/** Hip points of seats 0..3, car-local (body origin). */
export const SEAT_HIPS: readonly THREE.Vector3[] = SEAT_HIP_POINTS.map((p) => new THREE.Vector3(...p));

/**
 * Rear seats: the camera leans this far toward the middle (and a little up) to look between the front
 * headrests, which are only ~0.25 m ahead in this compact cabin. Only the camera leans; the rider's own
 * avatar is hidden in their cockpit view, and others see it sitting upright.
 */
const REAR_LEAN_X = 0.2;
const REAR_LEAN_Y = 0.03;

/** Eye of a seat, car-local (the cockpit camera position for whoever sits there). */
export function seatEye(seat: number, out: THREE.Vector3): THREE.Vector3 {
  const s = Math.max(0, Math.min(SEAT_HIPS.length - 1, seat));
  out.copy(SEAT_HIPS[s]).add(EYE_FROM_HIP);
  if (s >= 2) {
    out.x -= Math.sign(out.x) * REAR_LEAN_X;
    out.y += REAR_LEAN_Y;
  }
  return out;
}

const SKIN_TONES = [0xe9bc98, 0xc98e66, 0xa36b45, 0x7a4b30, 0xf0cfb0, 0x5c3a26, 0xd8a47c, 0xb98058];

export function skinColor(playerId: number): number {
  return SKIN_TONES[((playerId % SKIN_TONES.length) + SKIN_TONES.length) % SKIN_TONES.length];
}

const LIGHT = new THREE.Vector3(0.25, 0.9, 0.35).normalize();

/** A box from a to b (cross section w x h) with baked shading, in the space `a`/`b` are given in. */
function partBox(a: V3, b: V3, w: number, h: number, pad: number, shade: number, offset?: THREE.Vector3): THREE.BufferGeometry {
  const m = boxFrame(a, b, new THREE.Matrix4());
  if (offset) m.premultiply(new THREE.Matrix4().makeTranslation(-offset.x, -offset.y, -offset.z));
  return shadeBox(new THREE.BoxGeometry(w, h, boxLength(a, b, pad)).applyMatrix4(m), shade);
}

/** Non-indexed copy of a box with baked shading (shade x fake directional light) as vertex colours. */
export function shadeBox(box: THREE.BufferGeometry, shade: number): THREE.BufferGeometry {
  const g = box.toNonIndexed();
  g.deleteAttribute('uv');
  const nrm = g.getAttribute('normal');
  const cols = new Float32Array(nrm.count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < nrm.count; i++) {
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const k = shade * (0.62 + 0.38 * Math.max(0, n.dot(LIGHT)));
    cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

export interface AvatarGeometries {
  /** Pelvis, torso and legs (seat space). */
  torsoLegs: THREE.BufferGeometry;
  /** Upper arms and forearms (seat space). */
  arms: THREE.BufferGeometry;
  /** Everything but the head. */
  full: THREE.BufferGeometry;
  /** Head with hair and nose, around the neck pivot (origin = NECK). */
  head: THREE.BufferGeometry;
}

let shared: AvatarGeometries | null = null;

export function buildAvatarGeometries(): AvatarGeometries {
  if (shared) return shared;
  const of = (kind: AvatarPart['kind']) =>
    AVATAR_PARTS.filter((p) => p.kind === kind).map((p) => partBox(p.a, p.b, p.w, p.h, p.pad, p.shade));
  const body = of('body');
  const arms = of('arm');
  const h = AVATAR_PARTS.find((p) => p.kind === 'head')!;
  const head = merge([
    partBox(h.a, h.b, h.w, h.h, h.pad, h.shade, NECK),
    ...AVATAR_DECOR.map((d) => partBox(d.a, d.b, d.w, d.h, d.pad, d.shade, NECK)),
  ]);
  shared = { torsoLegs: merge(body), arms: merge(arms), full: merge([...body, ...arms]), head };
  return shared;
}

/**
 * All avatars of one pass. `splitArms`: arms in their own mesh, so the driver's can be left out in the
 * cockpit pass (the cockpit model's arms hold the wheel there).
 */
export class AvatarInstances {
  readonly body: THREE.InstancedMesh;
  readonly arms: THREE.InstancedMesh | null;
  readonly head: THREE.InstancedMesh;
  private nBody = 0;
  private nArms = 0;
  private readonly seatM = new THREE.Matrix4();
  private readonly headM = new THREE.Matrix4();
  private readonly rotM = new THREE.Matrix4();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly shirt = new THREE.Color();
  private readonly skin = new THREE.Color();

  constructor(parent: THREE.Object3D, material: THREE.Material, readonly capacity: number, splitArms: boolean) {
    const g = buildAvatarGeometries();
    const mesh = (geo: THREE.BufferGeometry) => {
      const im = new THREE.InstancedMesh(geo, material, capacity);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.setColorAt(0, this.shirt.set(0xffffff)); // creates the colour buffer once
      parent.add(im);
      return im;
    };
    this.body = mesh(splitArms ? g.torsoLegs : g.full);
    this.arms = splitArms ? mesh(g.arms) : null;
    this.head = mesh(g.head);
  }

  begin(): void {
    this.nBody = this.nArms = 0;
  }

  /**
   * One person in `seat` of a car whose car-local -> parent transform is `car`. Head yaw/pitch relative to
   * the car (yaw positive = left, pitch positive = up). `withArms` only matters with split arms.
   */
  add(car: THREE.Matrix4, seat: number, playerId: number, yaw: number, pitch: number, withArms: boolean, shirtColor: number): void {
    const i = this.nBody;
    if (i >= this.capacity) return;
    this.nBody++;
    const hip = SEAT_HIPS[seat] ?? SEAT_HIPS[0];
    this.seatM.makeTranslation(hip.x, hip.y, hip.z).premultiply(car);
    this.shirt.set(shirtColor);
    this.body.setMatrixAt(i, this.seatM);
    this.body.setColorAt(i, this.shirt);
    if (this.arms && withArms) {
      this.arms.setMatrixAt(this.nArms, this.seatM);
      this.arms.setColorAt(this.nArms, this.shirt);
      this.nArms++;
    }
    // Pitch up turns the face toward +Y: a negative rotation about +X for a +Z-facing head.
    this.euler.set(-(Number.isFinite(pitch) ? pitch : 0), Number.isFinite(yaw) ? yaw : 0, 0);
    this.rotM.makeRotationFromEuler(this.euler).setPosition(NECK);
    this.headM.multiplyMatrices(this.seatM, this.rotM);
    this.head.setMatrixAt(i, this.headM);
    this.head.setColorAt(i, this.skin.set(skinColor(playerId)));
  }

  end(): void {
    this.finish(this.body, this.nBody);
    this.finish(this.head, this.nBody);
    if (this.arms) this.finish(this.arms, this.nArms);
  }

  private finish(im: THREE.InstancedMesh, n: number): void {
    im.count = n;
    im.visible = n > 0;
    if (n > 0) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
