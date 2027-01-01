// What player cars show of their insides in the world pass (P3): see-through tinted glass, the people
// in the seats (avatars, heads turned the way each player looks) and the blinking hazard lights (hazardLights.ts).
// Every player car shares one instanced mesh per kind, so whether 1 or 8 players are in the room this costs one draw call for the
// glass of each kind of car that is in the picture, those of the people (avatar.ts), and one more for each kind of car that has its
// hazard lights on, while they are lit; nothing for kinds with no instance this frame. The car the camera sits in (cockpit view) is drawn by the cockpit pass instead.
// No allocation per frame.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import { MAX_PLAYERS, PASSENGER_SEATS } from '../net/protocol';
import type { LookId } from '../game/characters';
import { AvatarInstances } from './avatar';
import { CAR_IDS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import { playerCar } from './carModel';
import { readyLevel, shownAs } from './playerModels';
import { GLASS_OPACITY } from './glass';
import type { Glows } from './glows';
import { HazardLights, type Night, type Shown } from './hazardLights';
import type { PersonLevel } from './people';
import { moving, showInstances } from './uploads';
import { patchSurface } from './worldShading';

const DAY: Night = { carLights: 0 };
const GLASS_TINT = 0xffffff; // (the glass has its own dark colour, heroCars.ts)

const windows = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
/** A car's windows but for the windscreen, from its body's origin. */
export function windowsOf(id: CarId, level: number): THREE.BufferGeometry {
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
  im.receiveShadow = true; // (no flash of the sun in a window under a bridge)
  scene.add(moving(im));
  return im;
}

export class CabinRenderer {
  readonly avatars: AvatarInstances;
  /** One per kind of car, in the order of CAR_IDS. */
  private readonly glass: THREE.InstancedMesh[];
  private readonly hazards: HazardLights;
  private readonly nGlass = CAR_IDS.map(() => 0);
  private kind = CAR_IDS.indexOf(DEFAULT_CAR);
  private readonly car = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const glassMat = patchSurface(new THREE.MeshLambertMaterial({ color: GLASS_TINT, vertexColors: true, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }), 'glass');
    this.glass = CAR_IDS.map((id) => {
      const im = instanced(scene, windowsOf(id, 2), glassMat, MAX_PLAYERS);
      im.renderOrder = 1;
      return im;
    });
    this.hazards = new HazardLights(scene);
    this.avatars = new AvatarInstances(scene, patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'person'), MAX_PLAYERS * (PASSENGER_SEATS + 1), false);
  }

  /** Windows in the detail of the quality level (0 High to 2 Low), as far as it is here. */
  setDetail(level: number): void {
    this.glass.forEach((im, i) => { const as = shownAs(CAR_IDS[i]); im.geometry = windowsOf(as, readyLevel(as, level)); }); // (of a car that is still on its way nothing is made here: that would be all of it in one picture)
    this.hazards.setDetail(level);
  }

  /** What a car that has just come needs here: some milliseconds, before it is shown. */
  prepare(id: CarId): void {
    windowsOf(id, 2);
  }

  /** The time, ms, and the light: the hazard lights go by them. */
  begin(nowMs = 0, light: Night = DAY): void {
    this.nGlass.fill(0);
    this.hazards.begin(nowMs, light);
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

  /** Its hazard lights are on, as `view` is drawn; `eye`: where the camera is, for the glow round them. */
  addHazards(view: Shown, glows: Glows, eye: THREE.Vector3): void {
    this.hazards.add(this.kind, this.car, view, glows, eye);
  }

  end(): void {
    this.avatars.end();
    for (let i = 0; i < this.glass.length; i++) showInstances(this.glass[i], this.nGlass[i]);
    this.hazards.end();
  }
}
