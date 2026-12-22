// The car interior seen from the driver's seat, drawn in its own pass (near 0.03 m, far 5 m)
// after the world, so nearby detail never forces a tiny near plane on the whole scene.
// Coordinates are car-local relative to the physics body origin: +Z forward, +X left, +Y up.
// The body origin sits 0.57 m above the road; the roof is at about +0.85.
import * as THREE from 'three';
import { PASSENGER_SEATS } from '../net/protocol';
import { AvatarInstances } from './avatar';
import { DRIVER_EYE } from './cameras';
import { ATLAS, createCockpitAtlas, createGaugeTexture, DashDisplay } from './cockpitTextures';
import { merge } from './carModel';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';
import { CRACKED, glassTextures, INTACT, SHATTERED, type WindshieldState } from './glass';
import { Windshield } from './windshield';

type Region = readonly [number, number, number, number];

const LIGHT_DIR = new THREE.Vector3(0.2, 0.9, 0.35).normalize();

/** Give a part atlas UVs and baked shading: base colour x fake directional light x height-based occlusion. */
function bake(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, region: Region): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const base = new THREE.Color(color);
  const cols = new Float32Array(pos.count * 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const light = 0.55 + 0.45 * Math.max(0, n.dot(LIGHT_DIR));
    const y = pos.getY(i);
    const occlusion = THREE.MathUtils.clamp(0.55 + (y + 0.3) * 0.5, 0.45, 1); // darker low in the footwell
    const k = light * occlusion;
    cols[i * 3] = base.r * k;
    cols[i * 3 + 1] = base.g * k;
    cols[i * 3 + 2] = base.b * k;
    if (uv) uv.setXY(i, region[0] + uv.getX(i) * (region[2] - region[0]), region[1] + uv.getY(i) * (region[3] - region[1]));
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function mergeUV(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = merge(parts);
  const total = parts.reduce((s, p) => s + p.getAttribute('uv').array.length, 0);
  const arr = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    arr.set(p.getAttribute('uv').array as Float32Array, off);
    off += p.getAttribute('uv').array.length;
  }
  out.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  return out;
}

const box = (w: number, h: number, d: number, seg = 1) => new THREE.BoxGeometry(w, h, d, seg, seg, seg);

/** A quad spanning four points (p0 bottom-left, p1 bottom-right, p2 top-right, p3 top-left). */
function quad(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...p0.toArray(), ...p1.toArray(), ...p2.toArray(), ...p0.toArray(), ...p2.toArray(), ...p3.toArray()], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}

/** A beam (rectangular strut) between two points. */
function beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = box(w, h, len, 2);
  const m = new THREE.Matrix4().lookAt(b, a, THREE.Object3D.DEFAULT_UP);
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  return g.applyMatrix4(m);
}

const DASH_GREY = 0x464b53;
const TRIM_GREY = 0x585e67;
const SEAT = 0x5d626b;
const HEADLINER = 0x9c9a94;
const LEATHER = 0x24262a;
const BODY_RED = 0xc8302c;

export interface CockpitState {
  steer: number; speedKmh: number; distanceKm: number; now: number;
  /** Gear (-1 reverse) and revs of the car; 0 or left out: a friend's car, made up from its speed. */
  gear?: number; rpm?: number;
  /** Dash display in miles (settings). */
  mph?: boolean;
  /** Hazard tell-tale lit this frame. */
  hazardLit?: boolean;
}

const NOT_USED = new THREE.Vector2(1, 1);

export class Cockpit {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly root = new THREE.Group();
  readonly mirrorSurfaces: THREE.Mesh[] = [];
  /** The other people in the car the camera is in, car-local (fill per frame: begin, add, end). */
  readonly occupants: AvatarInstances;
  private readonly hazardLight: THREE.Mesh;
  private readonly wheel = new THREE.Group();
  private readonly speedNeedle: THREE.Mesh;
  private readonly revNeedle: THREE.Mesh;
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly display = new DashDisplay();
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly gaugeMat: THREE.MeshBasicMaterial;
  private readonly screenMat: THREE.MeshBasicMaterial;
  private readonly needleMat: THREE.MeshBasicMaterial;
  private readonly glassMat: THREE.MeshBasicMaterial;
  private readonly mirrorMat: THREE.MeshBasicMaterial;
  private mirrorLive = false;
  /** Crack overlay on the windshield (P4): hidden while intact. */
  private readonly crack: THREE.Mesh;
  private readonly crackMat: THREE.MeshBasicMaterial;
  private windshieldState: WindshieldState = INTACT;
  /** Drops and wipers (P7). */
  readonly rainGlass: Windshield;
  /** The finished world behind the interior, when the interior has a target of its own (picture.ts). */
  private readonly backdrop: THREE.Mesh;
  private readonly backdropMat = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX, depthTest: false, depthWrite: false, toneMapped: false,
    fragmentShader: 'uniform sampler2D tWorld; uniform vec2 uUsed; varying vec2 vUv; void main() { gl_FragColor = vec4( texture2D( tWorld, vUv * uUsed ).rgb, 1.0 ); }',
    uniforms: { tWorld: { value: null }, uUsed: { value: new THREE.Vector2(1, 1) } },
  });
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly shoulderL = new THREE.Vector3(0.57, 0.42, -0.22);
  private readonly shoulderR = new THREE.Vector3(0.17, 0.42, -0.22);
  private readonly wheelCentre = new THREE.Vector3(0.37, 0.33, 0.36);
  private readonly wheelTilt = -0.42;
  private readonly tiltEuler = new THREE.Euler(-0.42, 0, 0);
  private readonly forwardZ = new THREE.Vector3(0, 0, 1);
  /** Triangles in the cockpit (for the performance overlay). */
  readonly triangles: number;

  constructor(anisotropy: number, mirrorTexture: THREE.Texture) {
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.03, 5);
    this.scene.add(this.root);
    this.backdrop = new THREE.Mesh(fullscreenTriangle(), this.backdropMat);
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -10;
    this.backdrop.visible = false;
    this.scene.add(this.backdrop);
    const atlas = createCockpitAtlas(anisotropy);
    const mat = (opts: THREE.MeshBasicMaterialParameters) => {
      const m = new THREE.MeshBasicMaterial({ fog: false, ...opts });
      this.materials.push(m);
      return m;
    };
    const interiorMat = mat({ map: atlas, vertexColors: true });

    // ---- static interior (one draw call)
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, region: Region) => parts.push(bake(g, color, region));

    // Dashboard: a stepped slab across the car with a rounded top edge.
    add(box(1.62, 0.2, 0.42, 6).translate(0, 0.27, 0.72), DASH_GREY, ATLAS.plastic);
    add(new THREE.CylinderGeometry(0.1, 0.1, 1.62, 24, 1).rotateZ(Math.PI / 2).translate(0, 0.37, 0.6), DASH_GREY, ATLAS.plastic);
    add(box(1.62, 0.04, 0.32, 8).translate(0, 0.39, 0.82), DASH_GREY, ATLAS.plastic);
    add(box(1.5, 0.22, 0.12, 6).translate(0, 0.07, 0.6), TRIM_GREY, ATLAS.plastic); // lower dash
    // Instrument binnacle: a low hood over the gauges, its top well below eye height (eye at +0.62).
    // It sits in front of the dash's rounded leading edge (which spans z 0.50-0.70) so the gauges show.
    add(new THREE.CylinderGeometry(0.115, 0.115, 0.12, 28, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).scale(1.5, 1, 1).translate(0.37, 0.41, 0.46), DASH_GREY, ATLAS.plastic);
    add(new THREE.CircleGeometry(0.15, 32).scale(1.45, 0.72, 1).rotateY(Math.PI).translate(0.37, 0.41, 0.5), 0x111316, ATLAS.plastic);
    // Air vents: rows of slats.
    for (const vx of [-0.62, -0.12, 0.12, 0.62]) {
      for (let s = 0; s < 6; s++) add(box(0.14, 0.008, 0.03).translate(vx, 0.26 + s * 0.014, 0.505), 0x15171a, ATLAS.plastic);
      add(box(0.16, 0.1, 0.01).translate(vx, 0.3, 0.515), 0x0d0f11, ATLAS.plastic);
    }
    // Centre console with buttons and gear lever.
    add(box(0.3, 0.44, 0.9, 4).translate(0, -0.12, 0.12), TRIM_GREY, ATLAS.plastic);
    add(box(0.26, 0.1, 0.3, 3).translate(0, 0.12, 0.45), TRIM_GREY, ATLAS.plastic);
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 6; k++) add(box(0.03, 0.012, 0.02).translate(-0.09 + k * 0.036, 0.17 + r * 0.03, 0.5), 0x50555d, ATLAS.plastic);
    }
    add(new THREE.CylinderGeometry(0.012, 0.016, 0.16, 12).translate(0, 0.18, 0.05), 0x15171a, ATLAS.plastic);
    add(new THREE.SphereGeometry(0.035, 18, 12).translate(0, 0.27, 0.05), LEATHER, ATLAS.leather);
    // Steering column.
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.34, 16).rotateX(Math.PI / 2 - 0.42).translate(0.37, 0.27, 0.52), 0x1a1c20, ATLAS.plastic);
    // Floor and footwell.
    add(box(1.7, 0.04, 2.2, 6).translate(0, -0.3, -0.1), 0x1c1d20, ATLAS.fabric);
    add(quad(P(0.85, -0.28, 0.95), P(-0.85, -0.28, 0.95), P(-0.85, 0.18, 0.66), P(0.85, 0.18, 0.66)), 0x18191c, ATLAS.plastic);
    // Doors: inner panels, armrests, handles and window sills on both sides.
    for (const side of [1, -1]) {
      const x = side * 0.86;
      add(box(0.06, 0.58, 1.95, 6).translate(x, 0.01, -0.12), TRIM_GREY, ATLAS.plastic);
      add(box(0.08, 0.2, 0.9, 4).translate(x - side * 0.02, 0.05, -0.05), SEAT, ATLAS.leather);
      add(box(0.1, 0.05, 0.3, 3).translate(x - side * 0.06, 0.16, -0.05), TRIM_GREY, ATLAS.plastic);
      add(box(0.03, 0.03, 0.12, 2).translate(x - side * 0.05, 0.24, 0.25), 0x8a8f96, ATLAS.plastic);
      add(box(0.1, 0.04, 1.95, 6).translate(x - side * 0.02, 0.32, -0.12), DASH_GREY, ATLAS.plastic);
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 16).rotateZ(Math.PI / 2).translate(x - side * 0.03, -0.05, 0.3), 0x0e0f11, ATLAS.plastic); // speaker
    }
    // A-pillars, roof frame and B-pillars.
    for (const side of [1, -1]) {
      add(beam(P(side * 0.8, 0.38, 0.86), P(side * 0.72, 0.85, 0.27), 0.08, 0.08), DASH_GREY, ATLAS.plastic);
      add(beam(P(side * 0.8, 0.3, -0.55), P(side * 0.76, 0.86, -0.55), 0.1, 0.12), HEADLINER, ATLAS.headliner);
      add(beam(P(side * 0.72, 0.86, 0.27), P(side * 0.74, 0.86, -1.3), 0.08, 0.06), HEADLINER, ATLAS.headliner);
    }
    add(box(1.5, 0.03, 1.6, 8).translate(0, 0.88, -0.5), HEADLINER, ATLAS.headliner); // roof liner
    add(box(1.46, 0.06, 0.08, 4).translate(0, 0.86, 0.28), HEADLINER, ATLAS.headliner); // windshield header
    for (const side of [1, -1]) add(box(0.18, 0.02, 0.1).translate(side * 0.35, 0.84, 0.18), 0x7a776f, ATLAS.headliner); // sun visors
    // Seats: driver (mostly behind the camera) and passenger, with rounded cushions.
    for (const sx of [0.37, -0.37]) {
      const cushion = new THREE.SphereGeometry(0.28, 24, 12).scale(1, 0.25, 1).translate(sx, -0.08, -0.15);
      add(cushion, SEAT, ATLAS.fabric);
      const back = new THREE.SphereGeometry(0.28, 24, 16).scale(0.95, 1.15, 0.3).rotateX(-0.25).translate(sx, 0.28, -0.48);
      add(back, SEAT, ATLAS.fabric);
      add(new THREE.SphereGeometry(0.11, 16, 10).scale(1.2, 0.9, 0.6).translate(sx, 0.72, -0.58), SEAT, ATLAS.fabric);
      for (const bx of [-0.25, 0.25]) add(box(0.06, 0.3, 0.45, 3).translate(sx + bx, 0.0, -0.2), SEAT, ATLAS.fabric); // bolsters
    }
    // Bonnet seen through the windshield (the exterior body is hidden in cockpit view).
    add(quad(P(0.86, 0.25, 0.9), P(-0.86, 0.25, 0.9), P(-0.82, 0.19, 2.2), P(0.82, 0.19, 2.2)).rotateY(0), BODY_RED, ATLAS.plastic);
    add(box(0.03, 0.02, 1.2).translate(0.3, 0.255, 1.5), 0x9b2420, ATLAS.plastic);
    add(box(0.03, 0.02, 1.2).translate(-0.3, 0.255, 1.5), 0x9b2420, ATLAS.plastic);
    // Rear-view mirror housing and side mirror housings.
    add(box(0.26, 0.08, 0.04, 3).translate(0, 0.76, 0.33), 0x15171a, ATLAS.plastic);
    add(box(0.02, 0.06, 0.02).translate(0, 0.82, 0.33), 0x15171a, ATLAS.plastic);
    for (const side of [1, -1]) add(box(0.04, 0.12, 0.18, 2).translate(side * 0.98, 0.42, 0.82), BODY_RED, ATLAS.plastic);
    // Rear bench (passengers in seats 2 and 3, P3): cushion, backrest, headrests and the parcel shelf.
    add(box(1.36, 0.14, 0.52, 4).translate(0, -0.06, -0.98), SEAT, ATLAS.fabric);
    add(box(1.36, 0.56, 0.14, 4).rotateX(-0.18).translate(0, 0.24, -1.24), SEAT, ATLAS.fabric);
    for (const sx of [0.37, -0.37]) add(new THREE.SphereGeometry(0.1, 14, 8).scale(1.2, 0.85, 0.6).translate(sx, 0.62, -1.32), SEAT, ATLAS.fabric);
    add(box(1.4, 0.03, 0.3, 4).translate(0, 0.5, -1.45), TRIM_GREY, ATLAS.plastic);
    // Backs of the front seats as seen from behind.
    for (const sx of [0.37, -0.37]) add(box(0.46, 0.62, 0.05, 3).rotateX(-0.25).translate(sx, 0.3, -0.58), SEAT, ATLAS.fabric);

    const staticGeo = mergeUV(parts);
    this.root.add(new THREE.Mesh(staticGeo, interiorMat));

    // ---- people in the other seats (P3): drawn in this pass so the interior and they share one depth range
    this.occupants = new AvatarInstances(this.root, mat({ vertexColors: true }), PASSENGER_SEATS + 1, true);

    // ---- hazard-light tell-tale on the dash (blinks with the outside lights)
    this.hazardLight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.04), mat({ color: 0xff9a1a }));
    this.hazardLight.position.set(0, 0.418, 0.7);
    this.hazardLight.visible = false;
    this.root.add(this.hazardLight);

    // ---- gauges, needles, dash screen
    const gaugeTex = createGaugeTexture();
    const gaugeMat = (this.gaugeMat = mat({ map: gaugeTex }));
    for (const [gx, u0] of [[0.45, 0], [0.29, 0.5]] as const) {
      const face = new THREE.CircleGeometry(0.068, 40);
      const uv = face.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, uv.getY(i));
      const m = new THREE.Mesh(face.rotateY(Math.PI).rotateX(-0.2), gaugeMat);
      m.position.set(gx, 0.41, 0.49);
      this.root.add(m);
    }
    const needleGeo = new THREE.BoxGeometry(0.004, 0.064, 0.002).translate(0, 0.028, 0);
    const needleMat = (this.needleMat = mat({ color: 0xff5a3c }));
    this.speedNeedle = new THREE.Mesh(needleGeo, needleMat);
    this.revNeedle = new THREE.Mesh(needleGeo, needleMat);
    for (const [n, gx] of [[this.speedNeedle, 0.45], [this.revNeedle, 0.29]] as const) {
      n.position.set(gx, 0.41, 0.486);
      n.rotation.set(-0.2, Math.PI, 0);
      this.root.add(n);
    }
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11).rotateY(Math.PI).rotateX(-0.25), (this.screenMat = mat({ map: this.display.texture })));
    screen.position.set(0, 0.3, 0.495); // just in front of the dash face (z 0.51)
    this.root.add(screen);

    // ---- steering wheel (rotates with input)
    const leatherMat = mat({ map: atlas, vertexColors: true });
    const rim = bake(new THREE.TorusGeometry(0.19, 0.019, 14, 64), LEATHER, ATLAS.leather);
    const hub = bake(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 24).rotateX(Math.PI / 2), 0x1a1c20, ATLAS.plastic);
    const spokes = [0, Math.PI / 2 + Math.PI, Math.PI].map((a) =>
      bake(box(0.16, 0.025, 0.018).translate(0.09, 0, 0).rotateZ(a), 0x1f2125, ATLAS.plastic));
    this.wheel.add(new THREE.Mesh(mergeUV([rim, hub, ...spokes]), leatherMat));
    this.wheel.position.copy(this.wheelCentre);
    this.root.add(this.wheel);

    // ---- arms (follow the hands on the rim)
    const armGeo = bake(new THREE.CylinderGeometry(0.042, 0.05, 1, 12, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5), 0x2e4a6b, ATLAS.fabric);
    const handGeo = bake(new THREE.SphereGeometry(0.04, 12, 8).scale(1, 0.8, 1.3).translate(0, 0, 1), 0xc99a7c, ATLAS.leather);
    const armMesh = () => new THREE.Mesh(mergeUV([armGeo, handGeo]), leatherMat);
    this.armL = armMesh();
    this.armR = armMesh();
    this.root.add(this.armL, this.armR);

    // ---- windshield glass and mirror surfaces
    const glass = new THREE.Mesh(
      quad(P(-0.8, 0.38, 0.86), P(0.8, 0.38, 0.86), P(0.72, 0.85, 0.27), P(-0.72, 0.85, 0.27)),
      (this.glassMat = mat({ color: 0x9fc2d8, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide })),
    );
    glass.renderOrder = 2;
    this.root.add(glass);
    // Cracked or shattered glass (P4): the shared crack textures on the same quad, drawn over the glass.
    // Its u runs toward +X (the driver's side), like the exterior overlay's.
    this.crackMat = new THREE.MeshBasicMaterial({
      map: glassTextures().cracked, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.crack = new THREE.Mesh(glass.geometry, this.crackMat);
    this.crack.renderOrder = 3;
    this.crack.visible = false;
    this.root.add(this.crack);
    this.rainGlass = new Windshield(this.root);
    const mirrorMat = (this.mirrorMat = mat({ map: mirrorTexture }));
    // Flip u so the picture is mirrored left-to-right, as a real mirror shows it.
    const mirrorGeo = new THREE.PlaneGeometry(0.24, 0.065).rotateY(Math.PI).rotateX(-0.05);
    const muv = mirrorGeo.getAttribute('uv');
    for (let i = 0; i < muv.count; i++) muv.setX(i, 1 - muv.getX(i));
    const rearMirror = new THREE.Mesh(mirrorGeo, mirrorMat);
    rearMirror.position.set(0, 0.76, 0.309);
    this.mirrorSurfaces.push(rearMirror);
    this.root.add(rearMirror);

    this.triangles = this.countTriangles();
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
    this.wheel.rotation.set(this.wheelTilt, 0, 0);
    this.wheel.rotateZ(wheelAngle);
    this.wheel.updateMatrix();

    // Hands at 10 and 2 o'clock on the rim, rotating with it. Wheel-space +X is the car's left (+X),
    // so the left hand sits at 30 degrees and the right hand at 150 degrees.
    this.placeArm(this.armL, this.shoulderL, (30 * Math.PI) / 180 + wheelAngle);
    this.placeArm(this.armR, this.shoulderR, (150 * Math.PI) / 180 + wheelAngle);

    const kmh = Math.abs(s.speedKmh);
    this.speedNeedle.rotation.z = -((-135 + Math.min(240, kmh) / 240 * 270) * Math.PI) / 180;
    const known = !!s.gear && s.rpm !== undefined;
    const gear = known ? s.gear! : Math.min(6, Math.floor(kmh / 38) + 1);
    const rpm = known ? s.rpm! / 1000 : 0.9 + 5.2 * Math.min(1, (kmh - (gear - 1) * 38) / 38);
    this.revNeedle.rotation.z = -((-135 + (rpm / 8) * 270) * Math.PI) / 180;
    this.display.update(s.now, kmh, gear, s.distanceKm, s.mph ?? false);
    this.hazardLight.visible = s.hazardLit ?? false;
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
   * instruments are lit by themselves (dimmer than daylight, as they would dazzle); a painted mirror picture gets dark
   * with the world.
   */
  setAmbient(color: THREE.Color, lights: number): void {
    for (const m of this.materials) if (m.vertexColors) m.color.copy(color);
    this.crackMat.color.copy(color);
    this.glassMat.color.copy(color).multiplyScalar(0.7);
    this.gaugeMat.color.setScalar(Math.max(0.9 * color.g, 0.34 * lights));
    this.screenMat.color.setScalar(Math.max(0.9 * color.g, 0.42 * lights));
    this.needleMat.color.set(0xff5a3c).multiplyScalar(Math.max(color.g, 0.6 * lights));
    this.mirrorMat.color.setScalar(this.mirrorLive ? 1 : Math.min(1, color.g * 1.1));
  }

  /**
   * The windshield of the car the camera sits in: INTACT, CRACKED (after a hard hit) or SHATTERED (crash).
   * Swaps a texture; nothing is built. One more draw call while damaged.
   */
  setWindshield(state: WindshieldState): void {
    if (state === this.windshieldState) return;
    this.windshieldState = state;
    const t = glassTextures();
    this.crack.visible = state === CRACKED || state === SHATTERED;
    this.crackMat.map = state === SHATTERED ? t.shattered : t.cracked;
  }

  get windshield(): WindshieldState {
    return this.windshieldState;
  }

  /** Draw the interior over the world: onto the same canvas, or into its own target with the world as background. */
  render(renderer: THREE.WebGLRenderer, picture: { worldTexture: THREE.Texture | null; used: THREE.Vector2 } | null): void {
    this.backdrop.visible = picture !== null;
    this.rainGlass.setWorld(picture ? picture.worldTexture : null, picture ? picture.used : NOT_USED);
    if (picture) {
      this.backdropMat.uniforms.tWorld.value = picture.worldTexture;
      this.backdropMat.uniforms.uUsed.value.copy(picture.used);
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
    this.tmp.set(Math.cos(rimAngle) * 0.19, Math.sin(rimAngle) * 0.19, 0).applyEuler(this.tiltEuler).add(this.wheelCentre);
    this.tmp2.copy(this.tmp).sub(shoulder);
    const len = this.tmp2.length();
    arm.position.copy(shoulder);
    arm.quaternion.setFromUnitVectors(this.forwardZ, this.tmp2.divideScalar(len));
    arm.scale.set(1, 1, len);
  }

  private countTriangles(): number {
    let n = 0;
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    return n;
  }
}

/** Driver eye used by the cockpit camera, re-exported for the mirror camera. */
export { DRIVER_EYE };
