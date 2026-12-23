// Bridges over the motorway and sign gantries (P7): something to drive towards. Where they stand is a pure function of
// the road's seed, so everyone passes the same ones. A handful of meshes is moved along with the camera.
import * as THREE from 'three';
import { hashInts, unit } from '../core/prng';
import type { PhysicsWorld } from '../physics/physics';
import { CANYON, COAST, FOREST, kindOf, MEADOW, MOUNTAIN, newPlace, placeAt, regionAt, TOWN } from './regions';
import { ROAD, type Road } from './road';
import { workNear } from './works';

/** One place for a landmark in every stretch of this length, metres; the first stretch stays free. */
export const STRETCH = 700;
export type LandmarkKind = 'bridge' | 'signs';
export interface Landmark { kind: LandmarkKind; z: number; variety: number }

/** The landmark of stretch `n` (n >= 1), or null: about one stretch in five has none. */
export function landmarkAt(seed: number, n: number): Landmark | null {
  if (n < 1) return null;
  const h = (k: number) => unit(hashInts(seed, 611, n, k));
  const lot = h(0);
  if (lot > 0.82) return null;
  // Between two street lamps (they stand at 25 m, 75 m, ... ), so nothing cuts through a lamp post.
  const z = n * STRETCH + Math.floor(h(1) * 6) * 50;
  // (Tunnels and high bridges came first: nothing in, on or right before them.)
  if (workNear(seed, z, 60) !== null) return null;
  // (No bridge out into the sea, or from a mountain into the air.)
  const a = kindOf(seed, regionAt(z - 150)), b = kindOf(seed, regionAt(z + 150)), level = a !== COAST && b !== COAST && a !== MOUNTAIN && b !== MOUNTAIN;
  return { kind: lot < 0.36 && level ? 'bridge' : 'signs', z, variety: Math.floor(h(2) * SIGNS.length) };
}

/** How far a bridge's deck reaches from the median, and the bank of earth it ends on: how far the slopes run out, and how deep it goes. */
const BRIDGE_HALF = ROAD.outerEdge + 45, BANK = 16, BANK_FOOT = -10;
/** Room for a tree beside a bridge, metres from the middle of its deck. */
const BRIDGE_CLEAR = 5.5 + BANK;

/** Whether a place beside the road (z, `offset` from its middle) lies under or right beside a bridge: no tree there. */
export function underBridge(seed: number, z: number, offset: number): boolean {
  if (Math.abs(offset) > BRIDGE_HALF + BANK) return false;
  const l = landmarkAt(seed, Math.floor((z + BRIDGE_CLEAR) / STRETCH)); // a bridge can stand right at the start of its stretch
  return l !== null && l.kind === 'bridge' && Math.abs(z - l.z) < BRIDGE_CLEAR;
}

/** What the signs say: a place, how far, and an exit. The places are made up. */
export const SIGNS: readonly { place: string; far: string; exit: string }[] = [
  { place: 'Pine Hollow', far: '12 km', exit: 'Exit 4' }, { place: 'Lake Sorrel', far: '27 km', exit: 'Exit 9' },
  { place: 'Kinwood', far: '8 km', exit: 'Exit 2' }, { place: 'Redbank Pass', far: '41 km', exit: 'Exit 13' },
  { place: 'Harrow Mill', far: '19 km', exit: 'Exit 7' }, { place: 'Cobalt Bay', far: '63 km', exit: 'Exit 18' },
];

const SAME_TIME = 3;
const DECK_Y = 6.4, HALF_ROAD = ROAD.outerEdge;

function join(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) out.setAttribute(name, new THREE.Float32BufferAttribute([...a.getAttribute(name).array, ...b.getAttribute(name).array], 3));
  return out;
}

function boxes(list: readonly (readonly [number, number, number, number, number, number, number])[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], c = new THREE.Color();
  for (const [w, h, d, x, y, z, color] of list) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), n = g.getAttribute('position').count;
    pos.push(...g.getAttribute('position').array); nor.push(...g.getAttribute('normal').array);
    c.setHex(color);
    for (let i = 0; i < n; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

/** Colour of the ground beside the road, by country (light, not screen values). */
const GROUND: Record<number, readonly [number, number, number]> = { [MEADOW]: [0.2, 0.27, 0.1], [FOREST]: [0.125, 0.145, 0.055], [COAST]: [0.27, 0.31, 0.13], [CANYON]: [0.42, 0.25, 0.155], [TOWN]: [0.23, 0.28, 0.12], [MOUNTAIN]: [0.25, 0.25, 0.16] };
/** Points in banks(): two banks of ten triangles. */
const BANK_POINTS = 60;
/** The banks a bridge's road comes up on, one at each side: level under the deck, sloping down to the front, the back and the far end. */
function banks(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), green = new THREE.Color(0x66803a);
  const top = DECK_Y + 0.05, x0 = HALF_ROAD + 8, x1 = BRIDGE_HALF, w = 5.6;
  const tri = (p: number[], q: number[], r: number[], side: number) => {
    const t = side > 0 ? [p, q, r] : [p, r, q];
    a.fromArray(t[0]); b.fromArray(t[1]).sub(a); c.fromArray(t[2]).sub(a); b.cross(c).normalize();
    for (const v of t) { const shade = v[1] > 0 ? 1 : 0.8; pos.push(...v); nor.push(b.x, b.y, b.z); col.push(green.r * shade, green.g * shade, green.b * shade); }
  };
  for (const s of [1, -1]) {
    const at = (x: number, y: number, z: number) => [s * x, y, z];
    const n0 = at(x0, top, w), n1 = at(x1, top, w), f0 = at(x0, top, -w), f1 = at(x1, top, -w), low = at(x0, BANK_FOOT, w), lowF = at(x0, BANK_FOOT, -w);
    const N0 = at(x0 + BANK, BANK_FOOT, w + BANK), N1 = at(x1, BANK_FOOT, w + BANK), F0 = at(x0 + BANK, BANK_FOOT, -w - BANK), F1 = at(x1, BANK_FOOT, -w - BANK), E = at(x1 + BANK, BANK_FOOT, w), EF = at(x1 + BANK, BANK_FOOT, -w);
    tri(n0, low, N0, s); tri(n0, N0, N1, s); tri(n0, N1, n1, s); // toward the driver coming back
    tri(f0, F0, lowF, s); tri(f0, F1, F0, s); tri(f0, f1, F1, s);
    tri(n1, N1, E, s); tri(n1, E, EF, s); tri(n1, EF, f1, s); tri(f1, EF, F1, s); // the far end
  }
  const g = new THREE.BufferGeometry();
  for (const [name, v] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(v, 3));
  return g;
}

/** A road bridge: deck with parapets, a pillar on the median, walls at both sides, and the banks its road comes up on. */
export function bridgeGeometry(): THREE.BufferGeometry {
  const concrete = 0xb3b0a8, dark = 0x8f8d87, metal = 0x7d848c, wide = 2 * BRIDGE_HALF;
  return join(banks(), boxes([
    [wide, 1.1, 11, 0, DECK_Y + 0.55, 0, concrete], [wide, 0.35, 11.6, 0, DECK_Y + 1.2, 0, dark],
    [wide, 0.7, 0.35, 0, DECK_Y + 1.7, 5.5, concrete], [wide, 0.7, 0.35, 0, DECK_Y + 1.7, -5.5, concrete],
    [wide, 0.1, 0.1, 0, DECK_Y + 2.5, 5.5, metal], [wide, 0.1, 0.1, 0, DECK_Y + 2.5, -5.5, metal],
    [0.56, DECK_Y, 1.4, 0, DECK_Y / 2, 3, concrete], [0.56, DECK_Y, 1.4, 0, DECK_Y / 2, -3, concrete],
    [3, DECK_Y + 3, 11, HALF_ROAD + 7, DECK_Y / 2 - 1.5, 0, dark], [3, DECK_Y + 3, 11, -HALF_ROAD - 7, DECK_Y / 2 - 1.5, 0, dark],
  ]));
}

/** A gantry over our four lanes, from the median to outside the rail. */
export function gantryGeometry(): THREE.BufferGeometry {
  const steel = 0x8d939a, x0 = 0, x1 = -HALF_ROAD - 1.1, mid = (x0 + x1) / 2, w = Math.abs(x1 - x0);
  return boxes([
    [0.3, 8.2, 0.3, x0, 4.1, 0, steel], [0.36, 8.8, 0.36, x1, 3.7, 0, steel],
    [w, 0.22, 0.22, mid, 8.0, 0.35, steel], [w, 0.22, 0.22, mid, 8.0, -0.35, steel], [w, 0.22, 0.22, mid, 6.9, 0, steel],
    ...Array.from({ length: 9 }, (_, i): [number, number, number, number, number, number, number] => [0.1, 1.2, 0.5, x0 + ((x1 - x0) * (i + 0.5)) / 9, 7.45, 0, steel]),
  ]);
}

/** The letters of the panels (style.css), too. */
export const LETTERS = "'National Park', system-ui, sans-serif";
/** Six signs on one picture, two across: green, white frame, place and distance on the left, the exit on a small plate. */
function signPicture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = 512, H = 170;
  c.width = W * 2; c.height = H * 3;
  const g = c.getContext('2d')!, paint = () => SIGNS.forEach((s, i) => {
    const x = (i % 2) * W, y = Math.floor(i / 2) * H;
    g.fillStyle = '#0e5a3a'; g.fillRect(x, y, W, H);
    g.strokeStyle = '#eef2ee'; g.lineWidth = 5; g.strokeRect(x + 7, y + 7, W - 14, H - 14);
    g.fillStyle = '#eef2ee'; g.textBaseline = 'middle';
    g.font = `700 58px ${LETTERS}`; g.fillText(s.place, x + 28, y + 58, W - 56);
    g.font = `400 46px ${LETTERS}`; g.fillText(s.far, x + 28, y + 122);
    g.fillStyle = '#d9b23a'; g.fillRect(x + W - 178, y + 96, 150, 50);
    g.fillStyle = '#16241c'; g.font = `700 34px ${LETTERS}`; g.fillText(s.exit, x + W - 162, y + 122, 124);
  });
  paint();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // Painted again in the right letters once they have come.
  void Promise.all([document.fonts?.load(`700 58px ${LETTERS}`), document.fonts?.load(`400 46px ${LETTERS}`)]).then(() => { paint(); t.needsUpdate = true; }, () => { /* the system's letters do */ });
  return t;
}

export class Landmarks {
  private readonly bridges: THREE.Mesh[] = [];
  private readonly gantries: THREE.Mesh[] = [];
  private readonly signs: THREE.Mesh[] = [];
  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly at = newPlace();
  private readonly board: THREE.MeshLambertMaterial;
  private from = Number.NaN;
  private to = Number.NaN;
  private origin = Number.NaN;

  /** `prop`: the material of the other things beside the road; `sign`: makes the one for the signs from their picture. */
  constructor(private readonly road: Road, private readonly physics: PhysicsWorld, scene: THREE.Scene, prop: THREE.Material, sign: (map: THREE.Texture) => THREE.MeshLambertMaterial, layer: number) {
    const bridge = bridgeGeometry(), gantry = gantryGeometry(), board = (this.board = sign(signPicture()));
    board.emissiveMap = board.map;
    board.emissive.setScalar(1);
    board.emissiveIntensity = 0;
    const add = (list: THREE.Mesh[], g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.visible = false;
      mesh.userData.warm = true;
      mesh.layers.set(layer);
      mesh.castShadow = m === prop; // a bridge without a shadow on the road would float
      list.push(mesh);
      scene.add(mesh);
    };
    for (let i = 0; i < SAME_TIME; i++) {
      add(this.bridges, bridge.clone(), prop); // its own colours: the banks are of the ground there
      add(this.gantries, gantry, prop);
      // Its own geometry: the corner of the picture it shows changes with the place.
      add(this.signs, new THREE.PlaneGeometry(6.6, 2.2).rotateY(Math.PI).translate(-HALF_ROAD * 0.5, 7.5, -0.52), board);
    }
  }

  get meshes(): readonly THREE.Mesh[] {
    return [...this.bridges, ...this.gantries, ...this.signs];
  }

  /** The signs are lit when the street lamps are, 0..1. */
  setLamps(on: number): void {
    this.board.emissiveIntensity = 0.45 * on;
  }

  /** Another road: the next update puts up what stands along it. */
  clear(): void {
    this.from = Number.NaN;
  }

  /** Show what stands between two distances along the road. Does nothing until another stretch comes into view. */
  update(from: number, to: number): void {
    const a = Math.floor(from / STRETCH), b = Math.floor(to / STRETCH), origin = this.physics.localZ(0);
    if (a === this.from && b === this.to && origin === this.origin) return;
    this.from = a; this.to = b; this.origin = origin;
    let nb = 0, ns = 0;
    for (let n = a; n <= b; n++) {
      const l = landmarkAt(this.road.seed, n);
      if (!l) continue;
      if (l.kind === 'bridge' && nb < SAME_TIME) { this.paintBanks(this.bridges[nb], l.z); this.place(this.bridges[nb++], l.z); }
      if (l.kind === 'signs' && ns < SAME_TIME) {
        this.place(this.gantries[ns], l.z);
        const s = this.signs[ns++], uv = s.geometry.getAttribute('uv'), col = l.variety % 2, row = 2 - Math.floor(l.variety / 2);
        for (let i = 0; i < 4; i++) uv.setXY(i, (col + (i % 2)) / 2, (row + (i < 2 ? 1 : 0)) / 3);
        uv.needsUpdate = true;
        this.place(s, l.z);
      }
    }
    for (let i = nb; i < SAME_TIME; i++) this.bridges[i].visible = false;
    for (let i = ns; i < SAME_TIME; i++) this.gantries[i].visible = this.signs[i].visible = false;
  }

  /** The points of the banks come first in a bridge. */
  private paintBanks(mesh: THREE.Mesh, z: number): void {
    const p = placeAt(this.road.seed, z, this.at), a = GROUND[p.a], b = GROUND[p.b], c = mesh.geometry.getAttribute('color'), y = mesh.geometry.getAttribute('position');
    for (let i = 0; i < BANK_POINTS; i++) { const k = y.getY(i) > 0 ? 1 : 0.8; c.setXYZ(i, (a[0] + (b[0] - a[0]) * p.t) * k, (a[1] + (b[1] - a[1]) * p.t) * k, (a[2] + (b[2] - a[2]) * p.t) * k); }
    c.needsUpdate = true;
  }

  private place(mesh: THREE.Mesh, z: number): void {
    this.road.pointAt(z, 0, this.pt);
    mesh.position.set(this.pt.x, this.pt.y, this.physics.localZ(this.pt.z));
    mesh.rotation.y = Math.atan(this.road.lateralSlope(z));
    mesh.visible = true;
  }
}
