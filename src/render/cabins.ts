// What player cars show of their insides in the world pass (P3): see-through tinted glass, the people
// in the seats (avatars, heads turned the way each player looks) and the blinking orange hazard lights.
// Every player car shares one instanced mesh per kind, so this costs at most 6 draw calls (glass of
// the three cars, bodies, heads, hazard lights) whether 1 or 8 players are in the room, and nothing for kinds with no
// instance this frame. The car the camera sits in (cockpit view) is drawn by the cockpit pass instead.
// No allocation per frame.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import { MAX_PLAYERS, PASSENGER_SEATS } from '../net/protocol';
import { AvatarInstances } from './avatar';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { playerCar } from './carModel';
import { GLASS_OPACITY } from './glass';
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

/** How far a car's bodywork reaches along z, to the front (`dir` 1) or the back (-1), at these places (x, y of the model). */
function skin(body: THREE.BufferGeometry, dir: number, at: readonly (readonly [number, number])[]): number[] {
  const p = body.getAttribute('position'), index = body.index, n = index ? index.count : p.count, found = at.map(() => -Infinity);
  for (let i = 0; i < n; i += 3) {
    const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
    if (p.getZ(a) * dir < 1) continue; // the ends of the car only
    const cx = p.getX(c), cy = p.getY(c), ax = p.getX(a) - cx, ay = p.getY(a) - cy, bx = p.getX(b) - cx, by = p.getY(b) - cy, area = ax * by - bx * ay;
    if (Math.abs(area) < 1e-9) continue;
    for (let k = 0; k < at.length; k++) {
      const x = at[k][0] - cx, y = at[k][1] - cy, u = (x * by - bx * y) / area, v = (ax * y - x * ay) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) found[k] = Math.max(found[k], (u * p.getZ(a) + v * p.getZ(b) + (1 - u - v) * p.getZ(c)) * dir);
    }
  }
  return found.map((z) => z * dir);
}

/** Corner lights, car-local (body origin), lying on the bodywork as it curves: front left, front right, rear left, rear right. */
export function hazardCorners(car: CarId): THREE.Matrix4[] {
  const { lamps: l, body } = playerCar(car), out: THREE.Matrix4[] = [];
  for (const [dir, x, y] of [[1, Math.min(0.74, l.headX + 0.1), l.headY - 0.09], [-1, Math.min(0.66, l.tailX - 0.04), l.tailY - 0.09]]) {
    const w = HAZARD.wide / 2, h = HAZARD.high / 2, [inner, outer, below, above] = skin(body, dir, [[x - w, y], [x + w, y], [x, y - h], [x, y + h]]);
    const tilt = Math.min(1, Math.max(-1, (above - below) / HAZARD.high)), z = dir * Math.max(dir * (inner + outer) / 2, dir * (below + above) / 2);
    for (const side of [1, -1]) {
      const across = new THREE.Vector3(HAZARD.wide, 0, side * (outer - inner)).normalize(), ahead = across.clone().cross(new THREE.Vector3(0, 1, tilt)).normalize();
      out.push(new THREE.Matrix4().makeBasis(across, ahead.clone().cross(across), ahead).setPosition(new THREE.Vector3(side * x, y - BODY_ORIGIN_HEIGHT, z).addScaledVector(ahead, dir * 0.012)));
    }
  }
  return out;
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
  private readonly corners = CAR_IDS.map(hazardCorners);
  private readonly nGlass = CAR_IDS.map(() => 0);
  private kind = CAR_IDS.indexOf(DEFAULT_CAR);
  private nHazards = 0;
  private readonly car = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const glassMat = patchSurface(new THREE.MeshLambertMaterial({ color: GLASS_TINT, vertexColors: true, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }), 'glass');
    this.glass = CAR_IDS.map((id) => {
      const im = instanced(scene, playerCar(id).windows.clone().translate(0, -BODY_ORIGIN_HEIGHT, 0), glassMat, MAX_PLAYERS);
      im.renderOrder = 1;
      return im;
    });
    this.hazards = instanced(scene, new THREE.BoxGeometry(HAZARD.wide, HAZARD.high, HAZARD.deep),
      new THREE.MeshBasicMaterial({ color: HAZARD_ORANGE }), MAX_PLAYERS * 4);
    this.avatars = new AvatarInstances(scene, patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'prop'), MAX_PLAYERS * (PASSENGER_SEATS + 1), false);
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

  addGlass(): void {
    const im = this.glass[this.kind];
    if (this.nGlass[this.kind] >= im.instanceMatrix.count) return;
    im.setMatrixAt(this.nGlass[this.kind]++, this.car);
  }

  /** A person in `seat`, head turned by yaw/pitch relative to the car, shirt in `shirtColor`. */
  addOccupant(seat: number, playerId: number, yaw: number, pitch: number, shirtColor: number): void {
    this.avatars.add(this.car, seat, playerId, yaw, pitch, true, shirtColor);
  }

  /** The four corner lights, lit this frame. */
  addHazards(): void {
    for (let i = 0; i < 4; i++) {
      if (this.nHazards >= this.hazards.instanceMatrix.count) return;
      this.hazards.setMatrixAt(this.nHazards++, this.m.multiplyMatrices(this.car, this.corners[this.kind][i]));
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
