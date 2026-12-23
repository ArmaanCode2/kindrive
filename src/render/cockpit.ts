// The car's inside seen from a seat, drawn in its own pass (near 0.03 m, far 5 m) after the world, so nearby detail
// never forces a tiny near plane on the whole scene. Coordinates are car-local relative to the physics body origin: +Z
// forward, +X left, +Y up. Its shapes come from cabinKit.ts, its light from interior.ts.
import * as THREE from 'three';
import { PASSENGER_SEATS } from '../net/protocol';
import { CAR_IDS, CARS, DEFAULT_CAR, type CarId } from '../vehicle/cars';
import type { Road } from '../world/road';
import { AvatarInstances } from './avatar';
import { cabinOf, DISPLAY, DOOR_MIRROR, MIRROR_SIZE, WHEEL } from './cabinKit';
import { DRIVER_EYE } from './cameras';
import { DashDisplay, type DashState } from './cockpitTextures';
import { FULLSCREEN_VERTEX, fullscreenTriangle, SPEED_BLUR } from './fullscreen';
import { crackTexture, INTACT, type WindshieldState } from './glass';
import { INSIDE, interiorMaterial } from './interior';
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

/** Radius of the steering wheel, and where the hands hold it (quarter to three; wheel-space +X is the car's left). */
const RIM = WHEEL.radius;
const HANDS_AT: readonly [number, number] = [(12 * Math.PI) / 180, (168 * Math.PI) / 180];
const LIGHT_DIR = new THREE.Vector3(0.2, 0.7, -0.6).normalize();
/** Colour of the lines of light, per car. */
const STRIP: Record<CarId, number> = { hatchback: 0x4fc3ff, sedan: 0xffb066, sports: 0xff4a3a };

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
  return out;
}

/** A hand on the rim at `angle`, in wheel space: its back toward the driver (-Z), fingers over the rim, the thumb along it. */
function hand(angle: number): THREE.BufferGeometry[] {
  const place = new THREE.Matrix4().makeRotationZ(angle).setPosition(Math.cos(angle) * RIM, Math.sin(angle) * RIM, 0); // x: outwards, y: along the rim
  const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(1, 14, 10).scale(0.034, 0.041, 0.021).translate(0.018, 0, -0.02)];
  for (let i = 0; i < 4; i++) parts.push(new THREE.CapsuleGeometry(0.0095, 0.03, 4, 8).rotateZ(Math.PI / 2).rotateY(0.25).translate(-0.012, -0.029 + i * 0.0195, -0.021));
  parts.push(new THREE.CapsuleGeometry(0.0105, 0.034, 4, 8).rotateZ(angle < Math.PI / 2 ? 0.5 : -0.5).translate(-0.006, angle < Math.PI / 2 ? 0.044 : -0.044, -0.018));
  return parts.map((g) => shaded(g.applyMatrix4(place), GLOVE));
}

export interface CockpitState {
  steer: number; speedKmh: number; distanceKm: number; now: number;
  /** Gear (-1 reverse) and revs of the car; 0 or left out: a friend's car, made up from its speed. */
  gear?: number; rpm?: number;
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
  private readonly fixed: THREE.Mesh;
  private readonly frame: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly rimMat = interiorMaterial(THREE.FrontSide, true);
  private readonly strips: THREE.Mesh;
  private readonly stripMat: THREE.MeshBasicMaterial;
  private readonly wheel = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly display = new DashDisplay();
  private readonly dash: DashState = { speedKmh: 0, gear: 1, rpm: 0, redline: 7000, distanceKm: 0, mph: false, hazard: false, road: null, z: 0, others: NOBODY, count: 0 };
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly screenMat: THREE.MeshBasicMaterial;
  private readonly mirrorMat: THREE.MeshBasicMaterial;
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
    vertexShader: FULLSCREEN_VERTEX, depthTest: false, depthWrite: false, toneMapped: false,
    fragmentShader: `uniform sampler2D tWorld; uniform vec2 uUsed; varying vec2 vUv;\n${SPEED_BLUR}\nvoid main() { gl_FragColor = vec4( kdRushing( tWorld, vUv, uUsed, uUsed - 0.5 / vec2( textureSize( tWorld, 0 ) ) ), 1.0 ); }`,
    uniforms: { tWorld: { value: null }, uUsed: { value: new THREE.Vector2(1, 1) }, uBlur: { value: new THREE.Vector4() } },
  });
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly shoulderL = new THREE.Vector3(0.57, 0.27, -0.22);
  private readonly shoulderR = new THREE.Vector3(0.17, 0.27, -0.22);
  private readonly wheelCentre = new THREE.Vector3(...WHEEL.at);
  private readonly armGeo: THREE.BufferGeometry;
  /** The points of the arm before this one are cloth. */
  private readonly sleeveEnd: number;
  private shirt = -1;
  private readonly tiltEuler = new THREE.Euler(WHEEL.tilt, 0, 0);
  private readonly forwardZ = new THREE.Vector3(0, 0, 1);
  private readonly turnBack = new THREE.Quaternion();

  constructor(mirrorTexture: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.03, 5);
    this.scene.add(this.root);
    this.backdrop = new THREE.Mesh(fullscreenTriangle(), this.backdropMat);
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -10;
    this.backdrop.visible = false;
    this.scene.add(this.backdrop);
    const mat = (opts: THREE.MeshBasicMaterialParameters) => {
      const m = new THREE.MeshBasicMaterial({ fog: false, ...opts });
      this.materials.push(m);
      return m;
    };
    const empty = new THREE.BufferGeometry();
    this.fixed = new THREE.Mesh(empty, interiorMaterial());
    this.frame = new THREE.Mesh(empty, interiorMaterial(THREE.DoubleSide));
    this.rim = new THREE.Mesh(empty, this.rimMat);
    this.strips = new THREE.Mesh(empty, (this.stripMat = new THREE.MeshBasicMaterial({ fog: false })));
    for (const m of [this.fixed, this.frame, this.rim, this.strips]) m.frustumCulled = false;
    this.root.add(this.fixed, this.frame, this.strips);

    // ---- people in the other seats (P3): drawn in this pass so the interior and they share one depth range
    this.occupants = new AvatarInstances(this.root, mat({ vertexColors: true }), PASSENGER_SEATS + 1, true);

    // ---- the display (its picture faces the driver: -Z)
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(DISPLAY.width, DISPLAY.height).rotateY(Math.PI).rotateX(DISPLAY.tilt), (this.screenMat = new THREE.MeshBasicMaterial({ fog: false, map: this.display.texture })));
    screen.position.set(...DISPLAY.at);
    screen.position.z -= 0.0005;
    this.root.add(screen);

    // ---- the steering wheel turns, with the hands on it
    const skin = mat({ vertexColors: true });
    this.wheel.add(this.rim, new THREE.Mesh(mergeShaded(HANDS_AT.flatMap(hand)), skin));
    this.rim.scale.setScalar(RIM);
    this.wheel.position.copy(this.wheelCentre);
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
    // Flip u so the picture is mirrored left-to-right, as a real mirror shows it.
    const mirrorGeo = new THREE.PlaneGeometry(MIRROR_SIZE.width, MIRROR_SIZE.height).rotateY(Math.PI).rotateX(-0.05);
    const muv = mirrorGeo.getAttribute('uv');
    for (let i = 0; i < muv.count; i++) muv.setX(i, 1 - muv.getX(i));
    this.mirrorSurfaces.push(new THREE.Mesh(mirrorGeo, (this.mirrorMat = new THREE.MeshBasicMaterial({ fog: false, map: mirrorTexture }))));
    this.root.add(this.mirrorSurfaces[0]);
    // The door mirrors show their side of the same picture.
    for (const s of [1, -1]) {
      const g = new THREE.PlaneGeometry(DOOR_MIRROR.width, DOOR_MIRROR.height).rotateY(Math.PI), uv = g.getAttribute('uv'), p = g.getAttribute('position');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + s * 0.27 - (p.getX(i) / DOOR_MIRROR.width) * -0.4, 0.12 + 0.8 * uv.getY(i));
      const m = new THREE.Mesh(g.rotateY(s * -DOOR_MIRROR.turn), this.mirrorMat);
      this.mirrorSurfaces.push(m);
      this.root.add(m);
    }
    for (const id of CAR_IDS) cabinOf(id); // made while the game loads, not when somebody changes cars
    this.setCar(DEFAULT_CAR);
  }

  /** Whose inside it is. The shapes are made once per car. */
  setCar(car: CarId): void {
    if (car === this.car) return;
    this.car = car;
    const c = cabinOf(car);
    this.fixed.geometry = c.fixed;
    this.frame.geometry = c.frame;
    this.rim.geometry = c.rim;
    this.strips.geometry = c.strips;
    this.crack.geometry = c.screen;
    this.rainGlass.setGlass(c.screen, c.low, c.up);
    this.mirrorSurfaces[0].position.copy(c.mirror);
    for (const [i, s] of [[1, 1], [2, -1]]) this.mirrorSurfaces[i].position.set(s * (c.doorMirror.x - Math.sin(DOOR_MIRROR.turn) * 0.006), c.doorMirror.y, c.doorMirror.z - Math.cos(DOOR_MIRROR.turn) * 0.006);
    INSIDE.uRoof.value.copy(c.roof);
    this.dash.redline = CARS[car].engine.redline;
  }

  /** Place the interior at the car's interpolated pose and animate it. Camera: driver's eye plus look offsets. */
  update(carPos: THREE.Vector3, carRot: THREE.Quaternion, viewCamera: THREE.PerspectiveCamera, s: CockpitState): void {
    this.root.position.copy(carPos);
    this.root.quaternion.copy(carRot);
    this.camera.position.copy(viewCamera.position);
    this.camera.quaternion.copy(viewCamera.quaternion);
    this.camera.fov = viewCamera.fov;
    this.camera.aspect = viewCamera.aspect;
    this.camera.updateProjectionMatrix();

    // Steering wheel: about 2.5 rad lock to lock per side, tilted toward the driver.
    const wheelAngle = -s.steer * 2.5;
    this.wheel.rotation.set(WHEEL.tilt, 0, 0);
    this.wheel.rotateZ(wheelAngle);
    this.wheel.updateMatrix();
    this.rim.updateMatrix();
    this.rimMat.uniforms.uPart.value.multiplyMatrices(this.wheel.matrix, this.rim.matrix);

    // The hands turn with the rim. Wheel-space +X is the car's left.
    this.placeArm(this.armL, this.shoulderL, HANDS_AT[0] + wheelAngle);
    this.placeArm(this.armR, this.shoulderR, HANDS_AT[1] + wheelAngle);

    // The world's light in the car's axes.
    INSIDE.uTurn.value.setFromMatrix4(this.root.matrixWorld.makeRotationFromQuaternion(carRot));
    this.turnBack.copy(carRot).invert();
    INSIDE.uSunIn.value.copy(WORLD.kdSunDir.value).applyQuaternion(this.turnBack);
    INSIDE.uEyeIn.value.copy(viewCamera.position).sub(carPos).applyQuaternion(this.turnBack);
    INSIDE.uLane.value.set(s.lane ?? -6, (s.z ?? 0) % 1000);

    const kmh = Math.abs(s.speedKmh), known = !!s.gear && s.rpm !== undefined, d = this.dash;
    d.gear = known ? s.gear! : Math.min(6, Math.floor(kmh / 38) + 1);
    d.rpm = known ? s.rpm! : 900 + 5200 * Math.min(1, (kmh - (d.gear - 1) * 38) / 38);
    d.speedKmh = kmh;
    d.distanceKm = s.distanceKm;
    d.mph = s.mph ?? false;
    d.hazard = s.hazardLit ?? false;
    d.road = s.road ?? null;
    d.z = s.z ?? 0;
    d.others = s.friends ?? NOBODY;
    d.count = s.others ?? 0;
    this.display.update(s.now, d);
  }

  /** The driver's sleeves in their colour, like the shirts of the people outside. */
  setShirt(color: number): void {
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
    for (const m of this.mirrorSurfaces) {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map = tex;
      mat.needsUpdate = true;
    }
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
    this.stripMat.color.set(STRIP[this.car ?? DEFAULT_CAR]).multiplyScalar(0.35 + 1.5 * lights);
    INSIDE.uGlow.value.set(this.stripMat.color.r, this.stripMat.color.g, this.stripMat.color.b).multiplyScalar(0.05 * lights);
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
  render(renderer: THREE.WebGLRenderer, picture: { worldTexture: THREE.Texture | null; used: THREE.Vector2; rush: THREE.Vector3 } | null): void {
    this.backdrop.visible = picture !== null;
    this.rainGlass.setWorld(picture ? picture.worldTexture : null, picture ? picture.used : NOT_USED);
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

  /** Point an arm (modelled along +Z, hand at z = 1) from the shoulder to a point on the rim, in car space. */
  private placeArm(arm: THREE.Mesh, shoulder: THREE.Vector3, rimAngle: number): void {
    this.tmp.set(Math.cos(rimAngle) * (RIM + 0.02), Math.sin(rimAngle) * (RIM + 0.02), -0.02).applyEuler(this.tiltEuler).add(this.wheelCentre);
    this.tmp2.copy(this.tmp).sub(shoulder);
    const len = this.tmp2.length();
    arm.position.copy(shoulder);
    arm.quaternion.setFromUnitVectors(this.forwardZ, this.tmp2.divideScalar(len));
    arm.scale.set(1, 1, len);
  }
}

/** Driver eye used by the cockpit camera, re-exported for the mirror camera. */
export { DRIVER_EYE };
