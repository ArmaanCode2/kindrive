// Small things on a player's car that the low-poly models lack (P7): a dark bumper, seams of doors and boot, sills, a
// third brake light and a badge. Each is a thin patch laid on the body: its corners are found by looking at the body
// from behind or from the side, so it follows whatever shape is there.
import * as THREE from 'three';

/** From where the body is looked at: from behind (u = x, v = y), or from the left or right (u = z, v = y). */
export type Side = 'rear' | 'left' | 'right';
/** Patches lie this far outside the paint, metres. */
const PROUD = 0.006;

/** The outermost place of the triangles (unindexed positions) at (u, v) seen from `side`: z from behind, x from a side; NaN beside the body. */
export function outermost(p: ArrayLike<number>, side: Side, u: number, v: number): number {
  const iu = side === 'rear' ? 0 : 2, id = side === 'rear' ? 2 : 0, sign = side === 'left' ? 1 : -1;
  let best = Number.NaN;
  for (let i = 0; i < p.length; i += 9) {
    const au = p[i + iu], av = p[i + 1], bu = p[i + 3 + iu], bv = p[i + 4], cu = p[i + 6 + iu], cv = p[i + 7];
    const area = (bu - au) * (cv - av) - (cu - au) * (bv - av);
    if (Math.abs(area) < 1e-9) continue;
    const s = ((u - au) * (cv - av) - (cu - au) * (v - av)) / area, t = ((bu - au) * (v - av) - (u - au) * (bv - av)) / area;
    if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue;
    const d = p[i + id] + s * (p[i + 3 + id] - p[i + id]) + t * (p[i + 6 + id] - p[i + id]);
    if (Number.isNaN(best) || d * sign > best * sign) best = d;
  }
  return best;
}

interface Patch { side: Side; u0: number; v0: number; u1: number; v1: number; color: number; /** Gloss, headlamp, tail lamp, share of the car's colour. */ surface: readonly [number, number, number, number] }
const DULL = [0.12, 0, 0, 0] as const, SEAM = [0, 0, 0, 0] as const, CHROME = [0.9, 0, 0, 0] as const, LENS = [0.8, 0, 0, 0] as const;
/** Height of the third brake light; it glows by roadLights.ts. */
export const THIRD_LIGHT_Y = 0.916;
const BLACK = 0x17181b, GAP = 0x0b0b0d;
/** Patches are cut into pieces this long, so they bend with the body. */
const PIECE = 0.04;

/** What every player's car gets, in its own metres (y 0: the road; the doors' handles are at z -0.1 and -0.94). */
function patches(tailX: number, tailY: number): Patch[] {
  const round = tailX < 0.6; // the sports car: lamps near the middle, and a tail that turns in under itself
  const lid = round ? 0.69 : 0.4;
  const out: Patch[] = [
    { side: 'rear', u0: -0.89, v0: 0.204, u1: 0.89, v1: round ? 0.4 : 0.335, color: BLACK, surface: DULL }, // the bumper's lower half
    { side: 'rear', u0: -0.89, v0: 0.55, u1: 0.89, v1: 0.562, color: GAP, surface: SEAM }, // where the bumper ends
    { side: 'rear', u0: -0.15, v0: THIRD_LIGHT_Y - 0.012, u1: 0.15, v1: THIRD_LIGHT_Y + 0.012, color: 0x5e0d0a, surface: LENS }, // third brake light
    { side: 'rear', u0: -0.075, v0: tailY - 0.145, u1: 0.075, v1: tailY - 0.115, color: 0xc4c9cf, surface: CHROME }, // a badge: two bars
    { side: 'rear', u0: -0.045, v0: tailY - 0.19, u1: 0.045, v1: tailY - 0.16, color: 0xc4c9cf, surface: CHROME },
  ];
  for (const s of [-1, 1]) out.push({ side: 'rear', u0: s * lid - 0.006, v0: 0.562, u1: s * lid + 0.006, v1: 0.915, color: GAP, surface: SEAM }); // the boot lid
  for (const side of ['left', 'right'] as const) {
    out.push({ side, u0: -0.93, v0: 0.204, u1: 0.98, v1: 0.3, color: BLACK, surface: DULL }); // sill
    for (const [z, low] of [[0.8, 0.3], [-0.2, 0.3], [-1.03, 0.66]]) out.push({ side, u0: z - 0.006, v0: low, u1: z + 0.006, v1: 0.925, color: GAP, surface: SEAM }); // doors
  }
  return out;
}

/** The patches for a body as one geometry with the attributes of carBuild.ts. A piece with nothing behind it is left out. */
export function carDetails(body: THREE.BufferGeometry, tailX: number, tailY: number): THREE.BufferGeometry {
  const p = body.getAttribute('position').array, pos: number[] = [], nor: number[] = [], col: number[] = [], sur: number[] = [];
  const c = new THREE.Color(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const corner = (side: Side, u: number, v: number): THREE.Vector3 => {
    const d = outermost(p, side, u, v);
    return side === 'rear' ? new THREE.Vector3(u, v, d - PROUD) : new THREE.Vector3(d + (side === 'left' ? PROUD : -PROUD), v, u);
  };
  for (const k of patches(tailX, tailY)) {
    const cuts = Math.max(1, Math.round((k.u1 - k.u0) / PIECE)), rows = Math.max(1, Math.round((k.v1 - k.v0) / PIECE));
    c.setHex(k.color);
    for (let i = 0; i < cuts; i++) for (let j = 0; j < rows; j++) {
      const u = (t: number) => k.u0 + ((k.u1 - k.u0) * t) / cuts, v = (t: number) => k.v0 + ((k.v1 - k.v0) * t) / rows;
      const q = [corner(k.side, u(i), v(j)), corner(k.side, u(i + 1), v(j)), corner(k.side, u(i + 1), v(j + 1)), corner(k.side, u(i), v(j + 1))];
      const d = q.map((x) => (k.side === 'rear' ? x.z : x.x));
      if (d.some(Number.isNaN) || Math.max(...d) - Math.min(...d) > 0.25) continue; // beside the body, or across a step in it
      // Seen from behind +x runs left to right turned round, so the order of the corners depends on the side.
      const order = k.side === 'left' ? [0, 2, 1, 0, 3, 2] : k.side === 'right' ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      n.copy(a.subVectors(q[order[1]], q[order[0]]).cross(b.subVectors(q[order[2]], q[order[0]]))).normalize();
      for (const o of order) { pos.push(q[o].x, q[o].y, q[o].z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); sur.push(...k.surface.map((s) => s * 255)); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('surface', new THREE.BufferAttribute(new Uint8Array(sur), 4, true));
  g.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  return g;
}
