// The people in the seats (P3, P7C): one smooth body (person.ts) and a head that turns the way each player looks. The joints
// are those of AVATAR_PARTS, which the ragdolls share (one rigid body per part).
//
// Seat space: origin at the seat's hip point, car axes (+Z forward, +X left, +Y up), metres. Seats are
// given in car-local coordinates relative to the physics body origin, as in the cockpit model; seat 0 is
// the driver's (left-hand drive: +X side), 1 the front passenger's, 2 rear left, 3 rear right.
//
// Drawing: all avatars of a pass share one InstancedMesh for bodies and one for heads (heads turn with
// the player's head direction), so 1 or 8 players cost the same draw calls. Suits take the player's
// car colour (per-instance colour over the shades of person.ts); heads take a skin tone. Placement reuses scratch
// objects: no allocation per frame. Characters (people/) come with meshes and colours of their own and sit on the same joints.
import * as THREE from 'three';
import { AVATAR_PARTS, EYE_FROM_HIP_J, NECK_J, type AvatarPart, type V3 } from '../game/body';
import { LOOK_IDS, type CharacterId, type LookId } from '../game/characters';
import { DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';
import { leanBack, legsUp, newPosture, posture, type Posture } from './lookRound';
import { personShapes, type PersonLevel } from './people';
import { personPart } from './person';
import { moving, showInstances } from './uploads';

export { AVATAR_PARTS, type AvatarPart };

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

/** Hip point of a seat (0..3) of a car, car-local (body origin). */
export const seatHip = (car: CarId, seat: number): V3 => SHAPES[car].seats[seat] ?? SHAPES[car].seats[0];

/**
 * Rear seats: the camera leans this far toward the middle (and a little up) to look between the front
 * headrests, which are only ~0.25 m ahead in this compact cabin. Only the camera leans; the rider's own
 * avatar is hidden in their cockpit view, and others see it sitting upright.
 */
const REAR_LEAN_X = 0.2;
const REAR_LEAN_Y = 0.03;
/** A bar of a cage across the car just before those in the back: they look so much lower, under it, m. */
const UNDER_BAR: Partial<Record<CarId, number>> = { amg: 0.015 };

/** Eye of a seat, car-local (the cockpit camera position for whoever sits there). */
export function seatEye(car: CarId, seat: number, out: THREE.Vector3): THREE.Vector3 {
  const hip = seatHip(car, seat);
  out.set(hip[0], hip[1], hip[2]).add(EYE_FROM_HIP);
  out.z -= (leanBack(car, seat) * EYE_FROM_HIP.y) / NECK.y;
  if (seat >= 2) {
    out.x -= Math.sign(out.x) * REAR_LEAN_X;
    out.y += REAR_LEAN_Y - (UNDER_BAR[car] ?? 0);
  }
  return out;
}

/** How much higher the head of somebody is drawn than on an upright body, m: what is ahead of the hips lies higher (legsUp), and the neck is a little ahead of them. */
export const headUp = (car: CarId, seat: number): number => seatSize(car, seat) * legsUp(car, seat) * NECK.z;

/**
 * Somebody's place in a seat, car-local: how their body is drawn. Who looks round leans over from the hips, until the neck is where
 * the posture has it, and turns the shoulders: one goes back, the other forward. The knees stay where they are, or they would go through the door.
 */
export function seated(car: CarId, seat: number, p: Posture, out: THREE.Matrix4): THREE.Matrix4 {
  const hip = seatHip(car, seat), size = seatSize(car, seat), leant = leanBack(car, seat);
  out.makeScale(size, size, size).setPosition(hip[0], hip[1], hip[2]);
  if (leant) out.elements[6] = -leant / NECK.y;
  out.elements[9] = size * legsUp(car, seat);
  if (p.share > 0 || p.neckZ !== 0) { const e = out.elements; e[2] = -size * Math.tan(p.body); e[4] = p.neckX / NECK.y; e[6] = (p.neckZ - leant) / NECK.y; }
  return out;
}

const SKIN_TONES = [0xe9bc98, 0xc98e66, 0xa36b45, 0x7a4b30, 0xf0cfb0, 0x5c3a26, 0xd8a47c, 0xb98058];

export function skinColor(playerId: number): number {
  return SKIN_TONES[((playerId % SKIN_TONES.length) + SKIN_TONES.length) % SKIN_TONES.length];
}

const LIGHT = new THREE.Vector3(0.25, 0.9, 0.35).normalize();

export interface AvatarGeometries {
  /** Pelvis, torso and legs (seat space). */
  torsoLegs: THREE.BufferGeometry;
  /** Upper arms and forearms (seat space). */
  arms: THREE.BufferGeometry;
  /** Everything but the head. */
  full: THREE.BufferGeometry;
  /** Head and neck, around the neck pivot (origin = NECK). */
  head: THREE.BufferGeometry;
}

let shared: AvatarGeometries | null = null;

export function buildAvatarGeometries(): AvatarGeometries {
  if (shared) return shared;
  shared = {
    torsoLegs: personPart((i, m) => !m.skin[i] && !m.arm[i], [0, 0, 0], LIGHT),
    arms: personPart((i, m) => m.arm[i] === 1, [0, 0, 0], LIGHT),
    full: personPart((i, m) => !m.skin[i], [0, 0, 0], LIGHT),
    head: personPart((i, m) => m.skin[i] === 1, NECK_J, LIGHT),
  };
  return shared;
}

/** What one kind of person is drawn with in one pass. */
interface Set3 { body: THREE.InstancedMesh; arms: THREE.InstancedMesh | null; head: THREE.InstancedMesh; bodies: number; armed: number }

/** Below this distance from the camera a character is drawn at the tier's own level, m; further away with fewer triangles. */
const NEAR = 11, MIDDLE = 28;
/** The level to draw a character with: `finest` is the tier's (0 High to 2 Low). */
export const personLevel = (finest: number, distance: number): PersonLevel => Math.min(2, Math.max(finest, distance < NEAR ? 0 : distance < MIDDLE ? 1 : 2)) as PersonLevel;

/**
 * All avatars of one pass. `splitArms`: arms in their own mesh, so the driver's can be left out in the
 * cockpit pass (the cockpit model's arms hold the wheel there). Characters (people/) have meshes of their own, made when the
 * first one sits down; one that is not here yet is drawn as the driver.
 */
export class AvatarInstances {
  /** The drivers. */
  readonly body: THREE.InstancedMesh;
  readonly arms: THREE.InstancedMesh | null;
  readonly head: THREE.InstancedMesh;
  /** What a character's own colours are taken times: beside us in the car there is less light than on the road. */
  private readonly white: number;
  private readonly drivers: Set3;
  private readonly all: Set3[];
  private readonly characters = new Map<string, Set3>();
  private readonly posture = newPosture();
  private readonly seatM = new THREE.Matrix4();
  private readonly headM = new THREE.Matrix4();
  private readonly rotM = new THREE.Matrix4();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly at = new THREE.Vector3();
  private readonly shirt = new THREE.Color();
  private readonly skin = new THREE.Color();

  constructor(private readonly parent: THREE.Object3D, private readonly material: THREE.Material, readonly capacity: number, private readonly splitArms: boolean) {
    this.white = splitArms ? 0xc2c3c8 : 0xffffff;
    const g = buildAvatarGeometries();
    this.drivers = this.set(splitArms ? g.torsoLegs : g.full, g.arms, g.head);
    this.all = [this.drivers];
    this.body = this.drivers.body; this.arms = this.drivers.arms; this.head = this.drivers.head;
  }

  private set(body: THREE.BufferGeometry, arms: THREE.BufferGeometry, head: THREE.BufferGeometry): Set3 {
    const mesh = (geo: THREE.BufferGeometry): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(geo, this.material, this.capacity);
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.setColorAt(0, this.shirt.set(0xffffff)); // creates the colour buffer once
      this.parent.add(moving(im));
      return im;
    };
    return { body: mesh(body), arms: this.splitArms ? mesh(arms) : null, head: mesh(head), bodies: 0, armed: 0 };
  }

  /** The meshes of a character at a level, made ready before it is needed. */
  prepare(look: CharacterId, level: PersonLevel): void {
    const key = `${look} ${level}`;
    if (this.characters.has(key)) return;
    const g = personShapes(look, level), s = this.set(this.splitArms ? g.torsoLegs : g.full, g.arms, g.head);
    this.characters.set(key, s);
    this.all.push(s);
  }

  begin(): void {
    for (const s of this.all) s.bodies = s.armed = 0;
  }

  /**
   * One person in `seat` of a car (`kind`) whose car-local -> parent transform is `car`. Head yaw/pitch relative to
   * the car (yaw positive = left, pitch positive = up). `withArms` only matters with split arms. `look`, `level`: who it is, and in
   * how much detail (personLevel).
   */
  add(car: THREE.Matrix4, seat: number, playerId: number, yaw: number, pitch: number, withArms: boolean, shirtColor: number, kind: CarId = DEFAULT_CAR, look: LookId = 'driver', level: PersonLevel = 2): void {
    const character = look === 'driver' ? undefined : this.characters.get(KEYS[look][level]) ?? this.characters.get(KEYS[look][2]), s = character ?? this.drivers, i = s.bodies;
    if (i >= this.capacity) return;
    s.bodies++;
    const p = posture(kind, seat, Number.isFinite(yaw) ? yaw : 0, this.posture);
    seated(kind, seat, p, this.seatM).premultiply(car);
    this.shirt.set(character ? this.white : shirtColor); // (a character has its own colours)
    s.body.setMatrixAt(i, this.seatM);
    s.body.setColorAt(i, this.shirt);
    if (s.arms && withArms) {
      s.arms.setMatrixAt(s.armed, this.seatM);
      s.arms.setColorAt(s.armed, this.shirt);
      s.armed++;
    }
    // Pitch up turns the face toward +Y: a negative rotation about +X for a +Z-facing head.
    this.euler.set(-(Number.isFinite(pitch) ? pitch : 0), p.head, 0);
    this.rotM.makeRotationFromEuler(this.euler);
    // (The driver's head is modelled round the neck, a character's in its place over the seat.)
    if (character) this.rotM.setPosition(this.at.copy(NECK).negate().applyMatrix4(this.rotM).add(NECK)); else this.rotM.setPosition(NECK);
    const leant = leanBack(kind, seat);
    if (p.share > 0 || p.neckZ !== 0 || leant) { // (the head goes with the neck, but is not bent)
      const hip = seatHip(kind, seat), size = seatSize(kind, seat);
      this.seatM.makeScale(size, size, size).setPosition(hip[0] + p.neckX, hip[1] + headUp(kind, seat), hip[2] + p.neckZ - leant).premultiply(car);
    }
    this.headM.multiplyMatrices(this.seatM, this.rotM);
    s.head.setMatrixAt(i, this.headM);
    s.head.setColorAt(i, character ? this.shirt : this.skin.set(skinColor(playerId)));
  }

  end(): void {
    for (const s of this.all) {
      showInstances(s.body, s.bodies);
      showInstances(s.head, s.bodies);
      if (s.arms) showInstances(s.arms, s.armed);
    }
  }
}

/** The sports cars are low, most of all in the back: whoever sits there is drawn that much smaller (front, back), or the hair would come through the roof. */
const SIZE: Partial<Record<CarId, readonly [number, number]>> = { brz: [0.96, 0.9], porsche: [0.96, 0.86], m8: [1, 0.92], ferrari: [0.96, 0.88], m4: [1, 0.9], amg: [0.96, 0.86] };
export const seatSize = (kind: CarId, seat: number): number => SIZE[kind]?.[seat > 1 ? 1 : 0] ?? 1;

/** The names of the levels of each character, so that no text is made in every picture. */
const KEYS = Object.fromEntries(LOOK_IDS.map((id) => [id, [0, 1, 2].map((l) => `${id} ${l}`)])) as unknown as Readonly<Record<LookId, readonly string[]>>;
