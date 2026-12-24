// What player cars show of their insides in the world pass (P3): see-through tinted glass, the people
// in the seats (avatars, heads turned the way each player looks) and the blinking orange hazard lights.
// Every player car shares one instanced mesh per kind, so this costs at most 7 draw calls (glass of
// the kinds of car, bodies, heads, hazard lights) whether 1 or 8 players are in the room, and nothing for kinds with no
// instance this frame. The car the camera sits in (cockpit view) is drawn by the cockpit pass instead.
// No allocation per frame.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import { MAX_PLAYERS, PASSENGER_SEATS } from '../net/protocol';
import type { LookId } from '../game/characters';
import { AvatarInstances } from './avatar';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { playerCar } from './carModel';
import { isShown, readyLevel } from './playerModels';
import { GLASS_OPACITY } from './glass';
import type { PersonLevel } from './people';
import { skin } from './skin';
import { patchSurface } from './worldShading';

const GLASS_TINT = 0xffffff; // (the glass has its own dark colour, heroCars.ts)
const HAZARD_ORANGE = 0xffa31a;
/** Hazard lights blink this often (ms per on+off cycle). */
export const HAZARD_PERIOD_MS = 760;

/** Is a hazard light lit at time `nowMs`? All cars blink in step. */
export function hazardLit(nowMs: number): boolean {
  return nowMs % HAZARD_PERIOD_MS < HAZARD_PERIOD_MS / 2;
}

/** Hazard lights, metres: width, height, depth. */
export const HAZARD = { wide: 0.2, high: 0.09, deep: 0.05 } as const;

/** Corner lights, car-local (body origin), lying on the bodywork as it curves: front left, front right, rear left, rear right. */
export function hazardCorners(car: CarId): THREE.Matrix4[] {
  const { lamps: l, body } = playerCar(car), out: THREE.Matrix4[] = [], w = HAZARD.wide / 2, h = HAZARD.high / 2, p = body.getAttribute('position').array, all = body.index!.array;
  for (const [dir, x0, y0] of [[1, Math.min(0.74, l.headX + 0.1), l.headY - 0.09], [-1, Math.min(0.66, l.tailX - 0.04), l.tailY - 0.09]]) {
    // Where the bodywork is flat enough for it: from beside the lamp inward, above or below it.
    let best = Number.POSITIVE_INFINITY, put: readonly THREE.Matrix4[] = [];
    const near: number[] = [], lo = [x0 - 0.4, y0 - 0.2], hi = [x0 + 0.12, y0 + 0.25];
    for (let i = 0; i < all.length; i += 3) { const q = [all[i] * 3, all[i + 1] * 3, all[i + 2] * 3]; if (p[q[0] + 2] * dir > 1 && [0, 1].every((k) => q.some((a) => p[a + k] > lo[k]) && q.some((a) => p[a + k] < hi[k]))) near.push(all[i], all[i + 1], all[i + 2]); }
    for (let k = 0; k < 24 && best > 0.012; k++) {
      const x = x0 - 0.035 * (k % 8), y = y0 + [0, 0.17, -0.12][Math.floor(k / 8)], spots: [number, number][] = [];
      for (let a = -4; a <= 4; a++) for (let b = -2; b <= 2; b++) spots.push([x + (a / 4) * w, y + (b / 2) * h]);
      const at = skin(p, near, dir, spots), of = (a: number, b: number): number => at[a * 5 + b]; // (a across 0..8, b up 0..4)
      if (at.some((z) => !Number.isFinite(z))) continue;
      const tilt = Math.min(1, Math.max(-1, (of(4, 4) - of(4, 0)) / HAZARD.high)), turn = (of(8, 2) - of(0, 2)) / HAZARD.wide;
      // How far it stands off the bodywork at worst, when it lies on its highest place.
      const off = at.map((z, i) => dir * (z - turn * (spots[i][0] - x) - tilt * (spots[i][1] - y))), top = Math.max(...off), worst = top - Math.min(...off);
      if (worst > best - 0.002) continue;
      best = worst;
      put = [1, -1].map((side) => {
        const across = new THREE.Vector3(1, 0, side * turn).normalize(), ahead = across.clone().cross(new THREE.Vector3(0, 1, tilt)).normalize();
        return new THREE.Matrix4().makeBasis(across, ahead.clone().cross(across), ahead).setPosition(new THREE.Vector3(side * x, y - BODY_ORIGIN_HEIGHT, dir * top).addScaledVector(ahead, dir * 0.012));
      });
    }
    out.push(...put);
  }
  return out;
}

const windows = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
/** A car's windows but for the windscreen, from its body's origin. */
function windowsOf(id: CarId, level: number): THREE.BufferGeometry {
  const from = playerCar(id, level).windows;
  let g = windows.get(from);
  if (!g) windows.set(from, (g = from.clone().translate(0, -BODY_ORIGIN_HEIGHT, 0)));
  return g;
}

function instanced(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, n);
  im.count = 0;
  im.visible = false;
  im.frustumCulled = false;
  im.castShadow = false;
  im.receiveShadow = false;
  scene.add(im);
  return im;
}

export class CabinRenderer {
  readonly avatars: AvatarInstances;
  /** One per kind of car, in the order of CAR_IDS. */
  private readonly glass: THREE.InstancedMesh[];
  private readonly hazards: THREE.InstancedMesh;
  private readonly corners: (readonly THREE.Matrix4[] | null)[] = CAR_IDS.map((id) => (isShown(id) ? hazardCorners(id) : null));
  private readonly nGlass = CAR_IDS.map(() => 0);
  private kind = CAR_IDS.indexOf(DEFAULT_CAR);
  private nHazards = 0;
  private readonly car = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const glassMat = patchSurface(new THREE.MeshLambertMaterial({ color: GLASS_TINT, vertexColors: true, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }), 'glass');
    this.glass = CAR_IDS.map((id) => {
      const im = instanced(scene, windowsOf(id, 2), glassMat, MAX_PLAYERS);
      im.renderOrder = 1;
      return im;
    });
    this.hazards = instanced(scene, new THREE.BoxGeometry(HAZARD.wide, HAZARD.high, HAZARD.deep),
      new THREE.MeshBasicMaterial({ color: HAZARD_ORANGE }), MAX_PLAYERS * 4);
    this.avatars = new AvatarInstances(scene, patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'prop'), MAX_PLAYERS * (PASSENGER_SEATS + 1), false);
  }

  /** Windows in the detail of the quality level (0 High to 2 Low), as far as it is here. */
  setDetail(level: number): void {
    this.glass.forEach((im, i) => { im.geometry = windowsOf(CAR_IDS[i], readyLevel(CAR_IDS[i], level)); });
  }

  /** What a car that has just come needs here: some milliseconds, before it is shown. */
  prepare(id: CarId): void {
    this.corners[CAR_IDS.indexOf(id)] ??= hazardCorners(id);
    windowsOf(id, 2);
  }

  begin(): void {
    this.nGlass.fill(0);
    this.nHazards = 0;
    this.avatars.begin();
  }

  /** The car the next calls are about: its body-origin pose in render coordinates. */
  setCar(pos: THREE.Vector3, rot: THREE.Quaternion, car: CarId): void {
    this.kind = CAR_IDS.indexOf(car);
    this.car.compose(pos, rot, this.one);
  }

  /** How far that car is from a place. */
  distance(from: THREE.Vector3): number {
    const e = this.car.elements;
    return Math.hypot(e[12] - from.x, e[13] - from.y, e[14] - from.z);
  }

  addGlass(): void {
    const im = this.glass[this.kind];
    if (this.nGlass[this.kind] >= im.instanceMatrix.count) return;
    im.setMatrixAt(this.nGlass[this.kind]++, this.car);
  }

  /** A person in `seat`, head turned by yaw/pitch relative to the car, shirt in `shirtColor`. */
  addOccupant(seat: number, playerId: number, yaw: number, pitch: number, shirtColor: number, look: LookId, level: PersonLevel): void {
    this.avatars.add(this.car, seat, playerId, yaw, pitch, true, shirtColor, CAR_IDS[this.kind], look, level);
  }

  /** The four corner lights, lit this frame. */
  addHazards(): void {
    const corners = this.corners[this.kind];
    if (!corners) return;
    for (let i = 0; i < 4; i++) {
      if (this.nHazards >= this.hazards.instanceMatrix.count) return;
      this.hazards.setMatrixAt(this.nHazards++, this.m.multiplyMatrices(this.car, corners[i]));
    }
  }

  end(): void {
    this.avatars.end();
    for (let i = 0; i < this.glass.length; i++) finish(this.glass[i], this.nGlass[i]);
    finish(this.hazards, this.nHazards);
  }
}

function finish(im: THREE.InstancedMesh, n: number): void {
  im.count = n;
  im.visible = n > 0;
  if (n > 0) im.instanceMatrix.needsUpdate = true;
}
