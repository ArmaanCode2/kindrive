// What only a police chase puts on and over the road: the strip of spikes, and the helicopter that joins when half of the runners
// are caught. Made in code, no model. A file of its own: it comes with the police cars, when the mode is picked.
import * as THREE from 'three';
import { lies, type Spikes } from '../game/spikes';
import { ROAD, type Road } from '../world/road';
import { coverAt, inTunnel } from '../world/works';
import type { Glows } from './glows';

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [0.72, 0.74, 0.76], BLUE: Rgb = [0.02, 0.07, 0.34], GLASS: Rgb = [0.012, 0.016, 0.022], METAL: Rgb = [0.3, 0.31, 0.33], DARK: Rgb = [0.03, 0.03, 0.033], ORANGE: Rgb = [0.85, 0.2, 0.02];

/** Many shapes in one mesh, each corner with its colour. */
class Parts {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  add(shape: THREE.BufferGeometry, color: Rgb | ((x: number, y: number, z: number) => Rgb), at: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0], size: readonly [number, number, number] = [1, 1, 1]): this {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), c = typeof color === 'function' ? color(x, y, z) : color;
      this.pos.push(x, y, z); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(...c);
    }
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, v] of [['position', this.pos], ['normal', this.nor], ['color', this.col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(v, 3));
    return g;
  }
}

/** The strip across one lane: a dark mat with rows of steel points, and an orange box at each end. */
function stripGeometry(): THREE.BufferGeometry {
  const p = new Parts(), wide = ROAD.laneWidth - 0.35;
  p.add(new THREE.BoxGeometry(wide, 0.03, 0.62), DARK, [0, 0.03, 0]);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 22; i++) p.add(new THREE.ConeGeometry(0.028, 0.11, 4), METAL, [-wide / 2 + ((i + 0.5 + (row % 2) * 0.4) * wide) / 22.6, 0.095, -0.2 + row * 0.2]);
  for (const side of [-1, 1]) p.add(new THREE.BoxGeometry(0.2, 0.16, 0.72), ORANGE, [side * (wide / 2 + 0.06), 0.1, 0]);
  return p.build();
}

/** About ten metres long, its nose toward +z. */
function hullGeometry(): THREE.BufferGeometry {
  const skin = (_x: number, y: number, z: number): Rgb => (z > 0.75 && y > -0.35 ? GLASS : y < -0.3 && y > -0.62 ? BLUE : WHITE), p = new Parts();
  p.add(new THREE.SphereGeometry(1, 18, 12), skin, [0, 0, 0], [0, 0, 0], [1.02, 1.08, 2.45]);
  p.add(new THREE.BoxGeometry(0.95, 0.55, 1.9), WHITE, [0, 1.05, -0.35]);
  p.add(new THREE.CylinderGeometry(0.17, 0.42, 4.6, 10), (_x, _y, z) => (z < -4.9 ? BLUE : WHITE), [0, 0.42, -4.2], [-Math.PI / 2, 0, 0]);
  p.add(new THREE.BoxGeometry(0.1, 1.75, 0.95), BLUE, [0, 0.95, -6.45], [-0.32, 0, 0]);
  p.add(new THREE.TorusGeometry(0.62, 0.1, 6, 18), WHITE, [0, 0.5, -6.2], [0, Math.PI / 2, 0]);
  p.add(new THREE.BoxGeometry(1.9, 0.06, 0.5), WHITE, [0, 0.5, -5.1]);
  p.add(new THREE.CylinderGeometry(0.09, 0.09, 0.75, 8), DARK, [0, 1.62, -0.35]);
  for (const side of [-1, 1]) {
    p.add(new THREE.CylinderGeometry(0.045, 0.045, 3.1, 6), DARK, [side * 1.05, -1.6, 0.1], [Math.PI / 2, 0, 0]);
    for (const z of [-0.75, 0.85]) p.add(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5), DARK, [side * 0.82, -1.24, z], [0, 0, side * 0.55]);
  }
  return p.add(new THREE.SphereGeometry(0.2, 8, 6), DARK, [0, -1.12, 1.15]).build();
}

function bladesGeometry(long: number, wide: number, blades: number): THREE.BufferGeometry {
  const p = new Parts();
  for (let i = 0; i < blades; i++) { const a = (i * 2 * Math.PI) / blades; p.add(new THREE.BoxGeometry(long, 0.035, wide), DARK, [(Math.cos(a) * long) / 2, 0, (-Math.sin(a) * long) / 2], [0, a, 0]); }
  return p.build();
}

/** A round soft dark spot. */
function softSpot(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = 64;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, 'rgb(0 0 0 / 100%)'); r.addColorStop(0.55, 'rgb(0 0 0 / 60%)'); r.addColorStop(1, 'rgb(0 0 0 / 0%)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** The helicopter flies so high over the road, so far ahead of the runner in front and so far to the left of the middle (over the other side) that whoever drives behind sees it beside the signs of the picture, m; and higher over a tunnel. */
const HIGH = 19, AHEAD = 48, LEFT = 14, OVER_A_HILL = 80;
/** As long as a real one of the police, 13 m. */
const SIZE = 1.4;

export class ChaseScene {
  private readonly strip: THREE.Mesh;
  private readonly heli = new THREE.Group();
  private readonly rotor: THREE.Mesh;
  private readonly tail: THREE.Mesh;
  private readonly beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly spot: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Everything there is to be made ready before it is first seen. */
  readonly meshes: readonly THREE.Object3D[];
  /** Where it flies: along the road, m; and in the picture. NaN: nowhere. */
  private z = Number.NaN;
  readonly at = new THREE.Vector3();
  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly to = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly down = new THREE.Vector3(0, -1, 0);
  private side = 0;
  private high = 0;

  constructor(scene: THREE.Scene, private readonly road: Road, prop: THREE.Material, layer: number) {
    this.strip = new THREE.Mesh(stripGeometry(), prop);
    this.strip.receiveShadow = true;
    this.strip.rotation.order = 'YXZ';
    const hull = new THREE.Mesh(hullGeometry(), prop);
    this.rotor = new THREE.Mesh(bladesGeometry(5.1, 0.3, 4), prop);
    this.rotor.position.set(0, 2, -0.35);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(5.1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x050506, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    disc.position.copy(this.rotor.position);
    this.tail = new THREE.Mesh(bladesGeometry(0.55, 0.12, 6).rotateZ(Math.PI / 2), prop);
    this.tail.position.set(0, 0.5, -6.2);
    this.heli.add(hull, this.rotor, disc, this.tail);
    this.heli.rotation.order = 'YXZ';
    this.heli.scale.setScalar(SIZE);
    // From its belly down, one metre long and half a metre wide at the end: stretched to the runner every frame.
    const cone = new THREE.ConeGeometry(0.5, 1, 20, 1, true).translate(0, -0.5, 0).toNonIndexed(), y = cone.getAttribute('position'), c = new Float32Array(y.count * 3);
    for (let i = 0; i < y.count; i++) c.fill(1 + 0.82 * y.getY(i), i * 3, i * 3 + 3);
    cone.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xbfd2ff, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.beam.frustumCulled = false;
    this.spot = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softSpot(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.meshes = [this.strip, this.heli, this.beam, this.spot];
    for (const m of this.meshes) {
      m.visible = false;
      m.traverse((o) => { o.layers.set(layer); o.userData.warm = true; });
      scene.add(m);
    }
  }

  /** Out of the picture: another run, or none. */
  clear(): void {
    for (const m of this.meshes) if (m.visible) m.visible = false;
    this.z = Number.NaN;
  }

  /** The strip of the chase at run time `t`, with a red light at each end that blinks. `origin`: the world z of the picture's zero. `calm`: no blinking. */
  spikes(s: Readonly<Spikes> | undefined, t: number, origin: number, from: number, to: number, glows: Glows, calm: boolean): void {
    const m = this.strip, on = s !== undefined && lies(s, t) && s.z > from && s.z < to;
    if (m.visible !== on) m.visible = on;
    if (!on) return;
    const { road, pt } = this, off = ROAD.laneOffset(s.lane, -1);
    road.pointAt(s.z, off, pt);
    m.position.set(pt.x, pt.y, pt.z - origin);
    m.rotation.set(-Math.atan(road.elevation(s.z + 0.5) - road.elevation(s.z - 0.5)), Math.atan(road.lateralSlope(s.z)), 0);
    const lit = calm || Math.floor(t / 260) % 2 === 0 ? 1 : 0.12;
    for (let end = -1; end <= 1; end += 2) {
      road.pointAt(s.z - 0.3, off + end * (ROAD.laneWidth / 2 - 0.12), pt);
      glows.add(pt.x, pt.y + 0.3, pt.z - origin, 0.85, 2.6 * lit, 0.2 * lit, 0.05 * lit, 0, -1, 1);
    }
  }

  /**
   * The helicopter, over the runner in front (`runner`: their car in the picture, `z` along the road, `speed` m/s); null: it does not fly.
   * `lamps`: how dark it is, 0..1. True while it is there: `at` says where, for its sound.
   */
  fly(runner: Readonly<THREE.Vector3> | null, z: number, speed: number, t: number, origin: number, lamps: number, calm: boolean, glows: Glows, eye: Readonly<THREE.Vector3>, dt: number): boolean {
    const on = runner !== null && Number.isFinite(z);
    if (this.heli.visible !== on) this.heli.visible = on;
    if (!on) { this.beam.visible = this.spot.visible = false; this.z = Number.NaN; return false; }
    const { road, pt, heli, at } = this, s = t / 1000, k = 1 - Math.exp(-1.3 * dt);
    if (!Number.isFinite(this.z) || Math.abs(this.z - z) > 2500) { this.z = z + 420; this.side = 70; this.high = 90; } // (it comes in from ahead, high up)
    const before = this.z;
    this.z += speed * dt + (z + AHEAD + 9 * Math.sin(s * 0.21) - this.z) * k;
    this.side += (LEFT + 5 * Math.sin(s * 0.33) - this.side) * k;
    this.high += (HIGH + 2 * Math.sin(s * 0.47) + (inTunnel(road.seed, this.z, 170) ? OVER_A_HILL : 0) - this.high) * k;
    road.pointAt(this.z, this.side, pt);
    at.set(pt.x, pt.y + this.high, pt.z - origin);
    heli.position.copy(at);
    // Its nose is lower the faster it goes, and it leans into its swaying.
    const v = dt > 0 ? (this.z - before) / dt : speed;
    heli.rotation.set(Math.min(0.3, Math.max(-0.2, 0.0042 * v)), Math.atan(road.lateralSlope(this.z)), -0.1 * Math.cos(s * 0.33));
    this.rotor.rotation.y = (s * 23) % (2 * Math.PI);
    this.tail.rotation.x = (s * 31) % (2 * Math.PI);
    glows.add(at.x + 1.6, at.y, at.z, 0.9, 1.9, 0.07, 0.04, 0, -1, 1);
    glows.add(at.x - 1.6, at.y, at.z, 0.9, 0.07, 1.6, 0.27, 0, -1, 1);
    if (!calm && s % 1.1 < 0.07) glows.add(at.x, at.y - 1.7, at.z - 1.4, 2.2, 3, 3, 3.2, 0, -1, 1);
    // By night its light follows the runner, not into a tunnel; by day its shadow runs along the road.
    const open = 1 - coverAt(road.seed, z), beam = this.beam, light = lamps * open;
    beam.visible = light > 0.05;
    if (beam.visible) {
      const to = this.to.copy(runner).sub(at), far = to.length();
      to.y += 1.2;
      beam.position.set(at.x, at.y - 1.7, at.z);
      beam.quaternion.copy(this.turn.setFromUnitVectors(this.down, to.normalize()));
      beam.scale.set(8, far, 8);
      // (Whoever sits in it sees no cone, only the light around them.)
      beam.material.opacity = 0.11 * light * Math.min(1, Math.max(0, (eye.distanceTo(runner) - 10) / 30));
      road.pointAt(z - 4, road.offsetAt(runner.x, z), pt);
      this.to.set(pt.x, pt.y, pt.z - origin);
      glows.addPool(this.to, this.turn.setFromAxisAngle(this.up, Math.atan(road.lateralSlope(z))), 7.5, 8.5, 0.85 * light, 0.92 * light, 1.1 * light);
    }
    const shade = (1 - lamps) * (1 - coverAt(road.seed, this.z)) * (inTunnel(road.seed, this.z, 60) ? 0 : 1);
    this.spot.visible = shade > 0.1;
    if (this.spot.visible) {
      road.pointAt(this.z, this.side, pt);
      this.spot.position.set(pt.x, pt.y + 0.05, pt.z - origin);
      this.spot.rotation.x = -Math.atan(road.elevation(this.z + 0.5) - road.elevation(this.z - 0.5));
      this.spot.material.opacity = 0.42 * shade;
    }
    return true;
  }
  private readonly up = new THREE.Vector3(0, 1, 0);
}
