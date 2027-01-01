// Police cars as they are seen and heard (the rules are not here): what is mounted on them, their lamps, the light those throw
// about, and where their sirens are. The game says once a picture who is one and what burns (`begin`, then `car` or `wreck` for each,
// then `end`). What it needs is made when the first police car comes, or before (`prepare`); without any it costs one question.
// Draws: at most one for each kind of car, however many there are. A frame allocates nothing.
import * as THREE from 'three';
import { CAR_IDS, type CarId } from '../vehicle/cars';
import { SHAPES } from '../vehicle/shapes';
import type { SoundSystem } from '../sound/soundSystem';
import type { Glows } from './glows';
import { INSIDE } from './interior';
import { MirrorLamps } from './policeMirror';
import { slotColor } from './playerColors';
import type { PlayerCarView } from './playerCarView';
import { isShown } from './playerModels';
import { CARS_LAYER } from './scene';
import { lampLevel } from './policeFlash';
import { BEACONS, lamps, policed } from './policeGlsl';
import { buildKit, LAMP_GROUPS, type PoliceKit } from './policeKit';
import { Livery, mapOf, placesOf, SIDES, type Maps } from './policePaint';
import { dented, WORLD } from './worldShading';

/** Physics' middle of a car over the road (simulation.ts, BODY_ORIGIN_HEIGHT). */
const LOW = 0.57;
const SLOTS = 8;
/** A light bar lights what is this near, metres; its light on the road further off is a pool (glows.ts). */
const REACH = 48;
/** Colours of the lamps as light. */
const RED: readonly [number, number, number] = [1, 0.022, 0.018], BLUE: readonly [number, number, number] = [0.03, 0.13, 1];
/** A siren is heard this far, metres. */
const HEARD = 450;
/** The flash when somebody turns into police, s. */
const FLASH_S = 0.7;

export class PoliceCars {
  /** By their place in CAR_IDS; none for a car that is not here yet. */
  private readonly kits: (PoliceKit | null)[] = CAR_IDS.map(() => null);
  /** One for each car, solid, then one for each faded. */
  private readonly meshes: (THREE.InstancedMesh | null)[] = [...CAR_IDS, ...CAR_IDS].map(() => null);
  /** How high the light bars are, about. */
  private barHeight = 1.5;
  private readonly counts = new Int32Array(CAR_IDS.length * 2);
  private mask = 0; private lights = 0; private calm = false; private seconds = 0; private dt = 0; private range = 0; private night = 0;
  private shadows = false;
  /** How bright each lamp of the car in hand is. */
  private readonly level = new Float32Array(LAMP_GROUPS);
  private readonly flash = new Float32Array(SLOTS);
  /** The nearest light bars: how far, whose; and where every one is and what it throws (x y z, r g b). */
  private readonly near = new Float32Array(BEACONS); private readonly nearSlot = new Int8Array(BEACONS); private nNear = 0;
  private readonly bar = new Float32Array(SLOTS * 6); private readonly far = new Float32Array(SLOTS);
  private readonly glass = new MirrorLamps();
  /** How each has moved, for its siren. */
  private readonly place = new Float32Array(SLOTS * 3); private readonly was = new Float64Array(SLOTS * 2); private readonly speed = new Float32Array(SLOTS * 2); private readonly heardAt = new Float64Array(SLOTS).fill(-1e9);
  /** Its siren is silent: a wreck. */
  private readonly still = new Uint8Array(SLOTS);
  private readonly cabin = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  /** Not turned at all: along the road. */
  private readonly straight = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4(); private readonly p = new THREE.Vector3(); private readonly q = new THREE.Quaternion(); private readonly one = new THREE.Vector3(1, 1, 1); private readonly c = new THREE.Color();

  /** The cabin of the car we sit in, and whether its mirrors are only painted (the game says it once there is one). */
  cabinOf: { scene: THREE.Scene; camera: THREE.Camera; mirrors: readonly THREE.Mesh[]; painted: () => boolean } | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly paint: THREE.Material, private readonly faded: THREE.Material, private readonly layers: number) {}

  /** Paint, lettering and mountings of all cars that are here, once: 0.2 s of work at one go. Without this the first police car waits for it, and it is done bit by bit over some pictures. */
  prepare(renderer?: THREE.WebGLRenderer): void { while (!this.ready) this.step(renderer); }
  /** There is all that police cars need, for every car that is shown. */
  ready = false;
  private work: Generator<void, void> | null = null;
  private step(renderer?: THREE.WebGLRenderer): void { if ((this.work ??= this.make(CAR_IDS.filter(isShown), renderer)).next().done) this.work = null; }
  /**
   * The same for a car whose model has just come, before it is shown for the first time: a piece at every call. True: nothing is
   * left to be done, or there are no police cars yet (then it is made with all the others).
   */
  add(id: CarId, renderer?: THREE.WebGLRenderer): boolean {
    if (this.work) { this.step(renderer); return false; }
    if (!this.ready || this.kits[CAR_IDS.indexOf(id)]) return true;
    this.work = this.make([id], renderer);
    return false;
  }
  /** Kept until every car is on it. */
  private livery: Livery | null = null;

  private *make(ids: readonly CarId[], renderer?: THREE.WebGLRenderer): Generator<void, void> {
    const livery = (this.livery ??= new Livery()), kits: PoliceKit[] = [];
    for (const id of ids) {
      const maps: Partial<Maps> = {};
      for (const side of SIDES) { maps[side] = mapOf(id, side); yield; }
      const places = placesOf(maps as Maps, id); yield;
      kits.push(buildKit(maps as Maps, places, SHAPES[id].width)); yield;
      livery.add(CAR_IDS.indexOf(id), maps as Maps, places); yield;
    }
    if (!this.ready) { livery.numbers(); yield; }
    livery.sheet.unpack(); while (!livery.sheet.pack(210)) yield;
    WORLD.kdLivery.value = livery.texture(); yield;
    renderer?.initTexture(WORLD.kdLivery.value);
    const c = this.cabinOf; if (!this.ready && renderer && c?.painted()) { yield; this.glass.ready(renderer, c.scene, c.camera, c.mirrors[0].parent!); }
    for (const [k, material] of [this.paint, this.faded].entries()) for (const [n, kit] of kits.entries()) {
      const at = CAR_IDS.indexOf(ids[n]); this.kits[at] = kit; this.barHeight = kit.bar.y;
      const im = new THREE.InstancedMesh(kit.mesh, material, SLOTS);
      im.count = 0; im.visible = false; im.frustumCulled = false; im.castShadow = im.receiveShadow = this.shadows; im.setColorAt(0, this.c.set(0xffffff));
      im.layers.mask |= this.layers;
      im.layers.enable(CARS_LAYER);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(im); this.meshes[at + k * CAR_IDS.length] = im;
    }
    this.ready = true;
    if (this.kits.every((kit) => kit !== null)) this.livery = null;
  }

  setShadows(on: boolean): void {
    this.shadows = on;
    for (const m of this.meshes) if (m) m.castShadow = m.receiveShadow = on;
  }

  /**
   * A new picture. `mask`, `lights`: bit i is the car of slot i. `clock`: seconds; `night` 0..1: how much lamps matter now; `bars`: how
   * many light bars may be worked out per pixel. False: there is no police and was none, nothing else is to be done.
   */
  begin(mask: number, lights: number, calm: boolean, clock: number, dt: number, night: number, bars: number, renderer?: THREE.WebGLRenderer): boolean {
    const before = this.mask;
    if (mask === 0 && before === 0) return false;
    if (mask !== 0 && !this.ready) { this.step(renderer); if (!this.ready) return false; }
    // Whoever turns into police with the lights on does it in a flash. (Not every time the lights go on: that would be too much of it.)
    for (let i = 0; i < SLOTS; i++) {
      const now = (mask & lights) >> i & 1, old = before >> i & 1;
      this.flash[i] = now && !old && !calm ? 1 : Math.max(0, this.flash[i] - dt / FLASH_S);
    }
    this.mask = mask; this.lights = lights; this.calm = calm; this.seconds = clock; this.dt = dt; this.night = night; this.range = Math.min(BEACONS, bars);
    this.counts.fill(0); this.nNear = 0; this.far.fill(Number.POSITIVE_INFINITY);
    return true;
  }

  /** Is this slot's car one? */
  is(slot: number): boolean { return (this.mask >> slot & 1) === 1; }

  /** Its paint: for every car there is, also one that is not in the picture now, or it would come back in the wrong one. */
  dress(slot: number, view: PlayerCarView): void { view.setPolice(this.is(slot) ? slot : -1); }

  /** A car that is drawn, or that the camera sits in (`inside`). */
  car(slot: number, view: PlayerCarView, inside: boolean, glows: Glows, camera: THREE.Camera): void {
    if (this.is(slot)) this.put(slot, view.carId, view.bodyPos, view.bodyRot, view.bodyColor, view.dentIn, view.isFaded, inside, view.dentIn >= 1, glows, camera);
  }

  /** A wreck of the ghost view (its paint: GhostWreckView.addPlayer): its lights are half gone. */
  wreck(slot: number, id: CarId, pos: THREE.Vector3, rot: THREE.Quaternion, inside: boolean, glows: Glows, camera: THREE.Camera): void {
    if (this.is(slot)) this.put(slot, id, pos, rot, slotColor(slot), 1, true, inside, true, glows, camera);
  }

  /** The bonnet before the driver's eyes. */
  hood(mesh: THREE.InstancedMesh, slot: number, id: CarId): void {
    if (!this.is(slot) || !mesh.instanceColor) return;
    const a = mesh.instanceColor.array as Float32Array;
    a[0] = policed(a[0], CAR_IDS.indexOf(id), slot);
    mesh.instanceColor.needsUpdate = true;
  }

  private put(slot: number, id: CarId, pos: THREE.Vector3, rot: THREE.Quaternion, color: number, dent: number, faded: boolean, inside: boolean, broken: boolean, glows: Glows, camera: THREE.Camera): void {
    const kind = CAR_IDS.indexOf(id), kit = this.kits[kind], lit = (this.lights >> slot & 1) === 1, l = this.level, burst = this.flash[slot];
    if (!kit) return; // (never: a car is shown when it has one)
    let red = 0, blue = 0;
    for (let g = 0; g < LAMP_GROUPS; g++) {
      let k = lit ? Math.max(lampLevel(g + 1, this.seconds, slot, this.calm), burst) : 0;
      if (broken) k *= g === 2 || g === 3 ? 0.6 : 0; // (the red side and the lamps in front are gone)
      l[g] = k;
      if (g < 2) red += k / 2; else if (g < 4) blue += k / 2;
    }
    const far = pos.distanceTo(camera.position);
    if (!inside) {
      const at = kind + (faded ? CAR_IDS.length : 0), im = this.meshes[at]!, n = this.counts[at]++;
      im.setMatrixAt(n, this.m.compose(this.p.set(0, -LOW, 0).applyQuaternion(rot).add(pos), rot, this.one));
      const c = this.c.set(color), a = im.instanceColor!.array as Float32Array;
      a[n * 3] = policed(dented(c.r, dent), kind, slot); a[n * 3 + 1] = lamps(c.g, l[0], l[1], l[2]); a[n * 3 + 2] = lamps(c.b, l[3], l[4], l[5]);
    }
    if (!lit) return;
    if (!inside) this.shine(kit, pos, rot, far, burst, glows, this.p.copy(pos).sub(camera.position).dot(camera.getWorldDirection(this.ahead)) < -1);
    this.throwLight(slot, kit, pos, rot, red, blue, burst, far, inside, broken);
  }

  /** The glows over its lamps: bigger the further off, so that a light bar is seen from the end of the road; and those behind the camera, which only a mirror shows, with its few pixels. */
  private shine(kit: PoliceKit, pos: THREE.Vector3, rot: THREE.Quaternion, far: number, burst: number, glows: Glows, behind: boolean): void {
    const p = this.p, q = this.q.copy(rot), fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const one = far > 110, size = (0.34 + Math.min(4.5, far * 0.0145)) * (behind ? 3 : 1), strength = (1.1 + 0.9 * this.night) * Math.min(1.6, (this.range > 2 ? 0.55 : 0.3) + far * 0.012) * (behind ? 1.7 : 1);
    for (let i = 0; i < kit.lamps.length; i++) {
      const lamp = kit.lamps[i];
      // Far away a side is one light.
      if (one && (lamp.group === 2 || lamp.group === 3)) continue;
      const k = this.level[lamp.group - 1] * strength * (one ? 1.8 : 1), isRed = lamp.group <= 2 || lamp.group === 5, c = isRed ? RED : BLUE, power = (isRed ? 7 : 9) * k;
      if (k < 0.04) continue;
      p.set(lamp.x, lamp.y - LOW, lamp.z).applyQuaternion(rot).add(pos);
      if (lamp.ahead) glows.add(p.x, p.y, p.z, size * 0.8, c[0] * power, c[1] * power, c[2] * power, fx, fz);
      else glows.add(p.x, p.y, p.z, size, c[0] * power, c[1] * power, c[2] * power, 0, 1, 1);
    }
    if (burst > 0) {
      p.copy(kit.bar); p.y -= LOW; p.applyQuaternion(rot).add(pos);
      const b = 9 * burst * burst; glows.add(p.x, p.y, p.z, 3.2 + far * 0.01, b, b * 1.05, b * 1.3, 0, 1, 1);
    }
  }

  /** Its light on everything around: keep the nearest. */
  private throwLight(slot: number, kit: PoliceKit, pos: THREE.Vector3, rot: THREE.Quaternion, red: number, blue: number, burst: number, far: number, inside: boolean, broken: boolean): void {
    const o = slot * 6, b = this.bar, all = red + blue + 0.001, power = (inside || far < 9 ? 0.75 : 1) * (1.7 + 2.5 * this.night) + 5 * burst; // (one's own a little less: one has it all the time)
    this.p.set((0.34 * (red - blue)) / all, kit.bar.y - LOW + 0.12, kit.bar.z).applyQuaternion(rot).add(pos);
    b[o] = this.p.x; b[o + 1] = this.p.y; b[o + 2] = this.p.z;
    for (let i = 0; i < 3; i++) b[o + 3 + i] = power * (RED[i] * red + 1.5 * BLUE[i] * blue + 0.7 * burst * burst);
    this.far[slot] = far; this.still[slot] = broken ? 1 : 0;
    this.place[slot * 3] = pos.x; this.place[slot * 3 + 1] = pos.y + 1; this.place[slot * 3 + 2] = pos.z;
    let at = this.nNear;
    while (at > 0 && this.near[at - 1] > far) at--;
    if (at >= this.range) return;
    this.nNear = Math.min(this.range, this.nNear + 1);
    for (let i = this.nNear - 1; i > at; i--) { this.near[i] = this.near[i - 1]; this.nearSlot[i] = this.nearSlot[i - 1]; }
    this.near[at] = far; this.nearSlot[at] = slot;
  }

  /**
   * Everything of this picture is known. `inside`: the slot of the car the camera sits in, or -1; `mirrors`: its mirrors, where they
   * are only painted (Low) and show no car: the light bars behind it are put on their glass, seen from the car's pose.
   */
  end(inside: number, glows: Glows, pos: THREE.Vector3, rot: THREE.Quaternion, mirrors: readonly THREE.Mesh[] | null): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const im = this.meshes[i], n = this.counts[i];
      if (!im) continue;
      im.count = n; im.visible = n > 0;
      if (n > 0) im.instanceMatrix.needsUpdate = im.instanceColor!.needsUpdate = true;
    }
    const w = WORLD, b = this.bar;
    w.kdBeacons.value = this.nNear;
    for (let i = 0; i < this.nNear; i++) {
      // Toward the end of its reach it goes out by degrees: no light comes or goes at once.
      const o = this.nearSlot[i] * 6, fade = Math.max(0, 1 - (this.near[i] / 170) ** 2);
      w.kdBeaconAt.value[i].set(b[o], b[o + 1], b[o + 2], 1 / (REACH * REACH));
      w.kdBeaconLit.value[i].set(b[o + 3] * fade, b[o + 4] * fade, b[o + 5] * fade);
    }
    // Light bars that are not worked out per pixel throw a pool on the road.
    for (let slot = 0; slot < SLOTS; slot++) {
      const o = slot * 6, k = 0.05 * this.night * (1 - this.far[slot] / 170); let done = !(k > 0);
      for (let i = 0; i < this.nNear; i++) if (this.nearSlot[i] === slot) done = true;
      if (done) continue;
      this.p.set(b[o], b[o + 1] - this.barHeight - 0.1, b[o + 2]);
      glows.addPool(this.p, this.straight, 13, 13, b[o + 3] * k, b[o + 4] * k, b[o + 5] * k); glows.addPool(this.p, this.straight, 13, -13, b[o + 3] * k, b[o + 4] * k, b[o + 5] * k);
    }
    this.glass.show(inside >= 0 ? mirrors : null, b, this.far, inside, pos, rot);
    // In the own cabin: softly, and never as sudden as outside.
    const c = this.cabin, k = Math.min(1, this.dt * 11), lit = inside >= 0 && this.is(inside) && (this.lights >> inside & 1) === 1 ? 0.02 + 0.02 * (1 - this.night) : 0;
    c.x += (b[Math.max(0, inside) * 6 + 3] * lit - c.x) * k; c.y += (b[Math.max(0, inside) * 6 + 4] * lit - c.y) * k; c.z += (b[Math.max(0, inside) * 6 + 5] * lit - c.z) * k;
    INSIDE.uInside.value.add(c);
  }

  /** Where the sirens are, for the ears of this picture: `own` is that of the car we sit in or drive (-1: none). `originZ`: the floating origin. */
  hear(sound: SoundSystem, own: number, originZ: number): void {
    if (this.mask !== 0) sound.wantSirens();
    const f = sound.frame, b = this.place, w = this.was, v = this.speed;
    for (let slot = 0; slot < SLOTS; slot++) {
      const far = this.far[slot], o = slot * 3, i = slot * 2;
      if (!(far < HEARD) || this.still[slot] === 1) { this.heardAt[slot] = -1e9; continue; }
      // How it moves, from where it was: steps of the network and of the clock are smoothed.
      const z = b[o + 2] + originZ, dt = this.seconds - this.heardAt[slot];
      if (dt > 0 && dt < 0.5) { const k = Math.min(1, dt * 7); v[i] += ((b[o] - w[i]) / dt - v[i]) * k; v[i + 1] += ((z - w[i + 1]) / dt - v[i + 1]) * k; } else if (dt !== 0) { v[i] = f.vx; v[i + 1] = f.vz; }
      w[i] = b[o]; w[i + 1] = z; this.heardAt[slot] = this.seconds;
      const c = f.take('sirens', slot, slot === own ? 0 : far); if (!c) continue;
      c.x = b[o]; c.y = b[o + 1]; c.z = b[o + 2]; c.vx = v[i]; c.vz = v[i + 1]; c.heavy = slot === own;
    }
  }
}
