// Ragdolls (P4, plan 5.5): the people thrown out of a crashed car, drawn from the simulation's ragdoll
// part poses. Every part of every ragdoll, plus the hair and nose boxes on each head, is one instance
// of a single unit-box InstancedMesh: 8 ragdolls x 13 boxes cost one draw call (plus one in the shadow
// pass on tiers with shadow maps). The material is the avatars' (Lambert with vertex colours), so no
// new shader is compiled at the moment of a crash. Colours match the seated avatar: shirt in the
// player's colour, trousers a dark shade of it, head in a skin tone.
//
// Part frame (the contract with the physics side): ragdoll part i is AVATAR_PARTS[i]; its pose is the
// rigid body's, whose frame is the part box's own: origin at the box centre (midpoint of joints a and
// b), +Z along a->b, +X the car's X made perpendicular to Z, +Y = Z x X (boxFrame in avatar.ts). The
// box is w x h x boxLength(a, b, pad) in that frame. seatedPartPoses() gives the poses of a person
// sitting in a seat; a ragdoll spawned there draws exactly like the avatar it replaces.
//
// Poses are render coordinates (the physics floating origin, like the car's). No allocation per frame.
import * as THREE from 'three';
import type { Pose } from '../game/snapshot';
import { AVATAR_DECOR, AVATAR_PARTS, boxFrame, boxLength, SEAT_HIPS, shadeBox, skinColor } from './avatar';

/** One ragdoll as the simulation's snapshot lists it (snapshot.ragdolls, first snapshot.ragdollCount). */
export interface RagdollPoses {
  /** Ragdoll id (from sim.ejectOccupants); the view's assign() maps it to a player. */
  id: number;
  seat: number;
  /** Part poses at the latest physics step, AVATAR_PARTS order. */
  parts: readonly Pose[];
  /** The step before, for interpolation (optional: without it the latest poses are drawn). */
  prev?: readonly Pose[];
}

/** Most ragdolls drawn at once, and the Low tier's cap (the simulation keeps the same caps). */
export const RAGDOLL_CAP = 8;
export const RAGDOLL_CAP_LOW = 4;
/** Boxes per ragdoll: the body parts plus the head's decoration boxes. */
export const RAGDOLL_BOXES = AVATAR_PARTS.length + AVATAR_DECOR.length;
/** A neutral shirt for a ragdoll nobody was assigned to. */
const UNASSIGNED_SHIRT = 0x8a8f96;
/** How many ragdoll -> player assignments are remembered (oldest forgotten first). */
const ASSIGN_SLOTS = 16;

const HEAD_PART = AVATAR_PARTS.findIndex((p) => p.kind === 'head');

// Rest frames of the parts in seat space, and each box's local transform (scale, and for the decor
// boxes their place on the head) relative to the frame it moves with. Built once at load.
const REST_POS: THREE.Vector3[] = [];
const REST_ROT: THREE.Quaternion[] = [];
/** Instance matrix = moving frame x BOX_LOCAL[k], for k < RAGDOLL_BOXES. */
const BOX_LOCAL: THREE.Matrix4[] = [];
/** The part whose frame box k moves with. */
const BOX_PART: number[] = [];
{
  const m = new THREE.Matrix4(), s = new THREE.Vector3();
  for (const p of AVATAR_PARTS) {
    boxFrame(p.a, p.b, m);
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion();
    m.decompose(pos, rot, s);
    REST_POS.push(pos);
    REST_ROT.push(rot);
    BOX_LOCAL.push(new THREE.Matrix4().makeScale(p.w, p.h, boxLength(p.a, p.b, p.pad)));
    BOX_PART.push(BOX_LOCAL.length - 1);
  }
  const head = AVATAR_PARTS[HEAD_PART];
  const headInv = boxFrame(head.a, head.b, new THREE.Matrix4()).invert();
  for (const d of AVATAR_DECOR) {
    const local = boxFrame(d.a, d.b, new THREE.Matrix4()).premultiply(headInv)
      .multiply(new THREE.Matrix4().makeScale(d.w, d.h, boxLength(d.a, d.b, d.pad)));
    BOX_LOCAL.push(local);
    BOX_PART.push(HEAD_PART);
  }
}

/** Part `i`'s body frame for a person seated in a seat, in seat space (origin at the seat's hip point). */
export function partRestPose(i: number, out: Pose): Pose {
  const p = REST_POS[i], q = REST_ROT[i];
  out.x = p.x; out.y = p.y; out.z = p.z;
  out.qx = q.x; out.qy = q.y; out.qz = q.z; out.qw = q.w;
  return out;
}

const sQ = new THREE.Quaternion();
const sQ2 = new THREE.Quaternion();
const sV = new THREE.Vector3();

/**
 * Poses of every part of a person sitting in `seat` of a car whose body origin is at `car` (the frame the
 * physics would spawn a ragdoll in). Writes into `out` (AVATAR_PARTS order) and returns it.
 */
export function seatedPartPoses(car: Pose, seat: number, out: Pose[]): Pose[] {
  const hip = SEAT_HIPS[seat] ?? SEAT_HIPS[0];
  sQ.set(car.qx, car.qy, car.qz, car.qw);
  for (let i = 0; i < AVATAR_PARTS.length && i < out.length; i++) {
    sV.copy(REST_POS[i]).add(hip).applyQuaternion(sQ);
    sQ2.copy(sQ).multiply(REST_ROT[i]);
    const o = out[i];
    o.x = car.x + sV.x; o.y = car.y + sV.y; o.z = car.z + sV.z;
    o.qx = sQ2.x; o.qy = sQ2.y; o.qz = sQ2.z; o.qw = sQ2.w;
  }
  return out;
}

/** The pelvis position (interpolated like the drawing), for the ragdoll camera. */
export function ragdollPelvis(r: RagdollPoses, alpha: number, out: { x: number; y: number; z: number }): typeof out {
  const c = r.parts[0];
  const p = r.prev && alpha < 1 ? r.prev[0] : null;
  if (!c) return out;
  if (p) {
    const a = alpha > 0 ? alpha : 0;
    out.x = p.x + (c.x - p.x) * a;
    out.y = p.y + (c.y - p.y) * a;
    out.z = p.z + (c.z - p.z) * a;
  } else {
    out.x = c.x; out.y = c.y; out.z = c.z;
  }
  return out;
}

const finitePose = (p: Pose | undefined) =>
  !!p && Number.isFinite(p.x + p.y + p.z + p.qx + p.qy + p.qz + p.qw);

export class RagdollView {
  readonly mesh: THREE.InstancedMesh;
  readonly capacity: number;
  private cap: number;
  private n = 0;
  private readonly ids = new Int32Array(ASSIGN_SLOTS).fill(-1);
  private readonly players = new Int32Array(ASSIGN_SLOTS);
  private readonly shirts = new Int32Array(ASSIGN_SLOTS);
  private nextSlot = 0;
  // Scratch.
  private readonly frames: THREE.Matrix4[] = AVATAR_PARTS.map(() => new THREE.Matrix4());
  private readonly m = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly shirt = new THREE.Color();
  private readonly skin = new THREE.Color();
  private readonly c = new THREE.Color();

  /**
   * `material`: share the avatars' (MeshLambertMaterial with vertexColors) so no new shader is compiled
   * at the first crash; a new one of the same kind by default.
   */
  constructor(parent: THREE.Object3D, material: THREE.Material = new THREE.MeshLambertMaterial({ vertexColors: true }), ragdolls = RAGDOLL_CAP) {
    this.capacity = ragdolls;
    this.cap = ragdolls;
    this.mesh = new THREE.InstancedMesh(shadeBox(new THREE.BoxGeometry(1, 1, 1), 1), material, ragdolls * RAGDOLL_BOXES);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.setColorAt(0, this.c.set(0xffffff)); // creates the colour buffer once
    parent.add(this.mesh);
  }

  /** Most ragdolls drawn (RAGDOLL_CAP_LOW on the Low tier); never above the capacity. */
  setCap(n: number): void {
    this.cap = Math.max(0, Math.min(this.capacity, Math.floor(n)));
  }

  /** Cast into the shadow map (tiers with shadow maps; one more draw call in the shadow pass). */
  setShadows(cast: boolean): void {
    this.mesh.castShadow = cast;
  }

  /** Whose body a ragdoll is (call with the ids sim.ejectOccupants returns): skin tone and shirt colour. */
  assign(ragdollId: number, playerId: number, shirtColor: number): void {
    let slot = this.slotOf(ragdollId);
    if (slot < 0) {
      slot = this.nextSlot;
      this.nextSlot = (this.nextSlot + 1) % ASSIGN_SLOTS;
    }
    this.ids[slot] = ragdollId;
    this.players[slot] = playerId;
    this.shirts[slot] = shirtColor;
  }

  /** Forget an assignment (the ragdoll was released). */
  release(ragdollId: number): void {
    const slot = this.slotOf(ragdollId);
    if (slot >= 0) this.ids[slot] = -1;
  }

  begin(): void {
    this.n = 0;
  }

  /**
   * One ragdoll, interpolated `alpha` of the way from `prev` to `parts` (when prev is given). Returns
   * false if it was not drawn (cap reached, or missing or broken poses).
   */
  add(r: RagdollPoses, alpha: number): boolean {
    if (this.n >= this.cap) return false;
    const parts = r.parts;
    const prev = r.prev && r.prev.length >= AVATAR_PARTS.length && alpha < 1 ? r.prev : null;
    if (parts.length < AVATAR_PARTS.length) return false;
    for (let i = 0; i < AVATAR_PARTS.length; i++) {
      if (!finitePose(parts[i]) || (prev && !finitePose(prev[i]))) return false;
    }
    const a = alpha > 0 ? alpha : 0;
    for (let i = 0; i < AVATAR_PARTS.length; i++) {
      const c = parts[i];
      this.rot.set(c.qx, c.qy, c.qz, c.qw);
      if (prev) {
        const p = prev[i];
        this.pos.set(p.x + (c.x - p.x) * a, p.y + (c.y - p.y) * a, p.z + (c.z - p.z) * a);
        this.qa.set(p.qx, p.qy, p.qz, p.qw);
        this.rot.slerpQuaternions(this.qa, this.rot, a);
      } else {
        this.pos.set(c.x, c.y, c.z);
      }
      this.rot.normalize();
      this.frames[i].compose(this.pos, this.rot, this.one);
    }
    const slot = this.slotOf(r.id);
    const playerId = slot >= 0 ? this.players[slot] : r.id;
    this.shirt.set(slot >= 0 ? this.shirts[slot] : UNASSIGNED_SHIRT);
    this.skin.set(skinColor(playerId));
    const base = this.n * RAGDOLL_BOXES;
    for (let k = 0; k < RAGDOLL_BOXES; k++) {
      this.m.multiplyMatrices(this.frames[BOX_PART[k]], BOX_LOCAL[k]);
      this.mesh.setMatrixAt(base + k, this.m);
      this.mesh.setColorAt(base + k, this.boxColor(k));
    }
    this.n++;
    return true;
  }

  end(): void {
    const count = this.n * RAGDOLL_BOXES;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** begin, add the first `count` of `list`, end. Returns how many were drawn. */
  draw(list: readonly RagdollPoses[], count: number, alpha: number): number {
    this.begin();
    const n = Math.min(count, list.length);
    for (let i = 0; i < n; i++) this.add(list[i], alpha);
    this.end();
    return this.n;
  }

  /** Ragdolls drawn by the last end(). */
  get drawn(): number {
    return this.n;
  }

  private slotOf(id: number): number {
    for (let i = 0; i < ASSIGN_SLOTS; i++) if (this.ids[i] === id) return i;
    return -1;
  }

  private boxColor(k: number): THREE.Color {
    if (k >= AVATAR_PARTS.length) return this.c.copy(this.skin).multiplyScalar(AVATAR_DECOR[k - AVATAR_PARTS.length].shade);
    const p = AVATAR_PARTS[k];
    if (p.kind === 'head') return this.c.copy(this.skin).multiplyScalar(p.shade);
    return this.c.copy(this.shirt).multiplyScalar(p.shade);
  }
}
