// What player cars show of their insides in the world pass (P3): see-through tinted glass, the people
// in the seats (avatars, heads turned the way each player looks) and the blinking orange hazard lights.
// Every player car shares one instanced mesh per kind, so this costs at most 4 draw calls (glass,
// bodies, heads, hazard lights) whether 1 or 8 players are in the room, and nothing for kinds with no
// instance this frame. The car the camera sits in (cockpit view) is drawn by the cockpit pass instead.
// No allocation per frame.
import * as THREE from 'three';
import { BODY_ORIGIN_HEIGHT } from '../game/simulation';
import { MAX_PLAYERS, PASSENGER_SEATS } from '../net/protocol';
import { AvatarInstances } from './avatar';
import { cabinGlassBox, SHAPES } from './carModel';
import { patchSurface } from './worldShading';

const GLASS_TINT = 0x2c3a4a;
const GLASS_OPACITY = 0.38;
const HAZARD_ORANGE = 0xffa31a;
/** Hazard lights blink this often (ms per on+off cycle). */
export const HAZARD_PERIOD_MS = 760;

/** Is a hazard light lit at time `nowMs`? All cars blink in step. */
export function hazardLit(nowMs: number): boolean {
  return nowMs % HAZARD_PERIOD_MS < HAZARD_PERIOD_MS / 2;
}

/** Corner lights, car-local (body origin): front left, front right, rear left, rear right. */
function hazardCorners(): THREE.Vector3[] {
  const s = SHAPES.player;
  const x = s.width * 0.45;
  const zf = s.length / 2 + 0.03;
  const yFront = s.clearance + s.bodyHeight * 0.52 - BODY_ORIGIN_HEIGHT;
  const yRear = s.clearance + s.bodyHeight * 0.6 - BODY_ORIGIN_HEIGHT;
  return [
    new THREE.Vector3(x, yFront, zf), new THREE.Vector3(-x, yFront, zf),
    new THREE.Vector3(x, yRear, -zf), new THREE.Vector3(-x, yRear, -zf),
  ];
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
  private readonly glass: THREE.InstancedMesh;
  private readonly hazards: THREE.InstancedMesh;
  private readonly corners = hazardCorners();
  private nGlass = 0;
  private nHazards = 0;
  private readonly car = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const g = cabinGlassBox(SHAPES.player);
    // Slightly larger than the body's cabin opening, so it closes the gaps between the pillars.
    const glassGeo = new THREE.BoxGeometry(g.w + 0.01, g.h, g.d + 0.01).translate(g.x, g.y - BODY_ORIGIN_HEIGHT, g.z);
    this.glass = instanced(scene, glassGeo,
      patchSurface(new THREE.MeshLambertMaterial({ color: GLASS_TINT, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }), 'paint'), MAX_PLAYERS);
    this.glass.renderOrder = 1;
    this.hazards = instanced(scene, new THREE.BoxGeometry(0.2, 0.09, 0.05),
      new THREE.MeshBasicMaterial({ color: HAZARD_ORANGE }), MAX_PLAYERS * 4);
    this.avatars = new AvatarInstances(scene, patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'prop'), MAX_PLAYERS * (PASSENGER_SEATS + 1), false);
  }

  begin(): void {
    this.nGlass = this.nHazards = 0;
    this.avatars.begin();
  }

  /** The car the next calls are about: its body-origin pose in render coordinates. */
  setCar(pos: THREE.Vector3, rot: THREE.Quaternion): void {
    this.car.compose(pos, rot, this.one);
  }

  addGlass(): void {
    if (this.nGlass >= this.glass.instanceMatrix.count) return;
    this.glass.setMatrixAt(this.nGlass++, this.car);
  }

  /** A person in `seat`, head turned by yaw/pitch relative to the car, shirt in `shirtColor`. */
  addOccupant(seat: number, playerId: number, yaw: number, pitch: number, shirtColor: number): void {
    this.avatars.add(this.car, seat, playerId, yaw, pitch, true, shirtColor);
  }

  /** The four corner lights, lit this frame. */
  addHazards(): void {
    for (let i = 0; i < 4; i++) {
      if (this.nHazards >= this.hazards.instanceMatrix.count) return;
      this.m.makeTranslation(this.corners[i].x, this.corners[i].y, this.corners[i].z).premultiply(this.car);
      this.hazards.setMatrixAt(this.nHazards++, this.m);
    }
  }

  end(): void {
    this.avatars.end();
    finish(this.glass, this.nGlass);
    finish(this.hazards, this.nHazards);
  }
}

function finish(im: THREE.InstancedMesh, n: number): void {
  im.count = n;
  im.visible = n > 0;
  if (n > 0) im.instanceMatrix.needsUpdate = true;
}
