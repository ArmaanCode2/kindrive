// What grows and lies beside the road (P7, P7C). Trees come in three levels of detail made from the same shape: near the
// road several hundred triangles with leaves the shader cuts out (attribute `leaf`), further off 50 to 90, and in the
// distance 20 to 30. The shade of their own leaves is painted in. Origin at the ground; a pine is 7 m tall, a leafy tree
// 6.5, a palm 7.5, a cactus 3.6, a bush 1.4, a boulder about 1.5 across.
import * as THREE from 'three';
import { Rng } from '../core/prng';

type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;

/** Unindexed positions, normals and colours of a part. `round`: normals from this centre outwards (soft leaves), else its own. `leaf`: 1 where the shader cuts out leaves. */
function part(geo: THREE.BufferGeometry, paint: Paint, round: THREE.Vector3 | null, leaf = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.getAttribute('position'), n = g.getAttribute('normal');
  const colors = new Float32Array(p.count * 3), c = new THREE.Color(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    paint(v.x, v.y, v.z, c);
    c.toArray(colors, i * 3);
    if (round) { v.sub(round).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(p.count).fill(leaf), 1));
  return g;
}

/** `near`: keep the attribute `leaf` (only the near trees' material reads it). */
function join(parts: THREE.BufferGeometry[], near = false): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['leaf', 1]] as const) if (near || name !== 'leaf') out.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(parts.flatMap((g) => Array.from(g.getAttribute(name).array))), size));
  return out;
}

const mix = (a: number, b: number, t: number, out: THREE.Color): void => { out.setHex(a).lerp(other.setHex(b), Math.min(1, Math.max(0, t))); };
const other = new THREE.Color();
const bark = (dark: number, light: number, height = 2): Paint => (_x, y, _z, out) => mix(dark, light, y / height, out);

/** A pine: tiers of branches round a trunk, `points` branches in each. */
function pineOf(tiers: number, points: number, near: boolean): THREE.BufferGeometry {
  const rng = new Rng(41), parts = [part(new THREE.CylinderGeometry(0.06, 0.2, near ? 6 : 2, near ? 7 : tiers > 3 ? 5 : 3, 1, true).translate(0, near ? 3 : 1, 0), bark(0x33261c, 0x5a4531), null)];
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), r = 1.9 * (1 - t * 0.76) * (near ? 1.06 : 1), h = (near ? 1.5 : tiers > 3 ? 2.1 : 3) - 0.5 * t, y = 1.1 + (6.9 - 1.1 - (near ? 1 : tiers > 3 ? 1.6 : 2.5)) * t;
    const g = new THREE.ConeGeometry(r, h, points * 2, near ? 2 : 1, true).rotateY(rng.next() * 3).translate(0, y + h / 2, 0), p = g.getAttribute('position');
    // Branches: every other point of the rim hangs lower and stands out further.
    for (let k = 0; k < p.count; k++) {
      const low = (y + h - p.getY(k)) / h; if (low < 0.1) continue;
      const a = Math.atan2(p.getZ(k), p.getX(k)), tip = Math.cos(a * points) > 0, s = 1 + (tip ? 0.17 : -0.2) * low;
      p.setXYZ(k, p.getX(k) * s, p.getY(k) - (tip ? 0.3 : -0.06) * low * low * (near ? 1.3 : 0.75), p.getZ(k) * s);
    }
    g.computeVertexNormals();
    parts.push(part(g, (_x, v, _z, out) => mix(0x142a1b, 0x3d6b3a, ((v - y + 0.2) / h) * 0.55 + t * 0.4, out), null, 1));
  }
  return join(parts, near);
}
export const pines = (): THREE.BufferGeometry[] => [pineOf(9, 9, true), pineOf(5, 4, false), pineOf(2, 3, false)];

/** One clump of leaves: a ball, dented all over. `fine`: 0 for 20 triangles, 1 for 80. */
function clump(rng: Rng, x: number, y: number, z: number, r: number, low: number, high: number, bottom: number, height: number, fine: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, fine), p = g.getAttribute('position'), a = rng.next() * 9, b = rng.next() * 9;
  if (fine) for (let i = 0; i < p.count; i++) { const k = 1 + 0.13 * Math.sin((p.getX(i) / r) * 4.1 + a) * Math.cos((p.getY(i) / r) * 3.7 + b) + 0.1 * Math.sin((p.getZ(i) / r) * 5.3 + a * 2); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
  g.rotateX(rng.next() * 3).rotateY(rng.next() * 3).scale(1, 0.85, 1).translate(x, y, z);
  return part(g, (_x, v, _z, out) => mix(low, high, (v - bottom) / height, out), new THREE.Vector3(x * 0.4, y - r * 0.5, z * 0.4), 1);
}

const CROWN: readonly (readonly [number, number, number, number])[] = [[0, 4.6, 0, 1.75], [1.15, 3.7, 0.3, 1.25], [-0.9, 3.8, 0.8, 1.2], [0.1, 3.6, -1.1, 1.25]];
/** The near tree has the same crown, with smaller clumps standing out of it. */
const TWIGS: readonly (readonly [number, number, number, number])[] = [[0.5, 5.75, 0.3, 0.85], [-0.8, 5.35, -0.5, 0.8], [1.45, 4.55, -0.55, 0.8], [-1.55, 4.35, 0.15, 0.8], [0.45, 4.4, 1.4, 0.85], [-0.55, 4.5, -1.55, 0.75], [1.9, 3.3, 0.75, 0.65], [-1.55, 3.1, 1.15, 0.65], [0.7, 3.0, -1.75, 0.65]];
export function leafyTrees(): THREE.BufferGeometry[] {
  const crown = (rng: Rng, list: typeof CROWN, fine: number) => list.map(([x, y, z, r]) => clump(rng, x, y, z, r, 0x23401c, 0x6d8f3f, 2.5, 3.9, fine));
  const limb = (x: number, z: number, y0: number, y1: number, r: number) => { const g = new THREE.CylinderGeometry(r * 0.55, r, y1 - y0, 5, 1, true).translate(0, (y1 - y0) / 2, 0), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const t = p.getY(i) / (y1 - y0); p.setXYZ(i, p.getX(i) + x * t, p.getY(i) + y0, p.getZ(i) + z * t); } g.computeVertexNormals(); return part(g, bark(0x241d18, 0x40362c, 3.5), null); };
  return [
    join([limb(0.05, 0.05, 0, 3.6, 0.25), limb(1.1, 0.25, 1.9, 3.8, 0.12), limb(-0.95, 0.7, 1.7, 3.8, 0.12), limb(0.1, -1.05, 2.1, 3.7, 0.1), ...crown(new Rng(7), CROWN, 1), ...crown(new Rng(8), TWIGS, 1)], true),
    join([part(new THREE.CylinderGeometry(0.13, 0.24, 2.6, 5, 1, true).translate(0, 1.3, 0), bark(0x241d18, 0x40362c), null), ...crown(new Rng(7), CROWN, 0)]),
    join([part(new THREE.CylinderGeometry(0.15, 0.24, 2.6, 3, 1, true).translate(0, 1.3, 0), bark(0x241d18, 0x40362c), null), clump(new Rng(5), 0, 4.2, 0, 2.05, 0x23401c, 0x6d8f3f, 2.5, 3.9, 0)]),
  ];
}

export function bushes(): THREE.BufferGeometry[] {
  const near = [[0, 0.55, 0, 0.75], [0.7, 0.42, 0.25, 0.55], [-0.5, 0.4, 0.4, 0.5], [0.1, 0.4, -0.55, 0.5]], far = [[0, 0.55, 0, 0.8], [0.7, 0.4, 0.25, 0.55]];
  const of = (list: number[][], fine: number) => { const rng = new Rng(3); return join(list.map(([x, y, z, r]) => clump(rng, x, y, z, r, 0x2a4420, 0x6f8c45, 0, 1.3, fine)), fine > 0); };
  return [of(near, 1), of(far, 0)];
}

/** A palm: a leaning trunk and bent fronds. */
function palmOf(fronds: number, steps: number, near: boolean): THREE.BufferGeometry {
  const rng = new Rng(29), lean = (y: number) => 0.022 * y * y, parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.2, 6.6, near ? 7 : 3, near ? 5 : 1, true).translate(0, 3.3, 0), tp = trunk.getAttribute('position');
  for (let i = 0; i < tp.count; i++) tp.setX(i, tp.getX(i) + lean(tp.getY(i)));
  trunk.computeVertexNormals();
  parts.push(part(trunk, (_x, y, _z, out) => mix(0x4d3f30, 0x8f7a5e, 0.35 + 0.5 * (Math.sin(y * 9) * 0.5 + 0.5), out), null));
  const top = lean(6.6);
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.next() * 0.4, up = 0.15 + rng.next() * 0.75, long = 2.5 + rng.next() * 0.7, cx = Math.cos(a), cz = Math.sin(a), pos: number[] = [];
    const spine = (t: number): [number, number] => [long * t * (1 - 0.18 * t * t), 6.55 + up * 1.7 * t - 2.6 * t * t * (0.55 + 0.45 * (1 - up))];
    for (let k = 0; k < steps; k++) for (const s of [-1, 1]) {
      const at = (t: number, w: number): number[] => { const [r, y] = spine(t), side = s * w * 0.42 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)); return [top + cx * r - cz * side, y - Math.abs(w) * 0.17, cz * r + cx * side]; };
      const t0 = k / steps, t1 = (k + 1) / steps, q = [at(t0, 0), at(t0, 1), at(t1, 1), at(t1, 0)], order = s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const i of [...order, ...order.slice().reverse()]) pos.push(...q[i]);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    // Lit from above whichever side one sees: light shines through a frond.
    const n = g.getAttribute('normal'); for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
    parts.push(part(g, (x, _y, z, out) => mix(0x2c4a1e, 0x7f9a45, Math.hypot(x - top, z) / 3, out), null, 2));
  }
  return join(parts, near);
}
export const palms = (): THREE.BufferGeometry[] => [palmOf(13, 5, true), palmOf(7, 2, false)];

/** A cactus with two arms. */
export function cactus(): THREE.BufferGeometry {
  const green: Paint = (x, y, z, out) => mix(0x2f4a2b, 0x6f8a55, 0.45 + 0.35 * Math.sin(Math.atan2(z, x) * 6) + y * 0.04, out), tube = (r: number, h: number, x: number, y: number, z: number) => part(new THREE.CapsuleGeometry(r, h, 2, 7).translate(x, y + h / 2, z), green, null);
  const across = (x0: number, x1: number, y: number, r: number) => part(new THREE.CapsuleGeometry(r, Math.abs(x1 - x0), 1, 6).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, 0), green, null);
  return join([tube(0.24, 3.1, 0, 0.1, 0), across(0, 0.75, 1.5, 0.14), tube(0.15, 1.1, 0.78, 1.5, 0), across(-0.65, 0, 1.95, 0.13), tube(0.14, 0.8, -0.68, 1.95, 0)]);
}

/** A boulder with flat faces, grey: its colour is the instance's. */
export function boulder(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.8, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.22 * Math.sin(x * 3.1 + 1) * Math.cos(z * 2.7) + 0.14 * Math.sin(y * 5.3 + x * 2); p.setXYZ(i, x * k * 1.15, Math.max(-0.35, y * k * 0.78), z * k); }
  g.computeVertexNormals();
  return join([part(g, (_x, y, _z, out) => mix(0x8a8078, 0xd8cdbf, 0.35 + y * 0.7, out), null)]);
}

/** A tuft of tall grass, 0.75 m high: a few blades leaning outwards, dark at the root and pale at the tip. Seen from both sides. */
export function tuft(): THREE.BufferGeometry {
  const rng = new Rng(19), pos: number[] = [], nor: number[] = [], col: number[] = [], c = new THREE.Color();
  for (let i = 0; i < 9; i++) {
    const turn = (i / 9) * Math.PI * 2 + rng.next(), out = 0.05 + rng.next() * 0.28, h = 0.4 + rng.next() * 0.36, w = 0.035 + rng.next() * 0.025;
    const x = Math.cos(turn) * out, z = Math.sin(turn) * out, lean = 0.1 + rng.next() * 0.22, tx = x + Math.cos(turn) * lean, tz = z + Math.sin(turn) * lean;
    const sx = -Math.sin(turn) * w, sz = Math.cos(turn) * w, blade = [[x - sx, 0, z - sz], [x + sx, 0, z + sz], [tx, h, tz]];
    for (const order of [[0, 1, 2], [0, 2, 1]]) for (const k of order) {
      pos.push(...blade[k]); nor.push(Math.cos(turn) * 0.25, 0.97, Math.sin(turn) * 0.25); // lit like the ground it stands on
      mix(0x5d6a2f, 0xc9b56a, k === 2 ? 1 : 0, c); col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(a), 3));
  return g;
}
