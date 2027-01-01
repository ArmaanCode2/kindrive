// Ragdolls (P4, P7C): the people thrown out of a crashed car, drawn from the simulation's ragdoll part poses. Each is one
// smooth body (person.ts) on a skeleton of its eleven parts: one draw call per person (plus one in the shadow pass on
// tiers with shadow maps). The bodies are made once at load, their colours painted when a ragdoll gets its player.
//
// Part frame (the contract with the physics side): ragdoll part i is AVATAR_PARTS[i]; its pose is the
// rigid body's, whose frame is the part box's own: origin at the box centre (midpoint of joints a and
// b), +Z along a->b, +X the car's X made perpendicular to Z, +Y = Z x X (boxFrame in avatar.ts). The
// box is w x h x boxLength(a, b, pad) in that frame. seatedPartPoses() gives the poses of a person
// sitting in a seat; a ragdoll spawned there draws exactly like the avatar it replaces.
//
// Poses are render coordinates (the physics floating origin, like the car's). No allocation per frame.
import * as THREE from 'three';
import type { LookId } from '../game/characters';
import type { Pose } from '../game/snapshot';
import { DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { AVATAR_PARTS, boxFrame, seatHip, skinColor } from './avatar';
import { hasPerson, isCharacter, personShapes, type PersonLevel } from './people';
import { paintPerson, skinnedPerson } from './person';
import { CARS_LAYER } from './scene';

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
/** A neutral shirt for a ragdoll nobody was assigned to. */
const UNASSIGNED_SHIRT = 0x8a8f96;
/** How many ragdoll -> player assignments are remembered (oldest forgotten first). */
const ASSIGN_SLOTS = 16;

// Rest frames of the parts in seat space, and what takes a point of the seated body into them. Built once at load.
const REST_POS: THREE.Vector3[] = [];
const REST_ROT: THREE.Quaternion[] = [];
const INTO_PART: THREE.Matrix4[] = [];
for (const p of AVATAR_PARTS) {
  const m = boxFrame(p.a, p.b, new THREE.Matrix4()), pos = new THREE.Vector3(), rot = new THREE.Quaternion();
  m.decompose(pos, rot, new THREE.Vector3());
  REST_POS.push(pos);
  REST_ROT.push(rot);
  INTO_PART.push(m.clone().invert());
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
export function seatedPartPoses(car: Pose, seat: number, out: Pose[], kind: CarId = DEFAULT_CAR): Pose[] {
  const hip = seatHip(kind, seat);
  sQ.set(car.qx, car.qy, car.qz, car.qw);
  for (let i = 0; i < AVATAR_PARTS.length && i < out.length; i++) {
    sV.copy(REST_POS[i]); sV.x += hip[0]; sV.y += hip[1]; sV.z += hip[2];
    sV.applyQuaternion(sQ);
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

/** One body: its mesh, and its bones, which stand in render coordinates by themselves. */
interface Figure { mesh: THREE.SkinnedMesh; bones: THREE.Bone[]; /** Its own body, the driver's. */ driver: THREE.BufferGeometry; /** Whose colours that wears: ragdoll id, shirt, skin. */ id: number; shirt: number; skin: number }

export class RagdollView {
  readonly capacity: number;
  private readonly figures: Figure[] = [];
  private cap: number;
  private n = 0;
  private readonly ids = new Int32Array(ASSIGN_SLOTS).fill(-1);
  private readonly players = new Int32Array(ASSIGN_SLOTS);
  private readonly shirts = new Int32Array(ASSIGN_SLOTS);
  private readonly looks = new Array<LookId>(ASSIGN_SLOTS).fill('driver');
  /** Detail of the characters for the quality tier. */
  level: PersonLevel = 2;
  private nextSlot = 0;
  // Scratch.
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly shirt = new THREE.Color();
  private readonly skin = new THREE.Color();

  /** `material`: the avatars' (vertex colours, lit by the world); its variant for a skeleton is prepared at load (glass.ts). */
  constructor(parent: THREE.Object3D, material: THREE.Material = new THREE.MeshLambertMaterial({ vertexColors: true }), ragdolls = RAGDOLL_CAP) {
    this.capacity = ragdolls;
    this.cap = ragdolls;
    for (let i = 0; i < ragdolls; i++) {
      const driver = skinnedPerson(), mesh = new THREE.SkinnedMesh(driver, material), bones = AVATAR_PARTS.map(() => new THREE.Bone());
      for (const b of bones) b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
      mesh.bind(new THREE.Skeleton(bones, INTO_PART.map((m) => m.clone())), new THREE.Matrix4());
      mesh.frustumCulled = false; // its box is that of the seated body
      mesh.visible = false;
      mesh.userData.warm = true;
      parent.add(mesh);
      this.figures.push({ mesh, bones, driver, id: -1, shirt: -1, skin: -1 });
    }
  }

  /** The bodies' meshes; the first drawn of them are visible. */
  get meshes(): readonly THREE.SkinnedMesh[] {
    return this.figures.map((f) => f.mesh);
  }

  /** Most ragdolls drawn (RAGDOLL_CAP_LOW on the Low tier); never above the capacity. */
  setCap(n: number): void {
    this.cap = Math.max(0, Math.min(this.capacity, Math.floor(n)));
  }

  /** Cast into the shadow map (tiers with shadow maps; one more draw call in the shadow pass). */
  setShadows(cast: boolean): void {
    for (const f of this.figures) { f.mesh.castShadow = cast; f.mesh.layers.enable(CARS_LAYER); } // (also in the far maps: what is high in the air has its shadow from there)
  }

  /** Whose body a ragdoll is (call with the ids sim.ejectOccupants returns): skin tone and shirt colour, or which character. */
  assign(ragdollId: number, playerId: number, shirtColor: number, look: LookId = 'driver'): void {
    let slot = this.slotOf(ragdollId);
    if (slot < 0) {
      slot = this.nextSlot;
      this.nextSlot = (this.nextSlot + 1) % ASSIGN_SLOTS;
    }
    this.ids[slot] = ragdollId;
    this.players[slot] = playerId;
    this.shirts[slot] = shirtColor;
    this.looks[slot] = look;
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
    const a = alpha > 0 ? alpha : 0, f = this.figures[this.n];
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
      f.bones[i].matrixWorld.compose(this.pos, this.rot.normalize(), this.one);
    }
    const slot = this.slotOf(r.id), look = slot >= 0 ? this.looks[slot] : 'driver', character = isCharacter(look) && hasPerson(look);
    f.mesh.geometry = character ? personShapes(look, this.level).skinned : f.driver;
    const skin = skinColor(slot >= 0 ? this.players[slot] : r.id), shirt = slot >= 0 ? this.shirts[slot] : UNASSIGNED_SHIRT;
    if (!character && (f.shirt !== shirt || f.skin !== skin)) {
      f.shirt = shirt;
      f.skin = skin;
      paintPerson(f.driver, this.shirt.set(shirt), this.skin.set(skin));
    }
    f.id = r.id;
    this.n++;
    return true;
  }

  end(): void {
    for (let i = 0; i < this.figures.length; i++) this.figures[i].mesh.visible = i < this.n;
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
}
