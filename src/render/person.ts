// A person (P7C): one smooth body in a driving suit, modelled sitting in a car seat, with a head, gloves and shoes. The
// people in the seats draw it as it is (avatar.ts); thrown out of a car it is moved by the eleven parts of the ragdoll
// (ragdollView.ts): every point follows one or two parts, so elbows, knees and the waist bend like skin and never open.
//
// Seat space: origin at the seat's hip point, +Z forward, +X left, +Y up, metres; the joints are those of game/body.ts.
import * as THREE from 'three';
import { AVATAR_PARTS, NECK_J, WAIST_J, type V3 } from '../game/body';
import { fleshOf } from './flesh';

/** Shades of the suit's colour (or, on the head, of the skin): trousers, gloves and shoes, belt and stripes, hair, eyes. */
export const SHADE = { suit: 1, trousers: 0.3, glove: 0.13, shoe: 0.1, stripe: 0.42, hair: 0.2, eye: 0.06 } as const;

const EAR = 0.88, BARE = 0.8;
/** Skin of the driver, as `flesh` of flesh.ts has it: all of the head that is not hair, eyes or mouth. */
const thinOf = (m: PersonMesh, i: number): number => (m.skin[i] === 1 && m.shade[i] > BARE ? (Math.abs(m.shade[i] - EAR) < 0.01 ? 1 : 0) : -1);

/** Points of a body with what moves them. `skin`: 1 on the head (skin colour), 0 on the suit; `limb`: 1 on the arms. */
export interface PersonMesh { position: Float32Array; normal: Float32Array; shade: Float32Array; skin: Uint8Array; arm: Uint8Array; bone: Uint8Array; weight: Float32Array; index: Uint16Array }

const at = (name: string): number => AVATAR_PARTS.findIndex((p) => p.name === name);
const B = { pelvis: at('pelvis'), torso: at('torso'), head: at('head'), upperArm: [at('upperArmL'), at('upperArmR')], forearm: [at('forearmL'), at('forearmR')], thigh: [at('thighL'), at('thighR')], shin: [at('shinL'), at('shinR')] };

interface Ring { p: V3; /** Half width along the car's X, and across that. */ w: number; h: number; shade: number; /** Follows `a`, and by the share `t` the part `b`. */ a: number; b: number; t: number }

class Builder {
  readonly p: number[] = []; readonly shade: number[] = []; readonly skin: number[] = []; readonly arm: number[] = []; readonly bone: number[] = []; readonly weight: number[] = []; readonly t: number[] = []; readonly n: number[] = [];

  private point(x: number, y: number, z: number, shade: number, skin: number, arm: number, a: number, b: number, t: number): void {
    this.p.push(x, y, z); this.shade.push(shade); this.skin.push(skin); this.arm.push(arm); this.bone.push(a, b); this.weight.push(1 - t, t);
  }

  /** A tube through rings, closed at both ends. `box`: 1 round, less for a squarer section. `stripe`: a darker line down both sides. */
  tube(rings: readonly Ring[], sides: number, box: number, skin: number, arm: number, stripe = false): void {
    const base = this.p.length / 3, x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), soft = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), box);
    rings.forEach((r, k) => {
      const q0 = rings[Math.max(0, k - 1)].p, q1 = rings[Math.min(rings.length - 1, k + 1)].p;
      z.set(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]).normalize(); x.set(1, 0, 0).addScaledVector(z, -z.x).normalize(); y.crossVectors(z, x);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, c = soft(Math.cos(a)) * r.w, s = soft(Math.sin(a)) * r.h, side = Math.abs(Math.cos(a)) > 0.93;
        this.point(r.p[0] + x.x * c + y.x * s, r.p[1] + x.y * c + y.y * s, r.p[2] + x.z * c + y.z * s, stripe && side ? r.shade * SHADE.stripe : r.shade, skin, arm, r.a, r.b, r.t);
      }
    });
    const row = sides + 1;
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) { const q = base + k * row + i; this.t.push(q, q + 1, q + row, q + 1, q + row + 1, q + row); }
    for (const end of [0, rings.length - 1]) {
      const r = rings[end], m = this.p.length / 3;
      this.point(r.p[0], r.p[1], r.p[2], r.shade, skin, arm, r.a, r.b, r.t);
      for (let i = 0; i < sides; i++) { const q = base + end * row + i; this.t.push(...(end ? [q, q + 1, m] : [q + 1, q, m])); }
    }
  }

  /** A ball, pulled into shape by `form` (gets and sets a point of the unit ball), turned and set at `c`. `keep`: which of its triangles stay. */
  ball(c: V3, size: V3, shade: number, skin: number, arm: number, bone: number, turn: THREE.Euler | null = null, fine = 10, form: ((v: THREE.Vector3) => void) | null = null, keep: ((v: THREE.Vector3) => boolean) | null = null): void {
    const base = this.p.length / 3, wide = fine + 4, v = new THREE.Vector3(), mid = new THREE.Vector3(), unit: THREE.Vector3[] = [], q = turn ? new THREE.Quaternion().setFromEuler(turn) : null;
    for (let j = 0; j <= fine; j++) for (let i = 0; i <= wide; i++) {
      const a = (j / fine) * Math.PI, b = (i / wide) * Math.PI * 2;
      v.set(Math.sin(a) * Math.sin(b), Math.cos(a), Math.sin(a) * Math.cos(b)); unit.push(v.clone());
      if (form) form(v);
      v.set(v.x * size[0], v.y * size[1], v.z * size[2]); if (q) v.applyQuaternion(q);
      this.point(c[0] + v.x, c[1] + v.y, c[2] + v.z, shade, skin, arm, bone, bone, 0);
    }
    const row = wide + 1;
    for (let j = 0; j < fine; j++) for (let i = 0; i < wide; i++) for (const t of [[j * row + i, (j + 1) * row + i, j * row + i + 1], [j * row + i + 1, (j + 1) * row + i, (j + 1) * row + i + 1]]) {
      if (keep) { mid.copy(unit[t[0]]).add(unit[t[1]]).add(unit[t[2]]).divideScalar(3); if (!keep(mid)) continue; }
      this.t.push(base + t[0], base + t[1], base + t[2]);
    }
  }

  build(): PersonMesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setIndex(this.t); g.computeVertexNormals();
    // Points in the same place (the seam of a tube, the poles of a ball) share one direction.
    const n = g.getAttribute('normal'), same = new Map<string, number[]>();
    for (let i = 0; i < n.count; i++) { const k = `${this.p[i * 3].toFixed(4)} ${this.p[i * 3 + 1].toFixed(4)} ${this.p[i * 3 + 2].toFixed(4)}`; const l = same.get(k); if (l) l.push(i); else same.set(k, [i]); }
    const v = new THREE.Vector3(), one = new THREE.Vector3();
    for (const l of same.values()) if (l.length > 1) { v.set(0, 0, 0); for (const i of l) v.add(one.fromBufferAttribute(n, i)); v.normalize(); for (const i of l) n.setXYZ(i, v.x, v.y, v.z); }
    return { position: Float32Array.from(this.p), normal: Float32Array.from(n.array), shade: Float32Array.from(this.shade), skin: Uint8Array.from(this.skin), arm: Uint8Array.from(this.arm), bone: Uint8Array.from(this.bone), weight: Float32Array.from(this.weight), index: Uint16Array.from(this.t) };
  }
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Rings along a limb of two bones with a soft bend: `radii` at even steps along both. */
function limb(a: V3, b: V3, c: V3, radii: readonly number[], first: number, second: number, root: number, shade: (t: number) => number): Ring[] {
  const out: Ring[] = [], n = radii.length - 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = t * 2, near = Math.max(0, 1 - Math.abs(x - 1) / 0.36), straight = x < 1 ? lerp3(a, b, x) : lerp3(b, c, x - 1), mid = lerp3(lerp3(a, b, 0.82), lerp3(b, c, 0.18), 0.5), p = lerp3(straight, mid, near * near * 0.6);
    // The root moves with the trunk, the middle with both bones.
    const k = x < 0.22 ? 0.5 * (1 - x / 0.22) : 0, m = Math.min(1, Math.max(0, (x - 0.78) / 0.44));
    out.push({ p, w: radii[i], h: radii[i], shade: shade(t), a: x < 0.22 ? first : first, b: x < 0.22 ? root : second, t: x < 0.22 ? k : m });
  }
  return out;
}

let made: PersonMesh | null = null;
export function personMesh(): PersonMesh {
  if (made) return made;
  const b = new Builder(), S = SHADE;
  // ---- trunk, from the seat to the collar
  const spine = (y: number): number => (y < WAIST_J[1] ? 0.005 + 0.1 * Math.max(0, y) : 0.02 + (y - WAIST_J[1]) * 0.21), trunk: [number, number, number, number][] = [
    [-0.125, 0.085, 0.07, S.trousers], [-0.105, 0.145, 0.108, S.trousers], [-0.05, 0.172, 0.124, S.trousers], [0.02, 0.17, 0.12, S.trousers], [0.075, 0.156, 0.109, S.trousers], [0.092, 0.156, 0.11, S.shoe], [0.118, 0.153, 0.108, S.shoe], [0.13, 0.15, 0.105, S.suit],
    [0.18, 0.15, 0.104, S.suit], [0.25, 0.161, 0.11, S.suit], [0.32, 0.175, 0.116, S.suit], [0.38, 0.186, 0.114, S.suit], [0.425, 0.187, 0.104, S.suit], [0.457, 0.163, 0.09, S.suit], [0.48, 0.105, 0.074, S.suit], [0.497, 0.066, 0.063, S.stripe], [0.51, 0.057, 0.058, S.stripe],
  ];
  b.tube(trunk.map(([y, w, h, shade]) => ({ p: [0, y, spine(y)], w, h, shade, a: B.pelvis, b: B.torso, t: Math.min(1, Math.max(0, (y - 0.05) / 0.17)) })), 18, 0.86, 0, 0);
  for (const s of [0, 1]) {
    const m = (v: V3): V3 => (s ? [-v[0], v[1], v[2]] : v), up = AVATAR_PARTS[B.upperArm[0]], fore = AVATAR_PARTS[B.forearm[0]], thigh = AVATAR_PARTS[B.thigh[0]], shin = AVATAR_PARTS[B.shin[0]];
    // ---- arm: shoulder, elbow, wrist; then the glove
    b.tube(limb(m([0.172, 0.425, 0.075]), m(up.b), m(fore.b), [0.056, 0.062, 0.058, 0.052, 0.048, 0.044, 0.043, 0.045, 0.045, 0.041, 0.036, 0.031, 0.03], B.upperArm[s], B.forearm[s], B.torso, () => S.suit), 11, 1, 0, 1, true);
    const wrist = m(fore.b), ahead = new THREE.Vector3(...wrist).sub(new THREE.Vector3(...m(fore.a))).normalize(), hand = (d: number, x: number, y: number): V3 => [wrist[0] + ahead.x * d + (s ? -x : x), wrist[1] + ahead.y * d + y, wrist[2] + ahead.z * d], turn = new THREE.Euler(Math.asin(-ahead.y), Math.atan2(ahead.x, ahead.z), 0, 'YXZ');
    b.ball(hand(0.012, 0, 0), [0.036, 0.034, 0.03], S.glove, 0, 1, B.forearm[s], turn, 6);
    b.ball(hand(0.06, 0, -0.004), [0.03, 0.041, 0.052], S.glove, 0, 1, B.forearm[s], turn, 8);
    b.ball(hand(0.112, -0.006, -0.012), [0.022, 0.036, 0.034], S.glove, 0, 1, B.forearm[s], turn, 7);
    b.ball(hand(0.056, -0.022, 0.032), [0.014, 0.015, 0.034], S.glove, 0, 1, B.forearm[s], new THREE.Euler(turn.x - 0.5, turn.y + (s ? 0.5 : -0.5), 0, 'YXZ'), 6);
    // ---- leg: hip, knee, ankle; then the shoe
    b.tube(limb(m([0.088, 0.0, 0.03]), m(thigh.b), m([shin.b[0], shin.b[1] + 0.02, shin.b[2]]), [0.09, 0.092, 0.087, 0.08, 0.073, 0.066, 0.063, 0.062, 0.061, 0.056, 0.049, 0.043, 0.041], B.thigh[s], B.shin[s], B.pelvis, () => S.trousers), 13, 1, 0, 0);
    const foot = m(shin.b);
    b.ball([foot[0], foot[1] - 0.012, foot[2] + 0.005], [0.043, 0.05, 0.052], S.shoe, 0, 0, B.shin[s], null, 7);
    b.ball([foot[0], foot[1] - 0.035, foot[2] + 0.07], [0.045, 0.04, 0.115], S.shoe, 0, 0, B.shin[s], new THREE.Euler(0.12, 0, 0), 9, (v) => { if (v.y < -0.35) v.y = -0.35 - (v.y + 0.35) * 0.05; });
  }
  // ---- neck and head
  b.tube([[0.45, 0.054], [0.49, 0.052], [0.53, 0.05], [0.565, 0.052]].map(([y, r]) => ({ p: [0, y, 0.088 + (y - 0.45) * 0.18] as V3, w: r, h: r, shade: 0.93, a: B.head, b: B.torso, t: Math.min(0.75, Math.max(0, (0.53 - y) / 0.08)) })), 12, 1, 1, 0);
  const c: V3 = [0, 0.627, 0.112], size: V3 = [0.079, 0.118, 0.098];
  // Skull to chin: narrower and further forward below, flat at the temples, full at the back.
  const skull = (v: THREE.Vector3): void => { const low = Math.max(0, -v.y), side = 1 - 0.1 * Math.max(0, v.z); v.x *= (1 - 0.34 * low * low) * side; if (v.z > 0) v.z *= 0.93 + 0.12 * low * low; else v.z *= 1.06 - 0.34 * low; };
  b.ball(c, size, 1, 1, 0, B.head, null, 16, skull);
  b.ball(c, [size[0] * 1.075, size[1] * 1.06, size[2] * 1.07], S.hair, 1, 0, B.head, null, 18, skull, (v) => v.y > (v.z > 0.25 ? 0.42 + 0.12 * Math.cos(v.x * 5) : v.z > -0.12 ? 0.42 - (0.25 - v.z) * 1.5 : -0.3));
  b.ball([0, 0.612, 0.207], [0.012, 0.02, 0.019], 0.94, 1, 0, B.head, new THREE.Euler(-0.25, 0, 0), 7);
  b.ball([0, 0.571, 0.196], [0.019, 0.0065, 0.008], 0.42, 1, 0, B.head, null, 6);
  for (const s of [-1, 1]) {
    b.ball([s * 0.079, 0.618, 0.105], [0.009, 0.026, 0.017], EAR, 1, 0, B.head, null, 6);
    b.ball([s * 0.031, 0.637, 0.1925], [0.0095, 0.0115, 0.008], S.eye, 1, 0, B.head, null, 7);
    b.ball([s * 0.032, 0.6585, 0.1935], [0.0175, 0.0038, 0.007], S.hair, 1, 0, B.head, new THREE.Euler(0, s * 0.25, s * -0.12), 5);
  }
  return (made = b.build());
}

/** The triangles `keep` wants (asked with a point's number) as a geometry of its own, moved by `offset`; `lit`: the shade of a fixed light painted in (for passes without lights). */
export function personPart(keep: (i: number, m: PersonMesh) => boolean, offset: V3 = [0, 0, 0], lit: THREE.Vector3 | null = null): THREE.BufferGeometry {
  const m = personMesh(), map = new Map<number, number>(), p: number[] = [], n: number[] = [], c: number[] = [], t: number[] = [], from: number[] = [];
  for (let i = 0; i < m.index.length; i += 3) {
    if (!keep(m.index[i], m)) continue;
    for (let k = 0; k < 3; k++) {
      const v = m.index[i + k]; let to = map.get(v);
      if (to === undefined) {
        map.set(v, (to = map.size));
        from.push(v);
        const nx = m.normal[v * 3], ny = m.normal[v * 3 + 1], nz = m.normal[v * 3 + 2], s = m.shade[v] * (lit ? 0.62 + 0.38 * Math.max(0, nx * lit.x + ny * lit.y + nz * lit.z) : 1);
        p.push(m.position[v * 3] - offset[0], m.position[v * 3 + 1] - offset[1], m.position[v * 3 + 2] - offset[2]); n.push(nx, ny, nz); c.push(s, s, s);
      }
      t.push(to);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(t);
  return g.setAttribute('flesh', fleshOf(from.length, (i) => thinOf(m, from[i]), from.flatMap((v) => Array.from(m.position.subarray(v * 3, v * 3 + 3)))));
}

/** The whole body for a skeleton of the eleven parts (bone i: AVATAR_PARTS[i]); its colours are painted by paintPerson. */
export function skinnedPerson(): THREE.BufferGeometry {
  const m = personMesh(), n = m.shade.length, g = new THREE.BufferGeometry(), bones = new Uint8Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { bones[i * 4] = m.bone[i * 2]; bones[i * 4 + 1] = m.bone[i * 2 + 1]; weights[i * 4] = m.weight[i * 2]; weights[i * 4 + 1] = m.weight[i * 2 + 1]; }
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(bones, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g.setAttribute('flesh', fleshOf(n, (i) => thinOf(m, i), m.position));
}

/** Suit and skin colour of one body made with skinnedPerson. */
export function paintPerson(g: THREE.BufferGeometry, suit: THREE.Color, skin: THREE.Color): void {
  const m = personMesh(), c = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < m.shade.length; i++) { const k = m.skin[i] ? skin : suit, s = m.shade[i]; c.setXYZ(i, k.r * s, k.g * s, k.b * s); }
  c.needsUpdate = true;
}

/** Where the head turns, for its own mesh. */
export const HEAD_PIVOT: V3 = NECK_J;
