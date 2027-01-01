// The car's inside seen from a seat, drawn in its own pass (near 0.03 m, far 5 m) after the world, so nearby detail
// never forces a tiny near plane on the whole scene. Coordinates are car-local relative to the physics body origin: +Z
// forward, +X left, +Y up. Its shapes come from cabinKit.ts, its light from interior.ts.
import * as THREE from 'three';
import { PASSENGER_SEATS } from '../net/protocol';
import { DEFAULT_CAR, specOf, type CarId } from '../vehicle/cars';
import { ORIGIN, SHAPES } from '../vehicle/shapes';
import type { Road } from '../world/road';
import type { LookId } from '../game/characters';
import { AvatarInstances, NECK, seated, seatSize } from './avatar';
import { cabinOf } from './cabinKit';
import { DRIVER_EYE } from './cameras';
import { INSIDES } from './cars';
import type { CarInside, Glass, P3 } from './cars/inside';
import { DashDisplay, type DashState } from './cockpitTextures';
import { FULLSCREEN_VERTEX, fullscreenTriangle, SPEED_BLUR } from './fullscreen';
import { crackTexture, INTACT, type WindshieldState } from './glass';
import { FINGERS, fleshOf, isFlesh } from './flesh';
import { INSIDE, interiorMaterial, withSkin } from './interior';
import { leanBack, newPosture, posture, tubOf } from './lookRound';
import { unpackMesh } from './models/pack';
import { personHand, personPack } from './people';
import type { Sleeve } from './people/pack';
import { readyLevel, shownAs, steeringOf } from './playerModels';
import { isPictured } from './skins';
import { Windshield } from './windshield';
import { CRACKS, WORLD } from './worldShading';

/** Gloves, as on everybody (person.ts). */
const GLOVE = 0x34363d;

/** The broken windscreen seen from inside (glass.ts has the picture): bright lines, milky pieces, and a hole. */
const CRACK_VERTEX = /* glsl */`
varying vec2 vKdPane;
void main() { vKdPane = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const CRACK_FRAGMENT = /* glsl */`
uniform sampler2D kdCracks;
uniform vec3 vKdDamage, uLight; // state, seconds since the hit, where along u
varying vec2 vKdPane;
void main() {
	float kdCrack = 0.0, kdBroken = 0.0, kdPiece = 0.0;
	${CRACKS}
	float kdMilk = kdBroken * ( 0.16 + 0.34 * fract( kdPiece * 17.3 ) );
	gl_FragColor = vec4( uLight * mix( 0.62 + 0.3 * fract( kdPiece * 7.13 ), 1.15, kdCrack ), max( kdCrack * ( vKdDamage.x > 1.5 ? 0.92 : 0.55 ), kdMilk ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

const LIGHT_DIR = new THREE.Vector3(0.2, 0.7, -0.6).normalize();
/** The shoulders from the hip point of a seat. */
const SHOULDER = { x: 0.2, y: 0.42, z: 0.1 };

/** Folds of a sleeve, -1..1: rings that run askew round the arm, closer together toward the wrist. */
const fold = (x: number, y: number, z: number): number => Math.sin(z * (52 + 26 * z) + 34 * x + 21 * y) * (0.55 + 0.45 * Math.sin(z * 17 + 60 * y));

/** A part in one colour with a little baked light, for what is drawn unlit (hands and sleeves). */
function shaded(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g, n = o.getAttribute('normal'), c = new THREE.Color(color), col = new Float32Array(n.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) { const k = 0.5 + 0.5 * Math.max(0, v.set(n.getX(i), n.getY(i), n.getZ(i)).dot(LIGHT_DIR)); col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
  o.setAttribute('color', new THREE.BufferAttribute(col, 3));
  o.deleteAttribute('uv');
  return o;
}
function mergeShaded(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) out.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((p) => Array.from(p.getAttribute(name).array)), 3));
  // (The driver is clothed up to the finger tips.)
  if (parts[0].hasAttribute('flesh')) { const at = parts.flatMap((p) => { const f = p.getAttribute('flesh'); return Array.from({ length: f.count }, (_, i) => (f.getX(i) > 0 ? f.getY(i) : -1)); }); out.setAttribute('flesh', fleshOf(at.length, (i) => at[i])); }
  return out;
}

/** A hand on the rim at `angle`, `r` from its middle, in wheel space (+X the car's left): its back toward the driver (-Z), fingers over the rim, the thumb along it. */
function hand(angle: number, r: number): THREE.BufferGeometry[] {
  const place = new THREE.Matrix4().makeRotationZ(angle).setPosition(Math.cos(angle) * r, Math.sin(angle) * r, 0); // x: outwards, y: along the rim
  const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(1, 14, 10).scale(0.034, 0.041, 0.021).translate(0.018, 0, -0.02)];
  for (let i = 0; i < 4; i++) parts.push(new THREE.CapsuleGeometry(0.0095, 0.03, 4, 8).rotateZ(Math.PI / 2).rotateY(0.25).translate(-0.012, -0.029 + i * 0.0195, -0.021));
  parts.push(new THREE.CapsuleGeometry(0.0105, 0.034, 4, 8).rotateZ(angle < Math.PI / 2 ? 0.5 : -0.5).translate(-0.006, angle < Math.PI / 2 ? 0.044 : -0.044, -0.018));
  return parts.map((g) => shaded(g.applyMatrix4(place), GLOVE));
}

const handsOn = new Map<string, THREE.BufferGeometry>();
/** Both hands on the wheel of a car. */
function handsOf(id: CarId, look: LookId): THREE.BufferGeometry {
  const who = personPack(look), key = who ? `${id} ${look}` : id;
  let g = handsOn.get(key);
  if (!g) { const i = INSIDES[id], r = steeringOf(id).radius * i.grip; handsOn.set(key, (g = mergeShaded(i.hands.flatMap((a) => (who ? [grip(id, a, r, who.hand)] : hand(a, r)))))); }
  return g;
}

/** A character's hand round the rim (made with the characters: people/hand.ts), in its three colours; the wrist bends toward where the arm comes from. */
function grip(car: CarId, angle: number, r: number, colors: readonly number[]): THREE.BufferGeometry {
  const m = unpackMesh(personHand()), left = angle < Math.PI / 2, side = left ? 1 : -1, c = colors.map((x) => new THREE.Color(x)), g = new THREE.BufferGeometry(), n = m.p.length / 3, col = new Float32Array(n * 3), v = new THREE.Vector3();
  // (Modelled as the left hand; the right one is its mirror picture across the rim, so its triangles run the other way round.)
  const p = m.p.slice(), nn = Float32Array.from(m.n, (x) => x / 127), t = Array.from(m.t);
  if (!left) for (let i = 0; i < n; i++) { p[i * 3 + 1] *= -1; nn[i * 3 + 1] *= -1; }
  if (side < 0) for (let i = 0; i < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
  // From the rim to the shoulder, seen from the rim: x outward, y along it.
  const w = steeringOf(car), hip = SHAPES[car].seats[0], arm = new THREE.Vector3(hip[0] + side * SHOULDER.x - w.at[0], hip[1] + SHOULDER.y + ORIGIN - w.at[1], hip[2] + SHOULDER.z - (leanBack(car, 0) * SHOULDER.y) / NECK.y - w.at[2]).applyAxisAngle(new THREE.Vector3(1, 0, 0), -w.tilt)
    .sub(new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0)).applyAxisAngle(new THREE.Vector3(0, 0, 1), -angle), bend = [arm.x / -arm.z, arm.y / -arm.z];
  for (let i = 0; i < n; i++) { const back = Math.max(0, -p[i * 3 + 2] - 0.026), k = (back * back) / (back + 0.02); p[i * 3] += bend[0] * k; p[i * 3 + 1] += bend[1] * k; }
  const turn = new THREE.Matrix4().makeRotationZ(angle);
  for (let i = 0; i < n; i++) {
    v.set(nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2]).transformDirection(turn);
    const k = (0.4 + 0.6 * Math.max(0, v.dot(LIGHT_DIR)) + 0.22 * Math.max(0, v.y)) * (0.35 + 0.65 * (m.a[i] / 255)), q = c[Math.min(2, m.m[i])];
    col[i * 3] = q.r * k; col[i * 3 + 1] = q.g * k; col[i * 3 + 2] = q.b * k;
  }
  const bare = colors.map((x) => isFlesh(x, colors[2], false));
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)).setAttribute('normal', new THREE.BufferAttribute(nn, 3)).setAttribute('color', new THREE.BufferAttribute(col, 3)).setAttribute('flesh', fleshOf(n, (i) => { const k = Math.min(2, m.m[i]); return bare[k] ? [0, 0.6 * FINGERS, FINGERS][k] : -1; })).setIndex(t);
  return g.toNonIndexed().applyMatrix4(turn.setPosition(Math.cos(angle) * r, Math.sin(angle) * r, 0));
}

/** The arm of a character, modelled along +Z with the hand at 1, ring by ring in its colours. */
function armOf(rings: readonly Sleeve[], skin: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], thick = (z: number): number => (z < 0.55 ? 0.042 - 0.006 * (z / 0.55) : 0.036 - 0.014 * ((z - 0.55) / 0.45)), up = new THREE.Vector3(), c = new THREE.Color();
  let from = 0;
  for (const r of rings) {
    const long = r.to - from, last = r === rings[rings.length - 1], g = new THREE.CylinderGeometry(1, 1, long, 24, Math.max(1, Math.round(long * 50))).rotateX(Math.PI / 2).translate(0, 0, from + long / 2), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      // (The last one runs into the hand.)
      const z = p.getZ(i), end = last ? Math.max(0, z - 0.84) * 3.4 : Math.max(0, 1 - (r.to - z) / 0.006) * 0.12, x = p.getX(i), y = p.getY(i), wide = thick(z) * r.wide * (1 - end);
      const k = wide * (r.cloth ? 1 + 0.07 * fold(x * wide, y * wide, z) : 1);
      p.setXYZ(i, x * k, y * k, z);
    }
    g.computeVertexNormals();
    const o = g.toNonIndexed(), n = o.getAttribute('normal'), q = o.getAttribute('position'), col = new Float32Array(n.count * 3); c.set(r.color);
    for (let i = 0; i < n.count; i++) {
      up.set(n.getX(i), n.getY(i), n.getZ(i));
      const k = (0.34 + 0.5 * Math.max(0, up.y * 0.8 - up.z * 0.3) + 0.1 * Math.max(0, -up.x)) * (r.cloth ? 0.86 + 0.14 * fold(q.getX(i), q.getY(i), q.getZ(i)) : 1);
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    const bare = isFlesh(r.color, skin, false) ? 0 : -1;
    parts.push(o.setAttribute('color', new THREE.BufferAttribute(col, 3)).setAttribute('flesh', fleshOf(n.count, () => bare)));
    from = r.to;
  }
  return mergeShaded(parts);
}
const armsOf = new Map<LookId, THREE.BufferGeometry>();

/** A mirror's glass with round corners, facing the driver (-Z); its picture runs the other way across, as in a real mirror. `uv` says what it shows at each place (-0.5..0.5). */
function pane(m: Glass, uv: (x: number, y: number) => readonly [number, number]): THREE.BufferGeometry {
  const p = [0, 0, 0], t = [0.5, 0.5], index: number[] = [], n = 36, soft = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v), 0.42);
  [t[0], t[1]] = uv(0, 0);
  for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, x = soft(Math.cos(a)) / 2, y = soft(Math.sin(a)) / 2; p.push(x * m.width, y * m.height, 0); t.push(...uv(x, y)); index.push(0, 1 + ((i + 1) % n), 1 + i); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)).setIndex(index);
}

/** The lights on a steering wheel (CarInside.revLights), LIGHT_POINTS each, in wheel space: so many of them are drawn as burn. */
const LIGHT_POINTS = 24;
function lightsOf(l: NonNullable<CarInside['revLights']>): THREE.BufferGeometry {
  const p: number[] = [], c: number[] = [], color = new THREE.Color(), n = LIGHT_POINTS / 3;
  for (const { at: [x, y, z], color: hex } of l.each) {
    color.set(hex); const point = (i: number): number[] => { const a = (i / n) * 2 * Math.PI; return [x + (Math.cos(a) * l.wide) / 2, y + (Math.sin(a) * l.high) / 2, z]; };
    for (let i = 0; i < n; i++) { p.push(x, y, z, ...point(i + 1), ...point(i)); for (const k of [1.25, 0.8, 0.8]) c.push(color.r * k, color.g * k, color.b * k); } // (brighter in the middle)
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
}

export interface CockpitState {
  steer: number; speedKmh: number; distanceKm: number; now: number;
  /** Gear (-1 reverse), revs, and where the red begins for what is under the bonnet now: in a police chase not the car's own engine. */
  gear: number; rpm: number; redline: number;
  /** How far whoever drives has turned their head, rad: their arms go along. (0 for their own eyes: a shoulder would come into the picture.) */
  turned?: number;
  /** Dash display in miles (settings). */
  mph?: boolean;
  /** Hazard tell-tale lit this frame. */
  hazardLit?: boolean;
  /** Where the car is: the road, world distance along it, metres from the median; and the friends on it (the first `others` of the list). */
  road?: Road; z?: number; lane?: number; friends?: readonly { z: number; color: number }[]; others?: number;
}

const NOT_USED = new THREE.Vector2(1, 1);
const NOBODY: readonly { z: number; color: number }[] = [];

export class Cockpit {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly root = new THREE.Group();
  readonly mirrorSurfaces: THREE.Mesh[] = [];
  /** The other people in the car the camera is in, car-local (fill per frame: begin, add, end). */
  readonly occupants: AvatarInstances;
  private car: CarId | null = null;
  private look: LookId = 'driver';
  private inside: CarInside = INSIDES[DEFAULT_CAR];
  private readonly paint = new THREE.Color(0xffffff);
  /** Detail for the quality tier (0 High to 2 Low), and the one shown: a finer one may still be on its way. */
  private detail = 2;
  private shown = -1;
  private readonly fixed: THREE.Mesh;
  private readonly frame: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly rimMat = interiorMaterial(THREE.FrontSide, true);
  /** The dark behind holes low in the model (lookRound.ts, tubOf): a box seen from inside, and so open to the eye above it. */
  private readonly tub = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: 0x040506, fog: false, side: THREE.BackSide }));
  private readonly screens: THREE.Mesh[] = [];
  private readonly hands: THREE.Mesh;
  private readonly wheel = new THREE.Group();
  /** Lights on the steering wheel that burn now; nothing is drawn while none does. */
  private readonly revs = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ fog: false, vertexColors: true }));
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly display = new DashDisplay();
  private readonly dash: DashState = { speedKmh: 0, gear: 1, rpm: 0, redline: 7000, distanceKm: 0, mph: false, hazard: false, road: null, z: 0, others: NOBODY, count: 0 };
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly screenMat: THREE.MeshBasicMaterial;
  readonly mirrorMat: THREE.MeshBasicMaterial;
  private readonly glow = new THREE.Color();
  private mirrorLive = false;
  /** What is broken of the windscreen (P4, P7C): hidden while intact. */
  private readonly crack: THREE.Mesh;
  private readonly damage = { kdCracks: WORLD.kdCracks, vKdDamage: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color() } };
  private windshieldState: WindshieldState = INTACT;
  /** Drops and wipers (P7). */
  readonly rainGlass: Windshield;
  /** The finished world behind the interior, when the interior has a target of its own (picture.ts). */
  private readonly backdrop: THREE.Mesh;
  private readonly backdropMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX, depthWrite: false, toneMapped: false,
    fragmentShader: `uniform sampler2D tWorld; uniform vec2 uUsed; varying vec2 vUv;\n${SPEED_BLUR}\nvoid main() { gl_FragColor = vec4( kdRushing( tWorld, vUv, uUsed, uUsed - 0.5 / vec2( textureSize( tWorld, 0 ) ) ), 1.0 ); }`,
    uniforms: { tWorld: { value: null }, uUsed: { value: new THREE.Vector2(1, 1) }, uBlur: { value: new THREE.Vector4() } },
  });
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly shoulder = new THREE.Vector3();
  private readonly posture = newPosture();
  private readonly body = new THREE.Matrix4();
  private readonly wheelCentre = new THREE.Vector3();
  private reach = 0.2;
  private readonly armGeo: THREE.BufferGeometry;
  /** The points of the arm before this one are cloth. */
  private readonly sleeveEnd: number;
  private shirt = -1;
  private readonly tiltEuler = new THREE.Euler();
  private readonly forwardZ = new THREE.Vector3(0, 0, 1);
  private readonly turnBack = new THREE.Quaternion();

  constructor(mirrorTexture: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.03, 5);
    this.scene.add(this.root);
    this.backdrop = new THREE.Mesh(fullscreenTriangle(), this.backdropMat);
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = 10; // after all that hides it, and as far away as can be: only what one sees of it is worked out
    this.backdrop.visible = false;
    this.scene.add(this.backdrop);
    const mat = (opts: THREE.MeshBasicMaterialParameters) => {
      const m = new THREE.MeshBasicMaterial({ fog: false, ...opts });
      this.materials.push(m);
      return m;
    };
    const empty = new THREE.BufferGeometry();
    const plain = this.stuff(DEFAULT_CAR);
    this.fixed = new THREE.Mesh(empty, plain[0]);
    this.frame = new THREE.Mesh(empty, plain[1]);
    this.rim = new THREE.Mesh(empty, this.rimMat);
    for (const m of [this.fixed, this.frame, this.rim]) m.frustumCulled = false;
    this.root.add(this.fixed, this.frame, this.tub);

    // ---- people in the other seats (P3): drawn in this pass so the interior and they share one depth range
    this.occupants = new AvatarInstances(this.root, withSkin(mat({ vertexColors: true })), PASSENGER_SEATS + 1, true);

    // ---- the displays share one picture (their places: setCar)
    this.screenMat = new THREE.MeshBasicMaterial({ fog: false, map: this.display.texture });

    // ---- the steering wheel turns, with the hands on it
    const skin = withSkin(mat({ vertexColors: true }));
    this.revs.visible = this.revs.frustumCulled = false;
    this.wheel.add(this.rim, (this.hands = new THREE.Mesh(empty, skin)), this.revs);
    this.root.add(this.wheel);

    // ---- arms (follow the hands on the rim)
    const cloth = new THREE.CylinderGeometry(0.031, 0.04, 0.84, 20, 42).rotateX(Math.PI / 2).translate(0, 0, 0.42), at = cloth.getAttribute('position');
    for (let i = 0; i < at.count; i++) { const k = 1 + 0.05 * fold(at.getX(i), at.getY(i), at.getZ(i)); at.setXY(i, at.getX(i) * k, at.getY(i) * k); }
    const sleeve = shaded(cloth, 0xffffff);
    const cuff = shaded(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 20, 1).rotateX(Math.PI / 2).translate(0, 0, 0.83), 0x6a6a6e);
    const wrist = shaded(new THREE.CylinderGeometry(0.023, 0.028, 0.18, 16, 1).rotateX(Math.PI / 2).translate(0, 0, 0.91), GLOVE);
    this.armGeo = mergeShaded([sleeve, cuff, wrist]);
    this.sleeveEnd = sleeve.getAttribute('position').count + cuff.getAttribute('position').count;
    this.setShirt(0x2e4a6b);
    this.armL = new THREE.Mesh(this.armGeo, skin);
    this.armR = new THREE.Mesh(this.armGeo, skin);
    this.root.add(this.armL, this.armR);

    // ---- cracks on the windscreen, drops and wipers, and the mirror
    crackTexture();
    this.crack = new THREE.Mesh(empty, new THREE.ShaderMaterial({ vertexShader: CRACK_VERTEX, fragmentShader: CRACK_FRAGMENT, uniforms: this.damage, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    this.crack.userData.warm = true;
    this.crack.renderOrder = 3;
    this.crack.visible = false;
    this.crack.frustumCulled = false;
    this.root.add(this.crack);
    this.rainGlass = new Windshield(this.root);
    // The mirror on the windscreen, then the door mirrors, which show their side of the same picture.
    this.mirrorMat = new THREE.MeshBasicMaterial({ fog: false, map: mirrorTexture });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(empty, this.mirrorMat);
      this.mirrorSurfaces.push(m);
      this.root.add(m);
    }
    this.setCar(DEFAULT_CAR);
  }

  /** Detail for the quality tier: 0 High, 1 Medium, 2 Low. Call it again when that level of the car has come. */
  setDetail(level: number): void {
    this.detail = level;
    if (this.car) this.shape(this.car);
  }

  /** What the inside is drawn with: of a car with pictures (skins/) its own, made once. */
  stuff(car: CarId): readonly [THREE.Material, THREE.Material, THREE.Material] {
    const key = isPictured(car) ? car : 'plain';
    let m = this.stuffs.get(key);
    if (!m) this.stuffs.set(key, (m = key === 'plain' ? [interiorMaterial(), interiorMaterial(THREE.DoubleSide), this.rimMat] : [interiorMaterial(THREE.FrontSide, false, key), interiorMaterial(THREE.DoubleSide, false, key), interiorMaterial(THREE.FrontSide, true, key, this.rimMat.uniforms.uPart)]));
    else return m;
    // (Each set stays in the scene, unseen, whoever's inside is shown: so its shaders are made with all others, ahead of time, again after a change of quality.)
    for (const x of m) { const w = new THREE.Mesh(new THREE.BufferGeometry(), x); w.visible = w.frustumCulled = w.matrixAutoUpdate = false; w.userData.warm = true; this.scene.add(w); }
    return m;
  }
  private readonly stuffs = new Map<CarId | 'plain', readonly [THREE.Material, THREE.Material, THREE.Material]>();

  private shape(car: CarId): void {
    const level = Math.min(2, readyLevel(car, this.detail));
    if (level === this.shown) return;
    this.shown = level;
    const c = cabinOf(car, level);
    this.fixed.geometry = c.fixed;
    this.frame.geometry = c.frame;
    this.rim.geometry = c.rim;
    this.crack.geometry = c.screen;
    const [fixed, frame, rim] = this.stuff(car);
    this.fixed.material = fixed; this.frame.material = frame; this.rim.material = rim;
    this.rainGlass.setGlass(c.screen, c.low, c.up, c.wide, INSIDES[car].wipers);
  }

  /** Whose inside it is (or that of the car that stands in for it). The shapes are made once per car and level. */
  setCar(id: CarId): void {
    const car = shownAs(id);
    if (car === this.car) return;
    this.car = car;
    this.shown = -1;
    this.shape(car);
    const o = (this.inside = INSIDES[car]), w = steeringOf(car);
    this.coat();
    const tub = tubOf(car);
    this.tub.scale.set(tub.x, -tub.y, tub.z);
    this.wheelCentre.set(w.at[0], w.at[1] - ORIGIN, w.at[2]);
    this.tiltEuler.set(w.tilt, 0, 0);
    this.reach = w.radius * o.grip;
    this.rim.scale.setScalar(w.radius);
    this.wheel.position.copy(this.wheelCentre);
    this.hands.geometry = handsOf(car, this.look);
    this.revs.geometry.dispose();
    this.revs.geometry = o.revLights ? lightsOf(o.revLights) : new THREE.BufferGeometry();
    this.revs.visible = false;
    // Displays: each a flat piece of the one picture, facing the driver (-Z).
    this.display.setCar(o);
    for (const s of this.screens) { this.root.remove(s); s.geometry.dispose(); }
    this.screens.length = 0;
    for (const s of o.screens) {
      const g = new THREE.PlaneGeometry(s.width, s.height), uv = g.getAttribute('uv'), [x, y, wide, high] = s.shows, [W, H] = o.picture;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * wide) / W, 1 - (y + (1 - uv.getY(i)) * high) / H);
      const m = new THREE.Mesh(g.rotateY(Math.PI).rotateX(s.lean).rotateY(s.turn ?? 0).translate(s.at[0], s.at[1] - ORIGIN, s.at[2]), this.screenMat);
      this.screens.push(m);
      this.root.add(m);
    }
    const put = (m: THREE.Mesh, g: Glass, side: 1 | -1, uv: (x: number, y: number) => readonly [number, number]): void => {
      m.geometry.dispose();
      m.geometry = pane(g, uv).rotateX(g.lean ?? 0).rotateY(-side * g.turn);
      m.userData.glass = g; // (policeMirror.ts)
      this.placeAt(m, g.at, side);
    };
    put(this.mirrorSurfaces[0], o.mirror, 1, (x, y) => [0.5 + x, 0.5 + y]);
    for (const [i, s] of [[1, 1], [2, -1]] as const) put(this.mirrorSurfaces[i], o.doorMirror, s, (x, y) => [0.5 + s * 0.27 + x * 0.4, 0.12 + 0.8 * (y + 0.5)]);
    INSIDE.uRoof.value.set(o.roof[0] - ORIGIN, o.roof[1], o.roof[2], o.roof[3]);
    INSIDE.uDoor.value.set(o.sill - ORIGIN, o.side, o.glow ? o.glow.height - ORIGIN : 9, 0);
    this.dash.redline = specOf(car).engine.redline;
  }
  private placeAt(m: THREE.Mesh, at: P3, side: 1 | -1): void { m.position.set(side * at[0], at[1] - ORIGIN, at[2]); }

  get carId(): CarId { return this.car ?? DEFAULT_CAR; }

  /** Place the interior at the car's interpolated pose and animate it. Camera: driver's eye plus look offsets. */
  update(carPos: THREE.Vector3, carRot: THREE.Quaternion, viewCamera: THREE.PerspectiveCamera, s: CockpitState): void {
    this.root.position.copy(carPos);
    this.root.quaternion.copy(carRot);
    this.camera.position.copy(viewCamera.position);
    this.camera.quaternion.copy(viewCamera.quaternion);
    this.turnBack.copy(carRot).invert();
    // Who looks back leans over close beside the headrest (lookRound.ts).
    const behind = this.tmp.set(0, 0, -1).applyQuaternion(viewCamera.quaternion).applyQuaternion(this.turnBack).z < 0;
    this.tub.visible = behind && this.frame.visible;
    this.camera.near = behind ? 0.02 : 0.03;
    this.camera.fov = viewCamera.fov;
    this.camera.aspect = viewCamera.aspect;
    this.camera.updateProjectionMatrix();

    // Steering wheel, tilted toward the driver.
    const wheelAngle = -s.steer * this.inside.lock, [left, right] = this.inside.hands;
    this.wheel.rotation.copy(this.tiltEuler);
    this.wheel.rotateZ(wheelAngle);
    this.wheel.updateMatrix();
    this.rim.updateMatrix();
    this.rimMat.uniforms.uPart.value.multiplyMatrices(this.wheel.matrix, this.rim.matrix);

    // The hands turn with the rim. Wheel-space +X is the car's left.
    seated(this.carId, 0, posture(this.carId, 0, s.turned ?? 0, this.posture), this.body);
    this.placeArm(this.armL, 1, left + wheelAngle);
    this.placeArm(this.armR, -1, right + wheelAngle);

    // The world's light in the car's axes.
    INSIDE.uTurn.value.setFromMatrix4(this.root.matrixWorld.makeRotationFromQuaternion(carRot));
    INSIDE.uSunIn.value.copy(WORLD.kdSunDir.value).applyQuaternion(this.turnBack);
    INSIDE.uEyeIn.value.copy(viewCamera.position).sub(carPos).applyQuaternion(this.turnBack);
    INSIDE.uLane.value.set(s.lane ?? -6, s.z === undefined ? 0 : s.z - WORLD.kdOriginZ.value); // (from the origin of the scene, as tunnels and lamps are counted)

    const d = this.dash;
    d.gear = s.gear;
    d.rpm = s.rpm * (d.redline / s.redline); // (the red on the dials is painted for the car's own engine: the needle gets there when it should)
    const row = this.inside.revLights, share = d.rpm / d.redline, lit = row ? Math.min(row.each.length, Math.floor(((share - row.from) / (row.to - row.from)) * (row.each.length - 1)) + 1) : 0;
    if ((this.revs.visible = lit > 0)) this.revs.geometry.setDrawRange(0, lit * LIGHT_POINTS);
    d.speedKmh = Math.abs(s.speedKmh);
    d.distanceKm = s.distanceKm;
    d.mph = s.mph ?? false;
    d.hazard = s.hazardLit ?? false;
    d.road = s.road ?? null;
    d.z = s.z ?? 0;
    d.others = s.friends ?? NOBODY;
    d.count = s.others ?? 0;
    this.display.update(s.now, d);
  }

  /** Whose hands are on the wheel: the driver's, in the colour of their shirt, or a character's (as soon as it is here). */
  setDriver(look: LookId, shirt: number): void {
    this.setShirt(shirt);
    const who = personPack(look) ? look : 'driver';
    if (who === this.look) return;
    this.look = who;
    if (this.car) this.hands.geometry = handsOf(this.car, who);
    let arm = armsOf.get(who);
    if (!arm) armsOf.set(who, (arm = who === 'driver' ? this.armGeo : armOf(personPack(who)!.sleeve, personPack(who)!.hand[2])));
    this.armL.geometry = this.armR.geometry = arm;
  }

  /** The colour of the car, for what is painted metal inside (interior.ts), in cars where that shows. */
  setPaint(color: THREE.Color): void {
    this.paint.copy(color); this.coat();
  }

  private coat(): void {
    if (this.inside.painted) INSIDE.uCoat.value.copy(this.paint); else INSIDE.uCoat.value.setScalar(1);
  }

  /** The driver's sleeves in their colour, like the shirts of the people outside. */
  private setShirt(color: number): void {
    if (color === this.shirt) return;
    this.shirt = color;
    const c = new THREE.Color(color), a = this.armGeo.getAttribute('color'), p = this.armGeo.getAttribute('position'), n = this.armGeo.getAttribute('normal');
    for (let i = 0; i < this.sleeveEnd; i++) {
      // Light from above, darker underneath and in the folds.
      const k = (0.3 + 0.36 * Math.max(0, n.getY(i) * 0.8 - n.getZ(i) * 0.3) + 0.08 * Math.max(0, -n.getX(i))) * (0.84 + 0.16 * fold(p.getX(i), p.getY(i), p.getZ(i)));
      a.setXYZ(i, c.r * k, c.g * k, c.b * k);
    }
    a.needsUpdate = true;
  }

  setMirrorTexture(tex: THREE.Texture, live: boolean): void {
    this.mirrorLive = live;
    this.mirrorMat.map = tex;
    this.mirrorMat.needsUpdate = true;
  }

  /**
   * Light inside the car: the unlit interior is tinted by it. `lights` 0..1: the car's lights are on, so the
   * instruments are lit by themselves (dimmer than daylight, as they would dazzle). `sky`: colour low in the sky, for the
   * painted mirror picture of the Low level.
   */
  setAmbient(color: THREE.Color, lights: number, sky: readonly [number, number, number]): void {
    for (const m of this.materials) m.color.copy(color);
    INSIDE.uInside.value.set(color.r, color.g, color.b);
    this.damage.uLight.value.copy(color);
    this.screenMat.color.setScalar(Math.max(0.95 * color.g, 0.5 * lights + 0.12));
    this.glow.set(this.inside.glow?.color ?? 0).multiplyScalar(0.05 * lights * (0.35 + 1.5 * lights));
    INSIDE.uGlow.value.set(this.glow.r, this.glow.g, this.glow.b);
    if (this.mirrorLive) this.mirrorMat.color.setScalar(1);
    else this.mirrorMat.color.setRGB(sky[0], sky[1], sky[2], THREE.LinearSRGBColorSpace).multiplyScalar(1.6);
  }

  /**
   * The windscreen of the car the camera sits in: INTACT, CRACKED (after a hard hit) or SHATTERED (crash), `age` seconds
   * after the hit at `shift` (glass.ts, hitShift). Nothing is built. One more draw call while damaged.
   */
  setWindshield(state: WindshieldState, age = 1, shift = 0): void {
    this.windshieldState = state;
    this.crack.visible = state !== INTACT;
    this.damage.vKdDamage.value.set(state, age, shift);
  }

  /** Roof and pillars; not while the camera flies out past them after a crash. */
  setRoof(on: boolean): void {
    this.frame.visible = on;
  }

  get windshield(): WindshieldState {
    return this.windshieldState;
  }

  /** Draw the interior over the world: onto the same canvas, or into its own target with the world as background. */
  render(renderer: THREE.WebGLRenderer, picture: { worldTexture: THREE.Texture | null; used: THREE.Vector2; whole: THREE.Vector2; rush: THREE.Vector3 } | null): void {
    this.backdrop.visible = picture !== null;
    this.rainGlass.setWorld(picture ? picture.worldTexture : null, picture ? picture.used : NOT_USED, picture ? picture.whole : NOT_USED);
    if (picture) {
      this.backdropMat.uniforms.tWorld.value = picture.worldTexture;
      this.backdropMat.uniforms.uUsed.value.copy(picture.used);
      this.backdropMat.uniforms.uBlur.value.set(picture.rush.x, picture.rush.y, picture.rush.z * 0.8, 0);
      renderer.render(this.scene, this.camera);
      return;
    }
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  /** Point an arm (modelled along +Z, hand at z = 1) from the left (1) or right (-1) shoulder to a point on the rim, in car space. */
  private placeArm(arm: THREE.Mesh, side: number, rimAngle: number): void {
    // (It goes along with the body; that may be drawn a little smaller, the arms are not.)
    const from = this.tmp.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z), shoulder = this.shoulder.copy(from).applyMatrix4(this.body).addScaledVector(from, 1 - seatSize(this.carId, 0));
    this.tmp.set(Math.cos(rimAngle) * (this.reach + 0.02), Math.sin(rimAngle) * (this.reach + 0.02), -0.02).applyEuler(this.tiltEuler).add(this.wheelCentre);
    this.tmp2.copy(this.tmp).sub(shoulder);
    const len = this.tmp2.length();
    arm.position.copy(shoulder);
    arm.quaternion.setFromUnitVectors(this.forwardZ, this.tmp2.divideScalar(len));
    arm.scale.set(1, 1, len);
  }
}

/** Driver eye used by the cockpit camera, re-exported for the mirror camera. */
export { DRIVER_EYE };
