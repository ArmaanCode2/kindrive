// The shapes that grow beside the road (P7): a pine, a leafy tree and a bush, about 40 to 90 triangles each, with the
// shade of their own leaves painted in. Origin at the ground; a pine is 7 m tall, a leafy tree 6.5, a bush 1.4.
import * as THREE from 'three';
import { Rng } from '../core/prng';

type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;

/** Unindexed positions, normals and colours of a part. `round`: normals from this centre outwards (soft leaves), else its own. */
function part(geo: THREE.BufferGeometry, paint: Paint, round: THREE.Vector3 | null): THREE.BufferGeometry {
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
  return g;
}

function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) out.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(parts.flatMap((g) => Array.from(g.getAttribute(name).array))), 3));
  return out;
}

const mix = (a: number, b: number, t: number, out: THREE.Color): void => { out.setHex(a).lerp(other.setHex(b), Math.min(1, Math.max(0, t))); };
const other = new THREE.Color();
const bark = (dark: number, light: number): Paint => (_x, y, _z, out) => mix(dark, light, y / 2, out);

export function pine(): THREE.BufferGeometry {
  const rng = new Rng(41), parts = [part(new THREE.CylinderGeometry(0.1, 0.2, 2, 5, 1, true).translate(0, 1, 0), bark(0x33261c, 0x5a4531), null)];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), r = 1.9 * (1 - t * 0.72), h = 2.1 - 0.5 * t, y = 1.1 + 4.3 * t;
    const g = new THREE.ConeGeometry(r, h, 8, 1, true).rotateY(rng.next() * 3).translate(0, y + h / 2, 0), p = g.getAttribute('position');
    // Branches: every other point of the rim hangs lower and stands out further.
    for (let k = 0; k < p.count; k++) if (p.getY(k) < y + 0.1) { const s = k % 2 ? 1.14 : 0.86; p.setXYZ(k, p.getX(k) * s, p.getY(k) - (k % 2 ? 0.22 : 0), p.getZ(k) * s); }
    g.computeVertexNormals();
    parts.push(part(g, (_x, v, _z, out) => mix(0x142a1b, 0x3d6b3a, (v - y + 0.2) / h * 0.55 + t * 0.4, out), null));
  }
  return join(parts);
}

function crown(rng: Rng, x: number, y: number, z: number, r: number, low: number, high: number, bottom: number, height: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0).rotateX(rng.next() * 3).rotateY(rng.next() * 3).scale(1, 0.85, 1).translate(x, y, z);
  return part(g, (_x, v, _z, out) => mix(low, high, (v - bottom) / height, out), new THREE.Vector3(x * 0.4, y - r * 0.5, z * 0.4));
}

export function leafyTree(): THREE.BufferGeometry {
  const rng = new Rng(7), parts = [part(new THREE.CylinderGeometry(0.13, 0.24, 2.6, 5, 1, true).translate(0, 1.3, 0), bark(0x3a2d22, 0x6b5742), null)];
  for (const [x, y, z, r] of [[0, 4.6, 0, 1.75], [1.15, 3.7, 0.3, 1.25], [-0.9, 3.8, 0.8, 1.2], [0.1, 3.6, -1.1, 1.25]]) parts.push(crown(rng, x, y, z, r, 0x23401c, 0x6d8f3f, 2.5, 3.9));
  return join(parts);
}

export function bush(): THREE.BufferGeometry {
  const rng = new Rng(3);
  return join([[0, 0.55, 0, 0.8], [0.7, 0.4, 0.25, 0.55]].map(([x, y, z, r]) => crown(rng, x, y, z, r, 0x2a4420, 0x6f8c45, 0, 1.3)));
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
