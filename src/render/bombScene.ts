// Pass the Bomb in the world: the bomb on a roof with its burning fuse, its way from roof to roof, and the bang. Made in code, no
// model and no shader of its own. A file of its own: it comes when the mode is picked.
// - Everything follows from BombShow, so that riders, watchers and drivers each see it at the time of their own picture. What is
//   kept beside it: where a bang was, and what was handed to the shared smoke and sparks already.
// - The game says once a picture where the cars are, as for the police: `begin`, `car` for each that is drawn or sat in, `end`.
// - Draws: one for the bomb, and for six seconds one for the pieces and one for the scorched road. Fire, trail and lights are glows
//   (glows.ts), smoke and sparks those of the road (roadEffects.ts). The light it throws goes through the places of the police's
//   light bars in the shaders (policeGlsl.ts): in this mode there are no police.
import * as THREE from 'three';
import { DROP_MS, FLIGHT_MS, tickRate, type BombShow } from '../game/bombShow';
import { hashInts, Rng } from '../core/prng';
import { MAX_PLAYERS } from '../net/protocol';
import type { CarId } from '../vehicle/cars';
import { ORIGIN } from '../vehicle/shapes';
import { landmarkAt, STRETCH } from '../world/landmarks';
import type { Road } from '../world/road';
import { inTunnel } from '../world/works';
import { vaultAt } from '../world/worksGeometry';
import type { Glows } from './glows';
import { geometry, join, MAT } from './heroCars';
import { INSIDE } from './interior';
import { slotColor } from './playerColors';
import { lamps, policed } from './policeGlsl';
import type { Puffs } from './puffs';
import { CARS_LAYER } from './scene';
import type { Sparks } from './sparks';
import { moving, showInstances } from './uploads';
import { WORLD } from './worldShading';

// ---------------------------------------------------------------- where it sits

/**
 * Its place on every roof, car-local: beside the middle, on the right. The low camera behind a car looks just over the roof: in the
 * middle the bomb would hide the car's own lane from 50 m on, here that stays free (bombScene.test.ts).
 */
export const SEAT = { x: -0.3, z: -0.2 } as const;
/** How high the roof is there, m over the road, and how it slopes across and along. Measured on the models; the test compares them. */
export const ROOFS: Readonly<Record<CarId, readonly [high: number, across: number, along: number]>> = {
  swift: [1.455, 0, -0.02], fortuner: [1.774, 0.061, -0.056], brz: [1.234, -0.002, -0.058], porsche: [1.2, 0.06, 0.067], m8: [1.37, 0.106, -0.012],
  scorpio: [1.785, 0.044, -0.055], alto: [1.444, 0.051, -0.095], wrangler: [1.803, 0.024, -0.032], nano: [1.629, 0.062, -0.082], ferrari: [1.121, 0.031, 0.076], m4: [1.331, 0.06, 0], amg: [1.181, 0.09, -0.21],
};
/** The bomb, m: its rubber foot, the ball, the neck with the red lamp round it. Measured from the roof. */
export const SIZE = { foot: 0.085, ball: 0.125, middle: 0.145, lamp: 0.287, neck: 0.305 } as const;
/** From NEAR on it is drawn bigger, at FAR so many times: it stays something to look at when it is some pixels small, m. */
const NEAR = 20, FAR = 150, BIGGER = 2.3;

const UP = new THREE.Vector3(0, 1, 0), STRAIGHT = new THREE.Quaternion();
const a1 = new THREE.Vector3();
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (from: number, to: number, x: number): number => { const t = clamp((x - from) / (to - from)); return t * t * (3 - 2 * t); };

/** Where its foot stands on a car whose body is at `pos` (physics' middle), turned by `rot`. On one that lies on its side or its roof: on top of what is up. */
export function roofOf(id: CarId, pos: Readonly<THREE.Vector3>, rot: Readonly<THREE.Quaternion>, out: THREE.Vector3): THREE.Vector3 {
  out.set(SEAT.x, ROOFS[id][0] - ORIGIN, SEAT.z).applyQuaternion(rot).add(pos);
  const up = 1 - 2 * (rot.x * rot.x + rot.z * rot.z), w = clamp((0.3 - up) / 0.5);
  if (w > 0) out.lerp(a1.copy(pos).setY(pos.y + 0.36 + 0.54 * Math.sqrt(Math.max(0, 1 - up * up))), w);
  return out;
}
/** How it stands there. */
function standing(id: CarId, rot: Readonly<THREE.Quaternion>, out: THREE.Quaternion, tmp: THREE.Quaternion): THREE.Quaternion {
  const r = ROOFS[id], up = 1 - 2 * (rot.x * rot.x + rot.z * rot.z), w = clamp((0.3 - up) / 0.5);
  out.copy(rot).multiply(tmp.setFromUnitVectors(UP, a1.set(-r[1], 1, -r[2]).normalize()));
  return w > 0 ? out.slerp(STRAIGHT, w) : out;
}

// ---------------------------------------------------------------- its way

/** A new one falls from so far over the roof, m. */
const DROP_FROM = 3.4;
/** It is never higher over the road than this, m: a bridge over the road hangs at 6.4, the vault of a tunnel at 6.6 over the lanes. And never lower than that. */
const HIGHEST = 5.4, LOWEST = 0.25;
/** This much air under a tunnel's vault. */
const UNDER_VAULT = 0.5;

/**
 * Where its foot is, `u` 0..1 of the way from the roof at `from` to the one at `to` (null: it falls from above). Both are where the cars
 * are now, so it leaves one roof and lands on the other however they move. Render coordinates; `originZ`: the world z of their zero.
 */
export function wayAt(road: Road, from: Readonly<THREE.Vector3> | null, to: Readonly<THREE.Vector3>, u: number, originZ: number, out: THREE.Vector3): THREE.Vector3 {
  if (from === null) { out.copy(to); out.y += DROP_FROM * (1 - u * u); } else {
    const far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    out.lerpVectors(from, to, u);
    out.y += 4 * u * (1 - u) * Math.min(1.9, 0.9 + 0.07 * far);
  }
  // (Not lower or higher than the roofs themselves: a car can fly, too.)
  const z = road.alongAt(out.x, out.z + originZ), ground = road.elevation(z), top = Math.max(to.y, from === null ? to.y : from.y), low = Math.min(to.y, from === null ? to.y : from.y);
  const high = inTunnel(road.seed, z, 3) ? Math.min(HIGHEST, vaultAt(road.offsetAt(out.x, out.z + originZ)) - UNDER_VAULT) : HIGHEST;
  out.y = Math.max(Math.min(out.y, Math.max(top, ground + high)), Math.min(low, ground + LOWEST));
  return out;
}

// ---------------------------------------------------------------- its shape

/** The fuse from the neck to its end, bomb-local, m: up, over to the outside and down again. It is drawn piece by piece, so it gets shorter from its end. */
const FUSE = 24, FUSE_ROUND = 5, FUSE_THICK = 0.0085;
const fusePoints: readonly THREE.Vector3[] = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, SIZE.neck - 0.01, 0), new THREE.Vector3(-0.012, 0.355, 0.004), new THREE.Vector3(-0.06, 0.405, 0.012), new THREE.Vector3(-0.125, 0.4, 0), new THREE.Vector3(-0.16, 0.345, -0.018),
]).getSpacedPoints(FUSE);
/** Where it burns with `share` of it left, bomb-local. */
export function fuseEnd(share: number, out: THREE.Vector3): THREE.Vector3 {
  const k = clamp(share) * FUSE, i = Math.min(FUSE - 1, Math.floor(k));
  return out.lerpVectors(fusePoints[i], fusePoints[i + 1], k - i);
}

/** A shape of one material, with what the paint of the cars wants to know. */
function made(shape: THREE.BufferGeometry, mat: number): THREE.BufferGeometry {
  const p = shape.getAttribute('position').array, n = shape.getAttribute('normal').array, count = p.length / 3;
  return geometry({ p: Float32Array.from(p), n: Int8Array.from(n, (v) => Math.round(v * 127)), m: new Uint8Array(count).fill(mat), a: new Uint8Array(count).fill(255), t: Uint16Array.from(shape.index!.array) });
}
function fuseShape(): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], t: number[] = [], way = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  fusePoints.forEach((at, i) => {
    way.copy(fusePoints[Math.min(FUSE, i + 1)]).sub(fusePoints[Math.max(0, i - 1)]).normalize();
    side.set(0, 0, 1).cross(way).normalize(); up.crossVectors(way, side);
    for (let k = 0; k < FUSE_ROUND; k++) {
      const a = (k / FUSE_ROUND) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), thick = FUSE_THICK * (i % 2 === 0 ? 1 : 0.8); // (twisted cord)
      const x = side.x * c + up.x * s, y = side.y * c + up.y * s, z = side.z * c + up.z * s;
      p.push(at.x + x * thick, at.y + y * thick, at.z + z * thick); n.push(x, y, z);
      if (i < FUSE) { const o = i * FUSE_ROUND, q = (k + 1) % FUSE_ROUND; t.push(o + k, o + q, o + FUSE_ROUND + k, o + q, o + FUSE_ROUND + q, o + FUSE_ROUND + k); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(t);
  const out = made(g, MAT.leather), c = out.getAttribute('color');
  for (let i = 0; i < c.count; i++) c.setXYZ(i, 0.34, 0.25, 0.14);
  return out;
}
/** The whole bomb, its fuse last. `solid`: how many corners come before that. */
function bombShape(): { shape: THREE.BufferGeometry; solid: number } {
  const lamp = made(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14).translate(0, SIZE.lamp, 0), MAT.lens), axle = lamp.getAttribute('axle'), c = lamp.getAttribute('color'), f = lamp.getAttribute('finish');
  // (Marked as the first lamp of a police car's kit: it burns as bright as the green of the instance says.)
  for (let i = 0; i < axle.count; i++) { axle.setX(i, 1); c.setXYZ(i, 0.32, 0.006, 0.006); f.setZ(i, 0); }
  const parts = [
    made(new THREE.CylinderGeometry(0.07, SIZE.foot, 0.036, 16).translate(0, 0.004, 0), MAT.rubber),
    made(new THREE.CylinderGeometry(0.05, 0.055, 0.02, 14).translate(0, 0.03, 0), MAT.chrome),
    made(new THREE.SphereGeometry(SIZE.ball, 24, 16).translate(0, SIZE.middle, 0), MAT.black),
    made(new THREE.CylinderGeometry(0.038, 0.044, 0.05, 14).translate(0, SIZE.neck - 0.025, 0), MAT.chrome), lamp,
  ];
  const solid = parts.reduce((s, g) => s + g.index!.count, 0);
  return { shape: join([...parts, fuseShape()]), solid };
}
/** A torn piece of sheet metal, about 1 m long, lying flat. */
function pieceShape(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 0.09, 0.62, 2, 1, 1), p = box.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setXYZ(i, x * (z > 0 ? 0.72 : 1), p.getY(i) + 0.16 * x * x - 0.05 * z, z * (x > 0.2 ? 0.55 : x < -0.2 ? 0.9 : 1.15)); }
  box.computeVertexNormals();
  return made(box, MAT.paint);
}
/** Soot: dark in the middle, with ragged rays. No canvas: it is made in tests, too. */
function soot(): THREE.DataTexture {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1, a = Math.atan2(v, u), edge = 0.7 + 0.13 * Math.sin(a * 5 + 0.7) + 0.09 * Math.sin(a * 11 + 2) + 0.05 * Math.sin(a * 23);
    d[(y * n + x) * 4 + 3] = Math.round(255 * smooth(edge, edge * 0.25, Math.hypot(u, v)) * smooth(1, 0.9, Math.hypot(u, v)));
  }
  const t = new THREE.DataTexture(d, n, n);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- the bang

const G = 9.81;
/** Pieces that fly, on Low the second number; how often each jumps up again; and how small they are, m. */
export const PIECES = 26, PIECES_LOW = 13;
const BOUNCES = 3, FLAT = 0.06;
/** Per piece: speed along the road, across, up; size; the axis it turns about and how fast; how it lies in the end. */
const PIECE = 9;
/** Balls of fire, and the same numbers of each: which way (3), how far, when, for how long (s), how big (m). */
const FIRE = 14, FIRE_LOW = 8, BALL = 7;
/** They keep between the walls, m from the middle of the road, and in a tunnel or by a bridge so low over it. */
const BESIDE = 12.4, LOW_THROW = 4.9;
/** So long after it a bang is still shown from its beginning: the news needs a moment. Whoever comes in later sees what is left of it. */
const FRESH_MS = 800;
/** All of it is over by then, ms (BombShow keeps a bang as long). */
const OVER_MS = 6000;
/** Smoke from the burning car: for so long, a puff every so often, s. */
const SMOKE_S = 2.7, SMOKE_EVERY = 0.1, SMOKE_EVERY_LOW = 0.2;
/** The car burns so long, s. */
const BURNS_S = 3.4;
/** The pressure wave runs as fast as sound, m/s, and is felt this far, m. */
const SOUND = 340, FELT = 180;
/** How hard the camera is shaken by it that far away, as a speed change (cameras.ts, shake); 0: not at all. */
export const shockAt = (far: number): number => (far < FELT ? 2 + 9 * Math.exp(-far / 55) : 0);

export class BombScene {
  private readonly bomb: THREE.InstancedMesh;
  private readonly pieces: THREE.InstancedMesh;
  private readonly scorch: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** Everything there is to be made ready before it is first seen. */
  readonly meshes: readonly THREE.Mesh[];
  /** For the ears: where the bomb is, if it is `shown` (also when one sits under it); and the bang, if there is one. Render coordinates. */
  readonly at = new THREE.Vector3();
  shown = false;
  readonly bangAt = new THREE.Vector3();
  banging = false;

  private readonly solid: number;
  private show: Readonly<BombShow> | null = null;
  private busy = false;
  /** Whether the lights in the shaders are ours. */
  private lit = false;
  /** The cars of this picture. */
  private readonly seen = new Uint8Array(MAX_PLAYERS);
  private readonly ids: CarId[] = Array.from({ length: MAX_PLAYERS }, () => 'swift' as CarId);
  private readonly pos = Array.from({ length: MAX_PLAYERS }, () => new THREE.Vector3());
  private readonly rot = Array.from({ length: MAX_PLAYERS }, () => new THREE.Quaternion());
  private readonly vel = new Float32Array(MAX_PLAYERS * 2);
  // The way of the bomb: since when this holder has it, and how much was left on the timer when it landed (NaN: it lay there before).
  private since = Number.NaN;
  private landed = Number.NaN;
  private clanged = true;
  private spat = -1;
  // The bang: its run time, its place (along the road, across, over it), how the car moved, and how its own time goes.
  private bangMs = Number.NaN;
  private z = 0; private off = 0; private high = 0; private along = 0; private side = 0;
  private first = 0; private rate = 1;
  private fresh = false; private low = false;
  private smoked = 0;
  private waved = true;
  private readonly thrown = new Float32Array(PIECES * PIECE);
  private readonly fire = new Float32Array(FIRE * BALL);
  /** Where a piece is: along the road, across, over it; how far it has turned, and how much it lies flat already. */
  private readonly now = { z: 0, off: 0, y: 0, turned: 0, lies: 0 };
  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly way = { x: 0, z: 0 };
  private readonly from = new THREE.Vector3(); private readonly to = new THREE.Vector3(); private readonly foot = new THREE.Vector3(); private readonly tip = new THREE.Vector3(); private readonly p = new THREE.Vector3(); private readonly axis = new THREE.Vector3(); private readonly size = new THREE.Vector3();
  private readonly q = new THREE.Quaternion(); private readonly q1 = new THREE.Quaternion(); private readonly q2 = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly c = new THREE.Color();
  private lights = 0;

  /** `paint`: the material of the cars; `layers`: the layers it is on beside the first (the mirror in the wet road). */
  constructor(scene: THREE.Scene, private readonly road: Road, paint: THREE.Material, private readonly glows: Glows, private readonly puffs: Puffs, private readonly sparks: Sparks, layers: number) {
    const { shape, solid } = bombShape();
    this.solid = solid;
    this.bomb = new THREE.InstancedMesh(shape, paint, 1);
    this.bomb.castShadow = true;
    this.bomb.layers.enable(CARS_LAYER); // (also in the far maps: what is high in the air has its shadow from there)
    this.pieces = new THREE.InstancedMesh(pieceShape(), paint, PIECES);
    for (const m of [this.bomb, this.pieces]) {
      for (let i = 0; i < m.count; i++) m.setColorAt(i, this.c.setRGB(0, 0, 0)); // (with colours, as the cars: the same shader)
      moving(m);
      m.layers.mask |= layers;
    }
    this.scorch = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: soot(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.scorch.rotation.order = 'YXZ';
    this.scorch.renderOrder = 1;
    this.scorch.userData.warm = true;
    this.meshes = [this.bomb, this.pieces, this.scorch];
    for (const m of this.meshes) {
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
    }
  }

  /** Out of the picture: another run, or none. (Its smoke and sparks go with those of the road.) */
  clear(): void {
    this.bomb.visible = this.pieces.visible = this.scorch.visible = false;
    this.pieces.count = 0;
    this.shown = this.banging = this.busy = false;
    this.show = null;
    this.since = this.landed = this.bangMs = Number.NaN;
    this.clanged = this.waved = true;
    if (this.lit) { this.lit = false; WORLD.kdBeacons.value = 0; }
  }

  /** A new picture. False: there is no bomb and no bang, nothing else is to be done. */
  begin(show: Readonly<BombShow>): boolean {
    if (show.holder < 0 && !(show.bangAgo >= 0)) { if (this.busy) this.clear(); return false; }
    this.show = show;
    this.busy = true;
    this.seen.fill(0);
    return true;
  }

  /** A car as it is drawn, or as it would be if the camera did not sit in it; a wreck, too. `pos`: physics' middle of it, in render coordinates; `vx`, `vz`: how it moves, m/s. */
  car(slot: number, id: CarId, pos: Readonly<THREE.Vector3>, rot: Readonly<THREE.Quaternion>, vx: number, vz: number): void {
    if (slot < 0 || slot >= MAX_PLAYERS) return;
    this.seen[slot] = 1;
    this.ids[slot] = id;
    this.pos[slot].copy(pos);
    this.rot[slot].copy(rot);
    this.vel[slot * 2] = vx; this.vel[slot * 2 + 1] = vz;
  }

  /**
   * Every car is known. `inside`: whose car the camera sits in (-1: none); `originZ`: the floating origin; `night` 0..1: how much lamps
   * matter; `calm`: no flashing; `few`: the lowest quality level. Returns how hard a pressure wave shakes the camera in this picture,
   * as a speed change for CameraRig.shake (0: none).
   */
  end(eye: Readonly<THREE.Vector3>, inside: number, originZ: number, night: number, calm: boolean, few: boolean, fog: Readonly<THREE.Fog>): number {
    const s = this.show;
    if (s === null) return 0;
    this.lights = 0;
    this.drawBomb(s, eye, inside, originZ, night, calm, few, fog);
    const shock = this.drawBang(s, eye, inside, originZ, night, calm, few);
    WORLD.kdBeacons.value = this.lights;
    this.lit = this.lights > 0;
    return shock;
  }

  /** A light on everything around, worked out per pixel: over so many metres. */
  private light(x: number, y: number, z: number, reach: number, r: number, g: number, b: number): void {
    const w = WORLD, i = this.lights;
    if (i >= w.kdBeaconAt.value.length) return;
    w.kdBeaconAt.value[i].set(x, y, z, 1 / (reach * reach));
    w.kdBeaconLit.value[i].set(r, g, b);
    this.lights++;
  }

  // -------------------------------------------------------------- the bomb

  private drawBomb(s: Readonly<BombShow>, eye: Readonly<THREE.Vector3>, inside: number, originZ: number, night: number, calm: boolean, few: boolean, fog: Readonly<THREE.Fog>): void {
    const who = s.holder, { bomb, foot, to, from, tip, p, q, q1, q2, glows, road } = this;
    this.shown = who >= 0 && this.seen[who] === 1;
    if (!this.shown) { bomb.visible = false; return; }
    if (s.since !== this.since) { this.since = s.since; this.landed = Number.NaN; this.clanged = s.flight >= 1; }
    if (s.flight < 1) this.landed = s.left;
    const u = s.flight, flown = s.from >= 0 && this.seen[s.from] === 1, id = this.ids[who], rot = this.rot[who];
    /** Since it landed, ms (Infinity: it lay there when we came). */
    const lain = u < 1 ? 0 : this.landed === this.landed ? this.landed - s.left : Number.POSITIVE_INFINITY;
    roofOf(id, this.pos[who], rot, to);
    if (flown) roofOf(this.ids[s.from], this.pos[s.from], this.rot[s.from], from);
    standing(id, rot, q, q1);
    if (u < 1) wayAt(road, flown ? from : null, to, u, originZ, foot); else foot.copy(to);
    const far = foot.distanceTo(eye), big = 1 + (BIGGER - 1) * clamp((far - NEAR) / (FAR - NEAR)), middle = SIZE.middle * big;
    this.at.copy(foot).y += middle;

    // From the driver's seat it is not there, nor in the moment in which it leaves or lands on one's own roof.
    const own = inside >= 0 && this.seen[inside] === 1, hidden = own && (u >= 1 ? who === inside : foot.distanceTo(roofOf(this.ids[inside], this.pos[inside], this.rot[inside], p)) < 1.1);
    if (u < 1 && flown) {
      // It turns over once on its way, head first, about its middle.
      standing(this.ids[s.from], this.rot[s.from], q2, q1);
      q.copy(q2.slerp(q, u));
      this.axis.set(to.z - from.z, 0, from.x - to.x);
      if (this.axis.lengthSq() < 0.01) this.axis.set(1, 0, 0);
      p.set(0, middle, 0).applyQuaternion(q);
      foot.add(p);
      q.premultiply(q1.setFromAxisAngle(this.axis.normalize(), 2 * Math.PI * u));
      foot.sub(p.set(0, middle, 0).applyQuaternion(q));
    }
    // (A new one comes out of nothing up there, and is whole before it is near.) As it lands it gives a little.
    const grown = !flown && u < 1 ? big * smooth(0, 0.3, u) : big, soft = lain < 600 && lain > 0 ? 1 - 0.2 * Math.exp(-lain / 90) * Math.cos(lain * 0.045) : 1;
    this.trail(s, flown, u, lain, eye, originZ, few || calm ? 5 : 9);
    bomb.visible = !hidden;
    if (hidden) return;

    // The lamp round its neck burns with each tick. Where the ticks come faster than three a second it no longer goes out between them.
    const often = clamp((tickRate(s.left / 1000) - 2.5) / 2), on = s.late ? 1 : calm ? 0.6 : Math.max(0.4 * often, 1 - s.beat / 0.45);
    bomb.setMatrixAt(0, this.m.compose(foot, q, this.size.set(grown, grown * soft, grown)));
    bomb.setColorAt(0, this.c.setRGB(policed(0, 0, 0), lamps(0, on, 0, 0), 0));
    showInstances(bomb, 1);
    bomb.geometry.setDrawRange(0, this.solid + Math.ceil(clamp(s.share) * FUSE) * FUSE_ROUND * 6);

    // Seen from the end of the road, in fog as well: the further off, the bigger, and as much stronger as the haze takes away.
    const through = 1 / Math.max(0.3, 1 - 0.85 * smooth(fog.near, fog.far * 1.25, far)), red = 8 * on * through * (0.75 + 0.45 * night);
    p.set(0, SIZE.lamp * grown, 0).applyQuaternion(q).add(foot);
    if (on > 0.02) glows.add(p.x, p.y, p.z, 0.15 + Math.min(2.8, far * 0.0145), red, 0.03 * red, 0.02 * red, 0, 1, 1);
    // The spark at the end of the fuse.
    fuseEnd(s.share, tip).multiplyScalar(grown).applyQuaternion(q).add(foot);
    const t = s.left / 1000, flicker = calm ? 1 : 1 + 0.12 * Math.sin(t * 17) + 0.1 * Math.sin(t * 29 + 1), hot = through * flicker;
    glows.add(tip.x, tip.y, tip.z, 0.06 + Math.min(1.3, far * 0.008), 5 * hot, 2.7 * hot, 0.9 * hot, 0, 1, 1);
    glows.add(tip.x, tip.y, tip.z, 0.3 + Math.min(1.5, far * 0.01), (1 + 1.6 * night) * hot, (0.4 + 0.6 * night) * hot, 0.12 * hot, 0, 1, 1, true);
    if (night > 0.05 && far < 110) { const k = 1.6 * night * flicker * clamp((110 - far) / 40); this.light(tip.x, tip.y + 0.2, tip.z, 9, k, 0.5 * k, 0.15 * k); }

    const vx = this.vel[who * 2], vz = this.vel[who * 2 + 1], spit = Math.floor(s.left / 55);
    if (spit !== this.spat && !s.late) {
      this.spat = spit;
      if (!few && far < 45) this.sparks.add(tip.x, tip.y, tip.z, vx * 0.94 + (Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 1.3, vz * 0.94 + (Math.random() - 0.5) * 1.6, 0.15 + Math.random() * 0.25, foot.y - 0.02);
    }
    if (u >= 1 && !this.clanged) { this.clanged = true; if (lain < 400) this.sparks.burst(foot, p.set(vx, 0.5, vz), few ? 6 : 16, 5, foot.y - 0.02); }
  }

  /** Behind it on its way, and for a moment after it: a tail of sparks. */
  private trail(s: Readonly<BombShow>, flown: boolean, u: number, lain: number, eye: Readonly<THREE.Vector3>, originZ: number, many: number): void {
    const head = u < 1 ? u : 1 + lain / (s.from < 0 ? DROP_MS : FLIGHT_MS), p = this.p;
    if (head > 1.5) return;
    for (let k = 1; k <= many; k++) {
      const v = head - (k * 0.45) / many, e = 1 - k / (many + 1);
      if (v <= 0 || v >= 1) continue;
      wayAt(this.road, flown ? this.from : null, this.to, v, originZ, p);
      const near = p.distanceTo(eye);
      if (near < 1.5) continue;
      this.glows.add(p.x, p.y + SIZE.middle, p.z, (0.1 + 0.16 * e) + near * 0.006, 5 * e, 2 * e * e, 0.5 * e * e * e, 0, 1, 1, true);
    }
  }

  // -------------------------------------------------------------- the bang

  /** A bang this page has not seen yet: where it is, and what flies. The same on every page. */
  private newBang(s: Readonly<BombShow>, originZ: number, few: boolean): void {
    const { road, way, thrown, fire } = this, slot = s.banged, at = this.pos[slot], world = at.z + originZ, vx = this.vel[slot * 2], vz = this.vel[slot * 2 + 1];
    this.bangMs = s.bangMs;
    this.fresh = s.bangAgo < FRESH_MS;
    // Seen a little late it runs a little faster, so that it is over with the others'.
    this.first = this.fresh ? s.bangAgo : 0;
    this.rate = OVER_MS / (OVER_MS - this.first);
    this.waved = !this.fresh;
    this.smoked = this.fresh ? 0 : Math.floor(s.bangAgo / 1000 / (few ? SMOKE_EVERY_LOW : SMOKE_EVERY));
    this.z = road.alongAt(at.x, world);
    this.off = Math.max(-BESIDE, Math.min(BESIDE, road.offsetAt(at.x, world)));
    this.high = Math.max(0.5, Math.min(3.5, at.y + 0.35 - road.elevation(this.z)));
    road.tangent(this.z, way);
    const ahead = Math.max(-40, Math.min(75, vx * way.x + vz * way.z));
    this.along = 0.35 * ahead * way.z;
    this.side = 0.35 * Math.max(-12, Math.min(12, vx * way.z - vz * way.x));
    // Under a vault or a bridge nothing flies higher than there is room.
    let bridge = false;
    for (let n = Math.floor((this.z - 40) / STRETCH); n <= Math.floor((this.z + 110) / STRETCH); n++) { const l = landmarkAt(road.seed, n); if (l !== null && l.z > this.z - 40 && l.z < this.z + 110) bridge = true; }
    this.low = bridge || inTunnel(road.seed, this.z, 100);
    const r = new Rng(hashInts(Math.round(s.bangMs), slot, 77)), most = this.low ? Math.sqrt(2 * G * (LOW_THROW - this.high)) : 13;
    this.c.set(slotColor(slot));
    const { r: red, g: green, b: blue } = this.c;
    for (let i = 0; i < PIECES; i++) {
      const o = i * PIECE, a = r.next() * 2 * Math.PI, out = r.range(2, 9.5), own = i % 2 === 0, k = own ? r.range(0.45, 1) : 1;
      thrown[o] = this.along + out * Math.cos(a);
      thrown[o + 1] = this.side + 0.75 * out * Math.sin(a);
      thrown[o + 2] = r.range(0.3, 1) * most;
      thrown[o + 3] = i < 5 ? r.range(0.5, 0.8) : r.range(0.14, 0.42);
      thrown[o + 4] = r.range(-1, 1); thrown[o + 5] = r.range(-0.4, 0.4); thrown[o + 6] = r.range(0.3, 1);
      thrown[o + 7] = r.range(5, 14);
      thrown[o + 8] = r.next() * 2 * Math.PI;
      if (own) this.c.setRGB(red * k, green * k, blue * k); else this.c.setRGB(0.02, 0.019, 0.018);
      this.pieces.setColorAt(i, this.c);
    }
    for (let i = 0; i < FIRE; i++) {
      const o = i * BALL, a = r.next() * 2 * Math.PI, up = r.range(-0.15, 1), flat = Math.sqrt(1 - Math.min(1, up * up));
      fire[o] = flat * Math.cos(a); fire[o + 1] = up; fire[o + 2] = flat * Math.sin(a);
      fire[o + 3] = r.range(0.4, 3.1); fire[o + 4] = i < 4 ? 0 : r.range(0, 0.22); fire[o + 5] = r.range(0.5, 1.25); fire[o + 6] = r.range(1.3, 2.7);
    }
    // Where it was, not where it is.
    road.pointAt(this.z, this.off, this.pt);
    this.scorch.rotation.set(-Math.atan(road.elevationSlope(this.z)), Math.atan(road.lateralSlope(this.z)), 0);
    if (this.fresh) this.burst(originZ, few);
  }

  /** What the shared smoke and sparks get at once: a dark cloud, dust that is driven out over the road, and a shower of sparks. */
  private burst(originZ: number, few: boolean): void {
    const { puffs, sparks, pt, p } = this, x = pt.x, y = pt.y, z = pt.z - originZ, vx = this.along * 0.5 * this.way.x, vz = this.along * 0.5 * this.way.z, cloud = few ? 9 : 22, ring = few ? 8 : 18, rise = this.low ? 3 : 6;
    for (let i = 0; i < cloud; i++) {
      const a = Math.random() * 2 * Math.PI, out = 2 + Math.random() * 6;
      puffs.add(x + 0.5 * Math.cos(a), y + this.high, z + 0.5 * Math.sin(a), vx + out * Math.cos(a), Math.random() * rise, vz + out * Math.sin(a), 1.1 + Math.random() * 1.5, 0.8 + Math.random() * 0.6, 1.3 + Math.random() * 0.9, 0.85, 0.1 + 0.12 * Math.random());
    }
    for (let i = 0; i < ring; i++) {
      const a = ((i + Math.random() * 0.6) / ring) * 2 * Math.PI, c = Math.cos(a), d = Math.sin(a);
      puffs.add(x + 1.2 * c, y + 0.3, z + 1.2 * d, 24 * c, 0.3, 24 * d, 0.55 + Math.random() * 0.4, 0.5, 2.6, 0.4, 0.8);
    }
    sparks.burst(p.set(x, y + this.high, z), this.to.set(vx * 2, 5, vz * 2), few ? 30 : 90, 22, y);
  }

  /** Where piece `i` is `t` s after the bang: thrown, some jumps on the road, then it slides and lies. Worked out from the start each time. */
  private fall(i: number, t: number): void {
    const p = this.thrown, o = i * PIECE, n = this.now;
    let v = p[o + 2], h = this.high, k = 1, left = t;
    n.z = this.z; n.off = this.off; n.turned = 0; n.lies = 0;
    for (let b = 0; ; b++) {
      if (b === BOUNCES) {
        const slid = (k * (1 - Math.exp(-5 * left))) / 5;
        n.z += p[o] * slid; n.off += p[o + 1] * slid; h = FLAT; n.lies = 1;
        break;
      }
      const long = (v + Math.sqrt(v * v + 2 * G * Math.max(0, h - FLAT))) / G, d = Math.min(left, long);
      n.z += p[o] * k * d; n.off += p[o + 1] * k * d; n.turned += p[o + 7] * k * d;
      if (left <= long) { h += v * left - 0.5 * G * left * left; n.lies = b === BOUNCES - 1 ? left / long : 0; break; }
      left -= long; v = 0.36 * (G * long - v); h = FLAT; k *= 0.6;
    }
    // Back from the rails, and from the walls of a tunnel.
    if (n.off > BESIDE) n.off = Math.max(-BESIDE, 2 * BESIDE - n.off); else if (n.off < -BESIDE) n.off = Math.min(BESIDE, -2 * BESIDE - n.off);
    n.y = Math.max(FLAT, h);
  }

  private drawBang(s: Readonly<BombShow>, eye: Readonly<THREE.Vector3>, inside: number, originZ: number, night: number, calm: boolean, few: boolean): number {
    const { glows, road, pt, p, pieces, scorch } = this, slot = s.banged;
    if (slot >= 0 && s.bangMs !== this.bangMs && this.seen[slot] === 1) this.newBang(s, originZ, few);
    this.banging = slot >= 0 && s.bangMs === this.bangMs;
    if (!this.banging) { pieces.visible = scorch.visible = false; return 0; }
    const t = Math.max(0, ((s.bangAgo - this.first) * this.rate) / 1000), day = 1 - night;

    // The middle of the fire goes on a little with the car, and slows down.
    const gone = (1 - Math.exp(-2.2 * t)) / 2.2, top = this.low ? 5.2 : 11;
    road.pointAt(this.z + this.along * gone, Math.max(-BESIDE, Math.min(BESIDE, this.off + this.side * gone)), pt);
    const x = pt.x, ground = pt.y, y = ground + this.high, z = pt.z - originZ, far = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    this.bangAt.set(x, y, z);
    // The burning car, wherever it lies by now.
    const car = this.seen[slot] === 1, bx = car ? this.pos[slot].x : x, by = car ? this.pos[slot].y + 0.4 : y, bz = car ? this.pos[slot].z : z;

    const flash = t < 0.3 ? (1 - t / 0.3) ** 2 * (calm ? 0.3 : 1) : 0;
    const dazzle = Math.min(1, 0.1 + far / 60);
    if (flash > 0) {
      // (Right before one's eyes it would make the whole picture white: there it is weaker.)
      const k = flash * dazzle, size = 5 + 22 * t;
      glows.add(x, y, z, size * 1.6, 26 * k, 19 * k, 11 * k, 0, 1, 1, true);
      glows.add(x, y, z, size * 0.5, 14 * k, 11 * k, 7 * k, 0, 1, 1);
    }
    const near = Math.min(1, 0.08 + far / 40); // (as the flash: many balls of fire lie over each other there)
    for (let i = 0; i < (few ? FIRE_LOW : FIRE); i++) {
      const f = this.fire, o = i * BALL, since = t - f[o + 4], u = since / f[o + 5];
      if (u < 0 || u >= 1) continue;
      const out = f[o + 3] * (1 - Math.exp(-7 * since)), heat = (1 - u) * (1 - u), size = f[o + 6] * (0.45 + 0.75 * Math.sqrt(u)), k = (9 + 5 * day) * heat * near;
      const up = Math.min(ground + top - 0.4 * size, Math.max(ground + 0.3, y + f[o + 1] * out + 1.7 * since));
      glows.add(x + f[o] * out, up, z + f[o + 2] * out, size, k, k * (0.24 + 0.4 * (1 - u) * (1 - u)), k * 0.14 * heat, 0, 1, 1, true);
    }
    // Then the car burns, less and less.
    const burns = t > 0.12 && t < BURNS_S ? (1 - t / BURNS_S) * smooth(0.12, 0.5, t) : 0;
    if (burns > 0) for (let i = 0; i < (few ? 3 : 6); i++) {
      const lick = calm ? 0.8 : 0.72 + 0.28 * Math.sin(t * (11 + 1.7 * i) + i * 2.1), rise = (t * (1.1 + 0.13 * i) + i * 0.37) % 1, k = (7 + 3 * day) * near * burns * lick * (1 - rise);
      glows.add(bx + 0.55 * Math.sin(i * 2.4), by + 1.5 * rise * (0.4 + burns), bz + 0.9 * Math.cos(i * 1.9), 0.55 + 0.5 * burns, k, k * 0.36, k * 0.05, 0, 1, 1, true);
    }

    // It lights road, cars and walls: hard at first, then as the fire does.
    const blaze = 24 * flash * Math.max(0.12, dazzle) + 5 * burns * (calm ? 1 : 0.9 + 0.1 * Math.sin(t * 13)) + (t < 1 ? (calm ? 2 : 6) * (1 - t) * Math.max(0.3, dazzle) : 0);
    if (blaze > 0.05) {
      const w = clamp(t / 0.6);
      this.light(x + (bx - x) * w, y + 1.2 + (by - y) * w, z + (bz - z) * w, 40 + 35 * flash, blaze, blaze * (0.44 + 0.3 * flash), blaze * (0.1 + 0.32 * flash));
      // And the cabin one sits in.
      if (inside >= 0) { const k = (0.03 * blaze) / (1 + far * far * 0.006); INSIDE.uInside.value.x += k; INSIDE.uInside.value.y += 0.6 * k; INSIDE.uInside.value.z += 0.3 * k; }
    }

    // Smoke as long as it burns. (Not all of it at once if some pictures were missed.)
    const due = Math.floor(Math.min(t, SMOKE_S) / (few ? SMOKE_EVERY_LOW : SMOKE_EVERY));
    if (due > this.smoked) {
      this.smoked = due;
      this.puffs.add(bx + (Math.random() - 0.5) * 0.8, by + 0.3, bz + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.5, (this.low ? 2.5 : 5) + Math.random() * 2, (Math.random() - 0.5) * 1.5, 1.5 + Math.random() * 0.8, 0.6, 1.2, 0.7, 0.12 + 0.08 * Math.random());
    }

    // The pieces, some of them burning.
    const n = few ? PIECES_LOW : PIECES, shrink = 1 - smooth(5.1, 5.9, t), f = this.thrown;
    for (let i = 0; i < n; i++) {
      this.fall(i, t);
      const o = i * PIECE, a = this.now, size = f[o + 3] * shrink;
      road.pointAt(a.z, a.off, pt);
      p.set(pt.x, pt.y + a.y + 0.3 * size * (1 - a.lies), pt.z - originZ);
      this.q.setFromAxisAngle(this.axis.set(f[o + 4], f[o + 5], f[o + 6]).normalize(), (a.turned % (2 * Math.PI)) * (1 - a.lies));
      this.q.premultiply(this.q1.setFromAxisAngle(UP, f[o + 8]));
      pieces.setMatrixAt(i, this.m.compose(p, this.q, this.size.set(size, size, size)));
      if (i < (few ? 4 : 9) && t < 1.7) { const k = 6 * (1 - t / 1.7); glows.add(p.x, p.y, p.z, 0.3 + Math.min(0.7, far * 0.004), k, 0.36 * k, 0.05 * k, 0, 1, 1, true); }
    }
    showInstances(pieces, n);

    // The road stays black for as long as it is talked about.
    road.pointAt(this.z, this.off, pt);
    scorch.position.set(pt.x, pt.y + 0.05, pt.z - originZ);
    scorch.material.opacity = 0.85 * smooth(0.02, 0.2, t) * (1 - smooth(4.8, 5.9, t));
    scorch.visible = scorch.material.opacity > 0.01;

    // The pressure wave gets to the camera when the bang does.
    if (!this.waved && t >= far / SOUND) { this.waved = true; return shockAt(far); }
    return 0;
  }
}
