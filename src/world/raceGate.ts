// The end of a race (race.ts): a gate over our side of the road with a chequered banner and a chequered line under it, and
// two signs before it that say how far it still is. Three gantries, moved to where this run's race ends; none in a cruise.
import * as THREE from 'three';
import { gateZ } from '../game/race';
import type { PhysicsWorld } from '../physics/physics';
import { gantryGeometry, LETTERS } from './landmarks';
import { ROAD, type Road } from './road';

/** Where the signs stand before the gate, m. */
const AHEAD = [0, 500, 1000] as const;
const WIDE = ROAD.outerEdge - ROAD.medianHalfWidth;
const MIDDLE = -(ROAD.medianHalfWidth + ROAD.outerEdge) / 2;
/** Squares of the line on the road: across, and along (m each about 0.6). */
const LINE_ALONG = 4;

/** Three pictures one over the other: the banner of the gate, and the two signs. */
function picture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 1024, H = 160;
  c.width = W; c.height = H * 3;
  const g = c.getContext('2d')!;
  const paint = () => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // The gate: chequers at both ends, the word between them.
    g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#15171a'; g.fillRect(260, 0, W - 520, H);
    for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) if ((i + k) % 2 === 0) { g.fillRect(i * 40, k * 40, 40, 40); g.fillRect(W - 40 - i * 40, k * 40, 40, 40); }
    g.fillStyle = '#ffffff'; g.font = `700 118px ${LETTERS}`; g.fillText('FINISH', W / 2, H / 2 + 6, W - 560);
    for (const [row, text] of [[1, 'Finish in 500 m'], [2, 'Finish in 1 km']] as const) {
      g.fillStyle = '#f0b429'; g.fillRect(0, row * H, W, H);
      g.strokeStyle = '#1b1508'; g.lineWidth = 7; g.strokeRect(12, row * H + 12, W - 24, H - 24);
      g.fillStyle = '#1b1508'; g.font = `700 92px ${LETTERS}`; g.fillText(text, W / 2, row * H + H / 2 + 5, W - 90);
    }
  };
  paint();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  void document.fonts?.load(`700 118px ${LETTERS}`).then(() => { paint(); t.needsUpdate = true; }, () => { /* the system's letters do */ });
  return t;
}

/** The chequered line across our lanes, lying on the road: one colour for each square, no picture. */
function line(): THREE.BufferGeometry {
  const across = Math.round(WIDE / 0.62), w = WIDE / across, pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (let i = 0; i < across; i++) for (let k = 0; k < LINE_ALONG; k++) {
    const x0 = -ROAD.medianHalfWidth - i * w, x1 = x0 - w, z0 = (k - LINE_ALONG / 2) * w, z1 = z0 + w, c = (i + k) % 2 ? 0.82 : 0.018;
    for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) { pos.push(x, 0.03, z); nor.push(0, 1, 0); col.push(c, c, c); }
  }
  // Seen from above: the corners run the other way round where x falls.
  for (let i = 0; i < pos.length; i += 9) for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
  const g = new THREE.BufferGeometry();
  for (const [name, v] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(v, 3));
  return g;
}

export class RaceGate {
  readonly meshes: readonly THREE.Mesh[];
  private readonly posts: THREE.Mesh[] = [];
  private readonly boards: THREE.Mesh[] = [];
  private readonly line: THREE.Mesh;
  private readonly board: THREE.MeshLambertMaterial;
  private readonly pt = { x: 0, y: 0, z: 0 };
  private km = 0;
  /** The origin each of the three was placed for (NaN: not yet). */
  private readonly at = [Number.NaN, Number.NaN, Number.NaN];

  /** As for Landmarks: `prop` is the material of things beside the road, `sign` makes the one for signs from their picture. */
  constructor(private readonly road: Road, private readonly physics: PhysicsWorld, scene: THREE.Scene, prop: THREE.Material, sign: (map: THREE.Texture) => THREE.MeshLambertMaterial, layer: number) {
    const gantry = gantryGeometry(), board = (this.board = sign(picture()));
    board.emissiveMap = board.map;
    board.emissive.setScalar(1);
    board.emissiveIntensity = 0;
    const add = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.visible = false;
      mesh.userData.warm = true;
      mesh.layers.set(layer);
      scene.add(mesh);
      return mesh;
    };
    for (let i = 0; i < AHEAD.length; i++) {
      const wide = i === 0 ? WIDE - 0.6 : 7.4, high = i === 0 ? 1.95 : 1.16, plane = new THREE.PlaneGeometry(wide, high).rotateY(Math.PI).translate(MIDDLE, i === 0 ? 7.35 : 7.5, -0.52), uv = plane.getAttribute('uv');
      for (let k = 0; k < 4; k++) uv.setY(k, (2 - i + (k < 2 ? 1 : 0)) / 3);
      this.posts.push(add(gantry, prop));
      this.posts[i].castShadow = true;
      this.boards.push(add(plane, board));
    }
    this.line = add(line(), prop);
    this.line.receiveShadow = true;
    this.meshes = [...this.posts, ...this.boards, this.line];
  }

  /** The race of this run (0 km: a cruise, no gate). Also on another road. */
  setRace(km: number): void {
    this.km = km;
    this.at.fill(Number.NaN);
  }

  /** Lit when the street lamps are, 0..1. */
  setLamps(on: number): void {
    this.board.emissiveIntensity = 0.08 + 0.55 * on;
  }

  /** Show what lies between two distances along the road. */
  update(from: number, to: number): void {
    const origin = this.physics.localZ(0);
    for (let i = 0; i < AHEAD.length; i++) {
      const z = gateZ(this.km) - AHEAD[i], post = this.posts[i], board = this.boards[i], seen = this.km > 0 && z > from && z < to;
      if (post.visible !== seen) post.visible = board.visible = seen;
      if (i === 0 && this.line.visible !== seen) this.line.visible = seen;
      if (!seen || this.at[i] === origin) continue;
      this.at[i] = origin; // (placed once, and again when the world's origin moves)
      this.place(post, z); this.place(board, z);
      if (i === 0) { this.place(this.line, z); this.line.rotation.x = -Math.atan(this.road.elevation(z + 0.5) - this.road.elevation(z - 0.5)); }
    }
  }

  private place(mesh: THREE.Mesh, z: number): void {
    this.road.pointAt(z, 0, this.pt);
    mesh.position.set(this.pt.x, this.pt.y, this.physics.localZ(this.pt.z));
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.atan(this.road.lateralSlope(z));
  }
}
