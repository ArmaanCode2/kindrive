// What the driver sits in (P7C): dash, doors, console and seats as smooth surfaces, made for each of the three cars to end
// at its own windscreen. Car-local: +Z ahead, +X left, y from the physics body's origin (0.57 m above the road). The
// materials are those of the cars outside (heroCars.ts); how they are lit in here stands in interior.ts.
import * as THREE from 'three';
import { SEAT_HIP_POINTS } from '../game/body';
import { geometry, heroBody, heroMirror, heroSeat, heroShell, heroSteering, join, MAT, UPHOLSTERY, type HeroId, type Raw } from './heroCars';

const ORIGIN = 0.57;
type P3 = readonly [number, number, number];

/** Middle of the steering wheel, its radius, and how far it leans back. */
export const WHEEL = { at: [0.37, 0.158, 0.35] as P3, radius: 0.18, tilt: -0.42 };
/** The wide display on the dash: middle, size, and how it stands. */
export const DISPLAY = { at: [0.19, 0.302, 0.6] as P3, width: 0.68, height: 0.1116, tilt: -0.22 };
/** The mirror on the windscreen. */
export const MIRROR_SIZE = { width: 0.25, height: 0.062 };
/** The glass of the door mirrors, and how far it is turned to the driver. */
export const DOOR_MIRROR = { width: 0.165, height: 0.098, turn: 0.34 };

/**
 * A surface through `rows` x `cols` points, one material between each two columns, smooth but for the columns in `hard`.
 * `open`: how much light reaches each column.
 */
function loft(rows: number, cols: number, at: (r: number, c: number) => P3, mats: readonly number[], hard: readonly number[], open: readonly number[], flip = false): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], m: number[] = [], a: number[] = [], t: number[] = [], u = new THREE.Vector3(), v = new THREE.Vector3(), q = new THREE.Vector3();
  const get = (r: number, c: number, out: THREE.Vector3) => { const [x, y, z] = at(r, c); return out.set(x, y, z); };
  for (let c = 0; c + 1 < cols; c++) {
    const base = m.length;
    for (let r = 0; r < rows; r++) for (const k of [c, c + 1]) {
      // Across: one-sided at a hard edge or a border, else from both neighbours.
      const lo = k === 0 || (k === c && hard.includes(k)) ? k : k - 1, hi = k === cols - 1 || (k === c + 1 && hard.includes(k)) ? k : k + 1;
      get(r, hi, u).sub(get(r, lo, q)); get(Math.min(rows - 1, r + 1), k, v).sub(get(Math.max(0, r - 1), k, q));
      u.cross(v).normalize(); if (flip) u.negate();
      const [x, y, z] = at(r, k); p.push(x, y, z); n.push(u.x * 127, u.y * 127, u.z * 127); m.push(mats[c]); a.push(open[k] * 255);
    }
    for (let r = 0; r + 1 < rows; r++) { const k = base + r * 2; t.push(...(flip ? [k, k + 2, k + 1, k + 1, k + 2, k + 3] : [k, k + 1, k + 2, k + 1, k + 3, k + 2])); }
  }
  const raw: Raw = { p: Float32Array.from(p), n: Int8Array.from(n), m: Uint8Array.from(m), a: Uint8Array.from(a), t: Uint16Array.from(t) };
  return geometry(raw);
}

/** Any three.js shape in one material with the attributes of the cars. */
function solid(g: THREE.BufferGeometry, mat: number, open = 0.8, leather?: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count, idx = g.index ? Uint16Array.from(g.index.array) : Uint16Array.from({ length: n }, (_, i) => i);
  return geometry({ p: Float32Array.from(g.getAttribute('position').array), n: Int8Array.from(g.getAttribute('normal').array, (x) => Math.round(x * 127)), m: new Uint8Array(n).fill(mat), a: new Uint8Array(n).fill(open * 255), t: idx }, leather);
}
/** A box with rounded edges, turned and placed. */
function block(w: number, h: number, d: number, at: P3, mat: number, open = 0.8, turn: P3 = [0, 0, 0], round = 0.35): THREE.BufferGeometry {
  // A sphere pressed into a box: soft edges for a few triangles.
  const g = new THREE.SphereGeometry(1, 20, 12), p = g.getAttribute('position'), soft = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), round);
  for (let i = 0; i < p.count; i++) p.setXYZ(i, soft(p.getX(i)) * w / 2, soft(p.getY(i)) * h / 2, soft(p.getZ(i)) * d / 2);
  g.computeVertexNormals();
  return solid(g.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at), mat, open);
}

/** Straight between the given points (x ascending), eased. */
function along(x: number, points: readonly (readonly [number, number])[]): number {
  let i = 0;
  while (i < points.length - 2 && x > points[i + 1][0]) i++;
  const [x0, y0] = points[i], [x1, y1] = points[i + 1], t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return y0 + (y1 - y0) * t * t * (3 - 2 * t);
}

export interface Cabin {
  /** Everything that stands still, but the frames. */
  fixed: THREE.BufferGeometry;
  /** Pillars and roof: seen from both sides. */
  frame: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  /** Thin lines of light along dash and doors. */
  strips: THREE.BufferGeometry;
  /** The windscreen from inside: `uv` 0..1, `onGlass` metres from its middle and up from its lower edge. */
  screen: THREE.BufferGeometry;
  /** The glass as a plane where the wipers move: its lower edge in the middle, and the direction up along it. */
  low: THREE.Vector3;
  up: THREE.Vector3;
  mirror: THREE.Vector3;
  /** Middle of the left door mirror's glass; the right one mirrors it. */
  doorMirror: THREE.Vector3;
  /** Roof for the sun's shadow: height, half width, rear and front end. */
  roof: THREE.Vector4;
}

const cabins = new Map<HeroId, Cabin>();
export function cabinOf(id: HeroId): Cabin {
  let c = cabins.get(id);
  if (!c) cabins.set(id, (c = build(id)));
  return c;
}

function build(id: HeroId): Cabin {
  const colour = UPHOLSTERY[id], hero = heroBody(id, 1), screen = hero.screen.clone().translate(0, -ORIGIN, 0);
  // The middle line of the glass, from its lower edge up.
  const line: THREE.Vector3[] = [], ray = new THREE.Raycaster(), mesh = new THREE.Mesh(screen, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const box = new THREE.Box3().setFromObject(mesh);
  for (let z = box.max.z - 0.02; z > box.min.z; z -= 0.02) { const hit = ray.intersectObject(mesh, false)[0]; void hit; ray.set(new THREE.Vector3(0.01, -1, z), new THREE.Vector3(0, 1, 0)); const h = ray.intersectObject(mesh, false)[0]; if (h) line.push(h.point.clone()); }
  const low = line[0].clone().setX(0), high = line[line.length - 1].clone().setX(0), cowl = low.y, base = low.z;

  const parts: THREE.BufferGeometry[] = [];
  // ---- the dash: a section in (z, y), bent back toward the doors, with a hood before the driver.
  const rows = 41, half = 0.8;
  const hood = (x: number) => Math.exp(-(((x - 0.37) / 0.2) ** 4)) * 0.022;
  const wrap = (x: number) => 0.13 * Math.pow(Math.abs(x) / half, 3);
  const section: ((x: number) => readonly [number, number])[] = [
    () => [base + 0.02, cowl - 0.015], (x) => [base * 0.72 + 0.2, Math.min(cowl, 0.262) + hood(x) * 0.6], (x) => [0.78, 0.262 + hood(x)], (x) => [0.675, 0.262 + hood(x)], (x) => [0.64, 0.247 + hood(x) * 0.6],
    () => [0.632, 0.222], () => [0.63, 0.205], () => [0.605, 0.15], () => [0.612, 0.095], () => [0.655, 0.06], () => [0.72, -0.06], () => [0.86, -0.26],
  ];
  parts.push(loft(rows, section.length, (r, c) => { const x = half - (r / (rows - 1)) * 2 * half, [z, y] = section[c](x); return [x, y, c === 0 ? z - 0.55 * Math.pow(Math.abs(x) / half, 2.4) : Math.max(0.3, z - wrap(x) * (c < 2 ? 0.6 : 1))]; },
    [MAT.leather, MAT.leather, MAT.leather, MAT.leather, MAT.black, MAT.chrome, MAT.colour, MAT.colour, MAT.leather, MAT.trim, MAT.trim], [4, 5, 6, 9], [0.55, 0.8, 1, 1, 0.95, 0.8, 0.8, 0.8, 0.7, 0.5, 0.35, 0.2]));
  // Air vents in the dark strip, as slim slots with a bright edge.
  for (const x of [0.68, 0.62, -0.28, -0.62, -0.68]) parts.push(block(x === -0.28 ? 0.3 : 0.05, 0.018, 0.02, [x, 0.213, 0.628 - wrap(x)], MAT.black, 0.5));
  // ---- the display's frame.
  const [dx, dy, dz] = DISPLAY.at;
  parts.push(block(DISPLAY.width + 0.026, DISPLAY.height + 0.022, 0.024, [dx, dy, dz + 0.016], MAT.black, 1, [DISPLAY.tilt, 0, 0], 0.16));
  // ---- the console between the seats.
  const ridge = [[0.62, 0.1], [0.5, 0.045], [0.3, 0.0], [-0.1, -0.02], [-0.42, 0.03], [-0.62, 0.03]] as const, n = 26;
  parts.push(loft(n, 8, (r, c) => {
    const z = 0.62 - (r / (n - 1)) * 1.24, top = along(-z, ridge.map(([a, y]) => [-a, y] as const)), w = 0.125 + 0.02 * Math.min(1, Math.max(0, (z - 0.2) * 3));
    return ([[w + 0.02, -0.42], [w + 0.012, top - 0.09], [w, top - 0.012], [w - 0.03, top], [-w + 0.03, top], [-w, top - 0.012], [-w - 0.012, top - 0.09], [-w - 0.02, -0.42]] as const).map(([x, y]) => [x, y, z] as P3)[c];
  }, [MAT.trim, MAT.colour, MAT.chrome, MAT.black, MAT.chrome, MAT.colour, MAT.trim], [2, 3, 4, 5], [0.2, 0.6, 0.85, 0.9, 0.9, 0.85, 0.6, 0.2]));
  parts.push(block(0.2, 0.05, 0.34, [0, 0.052, -0.46], MAT.colour, 0.9), block(0.05, 0.075, 0.08, [0, 0.035, 0.2], MAT.leather, 1, [0.25, 0, 0], 0.5), block(0.03, 0.02, 0.05, [0, 0.076, 0.21], MAT.chrome, 1, [0.25, 0, 0], 0.5));
  for (const z of [0.03, -0.08]) parts.push(solid(new THREE.TorusGeometry(0.04, 0.005, 8, 28).rotateX(Math.PI / 2).translate(0, -0.012, z), MAT.chrome, 0.9), solid(new THREE.CylinderGeometry(0.038, 0.036, 0.004, 24).translate(0, -0.014, z), MAT.black, 0.3));
  for (let i = -2; i <= 2; i++) parts.push(block(0.026, 0.008, 0.016, [i * 0.034, 0.028, 0.4], MAT.chrome, 0.9, [0.35, 0, 0], 0.4));
  // ---- doors: a section in (x, y) from the window down, along the car.
  const narrow = (hero.windscreen[1].x * 0.75) / 0.86;
  for (const s of [1, -1]) {
    const m = 40, from = base - 0.03, rest = (z: number) => Math.exp(-(((z - 0.02) / 0.42) ** 4));
    parts.push(loft(m, 11, (r, c) => {
      // Ahead of the dash it runs on as the side of the windscreen's well, in to the middle and down to the bonnet's edge.
      const z = from - (r / (m - 1)) * (from + 0.94), k = rest(z), fore = Math.max(0, (z - 0.7) / (from - 0.7)), wide = 1 - (1 - narrow) * fore * fore, drop = (0.36 - cowl - 0.03) * fore, pts: readonly (readonly [number, number])[] = [[0.86, 0.36], [0.79, 0.355], [0.765, 0.335], [0.76, 0.215], [0.758, 0.204], [0.748 - 0.09 * k, 0.12], [0.735 - 0.1 * k, 0.095], [0.742 - 0.09 * k, 0.06], [0.758, 0.02], [0.765, -0.14], [0.755, -0.42]];
      return [s * pts[c][0] * wide, pts[c][1] - 0.012 * Math.max(0, z - 0.4) - (c < 3 ? drop : 0), z];
    }, [MAT.leather, MAT.leather, MAT.leather, MAT.chrome, MAT.colour, MAT.leather, MAT.leather, MAT.colour, MAT.leather, MAT.trim], [3, 4], [0.9, 1, 1, 0.9, 0.9, 0.95, 0.9, 0.55, 0.5, 0.45, 0.2], s > 0));
    parts.push(block(0.022, 0.022, 0.13, [s * 0.742, 0.23, 0.3], MAT.chrome, 0.9, [0, 0, 0], 0.5), solid(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 28).rotateZ(Math.PI / 2).translate(s * 0.762, -0.12, 0.42), MAT.black, 0.5), solid(new THREE.TorusGeometry(0.078, 0.005, 8, 36).rotateY(Math.PI / 2).translate(s * 0.757, -0.12, 0.42), MAT.chrome, 0.8));
    for (const z of [0.2, 0.15]) parts.push(block(0.03, 0.012, 0.035, [s * 0.665, 0.125, z], MAT.black, 1, [0, 0, 0], 0.4));
  }
  // ---- floor, pedals, steering column.
  parts.push(solid(new THREE.BoxGeometry(1.5, 0.02, 3).translate(0, -0.42, 0.1), MAT.leather, 0.2), solid(new THREE.BoxGeometry(1.5, 0.56, 0.02).translate(0, -0.15, 1.05), MAT.trim, 0.2));
  for (const [x, w] of [[0.3, 0.05], [0.42, 0.085]] as const) parts.push(block(w, 0.085, 0.012, [x, -0.25, 0.88], MAT.chrome, 0.4, [0.5, 0, 0], 0.3));
  const steering = heroSteering(id), place = new THREE.Matrix4().makeRotationX(WHEEL.tilt).scale(new THREE.Vector3(WHEEL.radius, WHEEL.radius, WHEEL.radius)).setPosition(...WHEEL.at);
  const levers = steering.column.clone().applyMatrix4(place), lp = levers.getAttribute('position');
  for (let i = 0; i < lp.count; i++) lp.setY(i, Math.min(lp.getY(i), WHEEL.at[1] + 0.09)); // (its housing would stand before the display)
  parts.push(levers, solid(new THREE.CylinderGeometry(0.05, 0.075, 0.3, 24).rotateX(Math.PI / 2 + WHEEL.tilt).translate(WHEEL.at[0], WHEEL.at[1] - 0.09, WHEEL.at[2] + 0.2), MAT.leather, 0.6));
  // ---- seats: in full where the driver sees them.
  SEAT_HIP_POINTS.forEach(([x, y, z], i) => parts.push(heroSeat(id, i === 1 ? 0 : 1).clone().translate(x, y, z)));
  // ---- the mirror hangs from the top of the glass.
  const slope = (low.z - high.z) / Math.max(0.1, high.y - low.y), mirror = new THREE.Vector3(0, high.y - 0.055, Math.min(0.46, high.z + 0.02 * slope - 0.03)); // (behind the glass where that is lowest)
  parts.push(block(MIRROR_SIZE.width + 0.022, MIRROR_SIZE.height + 0.02, 0.034, [0, mirror.y, mirror.z + 0.018], MAT.black, 1, [-0.05, 0, 0], 0.3), solid(new THREE.CylinderGeometry(0.009, 0.013, 0.09, 12).rotateX(0.5).translate(0, mirror.y + 0.045, mirror.z + 0.045), MAT.trim));

  // ---- the door mirrors: a rounded housing on a short arm.
  const doorMirror = heroMirror(id).add(new THREE.Vector3(0, -ORIGIN, 0));
  doorMirror.x = Math.min(1.0, Math.max(0.93, doorMirror.x));
  doorMirror.y = Math.max(0.42, doorMirror.y);
  for (const s of [1, -1]) {
    const shell = new THREE.SphereGeometry(1, 20, 12), p = shell.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i), soft = (v: number, k: number) => Math.sign(v) * Math.pow(Math.abs(v), k); p.setXYZ(i, soft(p.getX(i), 0.72) * (DOOR_MIRROR.width / 2 + 0.014), soft(p.getY(i), 0.72) * (DOOR_MIRROR.height / 2 + 0.013), z > 0 ? z * 0.075 : z * 0.004); }
    shell.computeVertexNormals();
    parts.push(solid(shell.rotateY(s * -DOOR_MIRROR.turn).translate(s * doorMirror.x, doorMirror.y, doorMirror.z), MAT.black), block(0.2, 0.024, 0.05, [s * (doorMirror.x - 0.12), doorMirror.y - 0.05, doorMirror.z + 0.02], MAT.black, 1, [0, 0, s * 0.25], 0.4));
  }

  // ---- lines of light.
  const strip = (from: number, to: number, at: (t: number) => P3): THREE.BufferGeometry => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => new THREE.Vector3(...at(from + ((to - from) * i) / 13)))), 40, 0.0026, 5);
  const strips = [strip(-0.76, 0.76, (x) => [x, 0.199, 0.62 - wrap(x)]), ...[1, -1].map((s) => strip(0.8, -0.86, (z) => [s * 0.757, 0.196 - 0.012 * Math.max(0, z - 0.4), z]))].map((g) => { const o = g.toNonIndexed(); o.deleteAttribute('uv'); return o; });
  const lit = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(strips.flatMap((g) => Array.from(g.getAttribute('position').array)), 3));

  // ---- the glass.
  const up = new THREE.Vector3().subVectors(line[Math.floor(line.length * 0.6)], low).setX(0).normalize(), uv = screen.getAttribute('uv'), sp = screen.getAttribute('position'), on = new Float32Array(sp.count * 2);
  for (let i = 0; i < sp.count; i++) { on[i * 2] = sp.getX(i); on[i * 2 + 1] = (sp.getY(i) - low.y) * up.y + (sp.getZ(i) - low.z) * up.z; }
  void uv;
  screen.setAttribute('onGlass', new THREE.BufferAttribute(on, 2));
  const frame = heroShell(id).clone().translate(0, -ORIGIN, 0);
  frame.computeBoundingBox();
  return { fixed: join(parts.map((g) => tint(g, colour))), frame, rim: satin(steering.rim.clone()), strips: lit, screen, low, up, mirror, doorMirror, roof: new THREE.Vector4(high.y + 0.02, 0.6, -1.15, high.z) };
}

/** The bright metal of the steering wheel, dark instead: it stands right before the eyes. */
function satin(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.getAttribute('color');
  for (let i = 0; i < c.count; i++) if (Math.min(c.getX(i), c.getY(i), c.getZ(i)) > 0.2) c.setXYZ(i, c.getX(i) * 0.12, c.getY(i) * 0.125, c.getZ(i) * 0.135);
  return g;
}

const RED = new THREE.Color(UPHOLSTERY.sports);
/** Give the coloured leather of a freshly made part the colour of this car. */
function tint(g: THREE.BufferGeometry, colour: number): THREE.BufferGeometry {
  const c = g.getAttribute('color'), to = new THREE.Color(colour);
  if (colour === UPHOLSTERY.sports || g.userData.own) return g;
  for (let i = 0; i < c.count; i++) { const k = c.getX(i) / RED.r; if (k > 0.2 && Math.abs(c.getY(i) - RED.g * k) < 0.002 && Math.abs(c.getZ(i) - RED.b * k) < 0.002) c.setXYZ(i, to.r * k, to.g * k, to.b * k); }
  return g;
}
