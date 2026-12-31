// How a car's model is stored (written by tools/models/bakeCar.mjs with mesh.mjs, read by playerModels.ts).

/**
 * One mesh. `v` points, `c` corners; `u`: unit of the places in 1/10 mm, `r`: steps of a normal. p: places, n: normals (on an
 * unfolded octahedron), m: material per point, a: how much sky it sees (0..31), t: corners. How each is written: mesh.mjs, pack.
 */
export interface PackedMesh { v: number; c: number; u: number; r: number; p: string; n: string; m: string; a: string; t: string; /** Places on the car's pictures (skins/), in 1/16384 of a sheet. */ s?: string; /** Corners need three bytes each. */ w?: number }
/** What a level of detail is made of; null: nothing at this level. */
export interface CarParts {
  body: PackedMesh | null; glass: PackedMesh | null;
  /** Around its middle, outside toward +X, radius 1, half its width 0.3; without the tyre (tyres.ts). */
  wheel: PackedMesh | null;
  /** The inside, the steering wheel apart (radius 1, facing -Z), and roof and pillars seen from inside. */
  cabin: PackedMesh | null; steering: PackedMesh | null; shell: PackedMesh | null;
}
/** What a material looks like. `surface`: clear coat, headlamp, tail lamp, share of the car's own colour. */
export interface Look {
  color: number; surface: readonly number[]; metal: number; rough: number;
  /** What lies on it of the car's pictures (tools/models/sheets.mjs, markOf): which, which weave, over the colour or not, how often the weave repeats, how strong it is, the relief, and whether what is clear in it is a hole (1; 2: a net). */
  mark?: readonly number[];
  /** Its picture as one colour, for where that is not drawn (a rim that turns too fast for the eye). */
  tone?: number;
  /** On a wheel: it does not turn with it. */
  still?: boolean;
}
export interface Box { lo: readonly number[]; hi: readonly number[] }
/** What everybody has at once of a car: the levels for Low and for far away. The others: <id>Mid.ts and <id>Fine.ts. */
export interface CarPack {
  /** Materials of its own: numbers from OWN_LOOKS on. */
  looks: readonly Look[];
  /** The pictures it has, if any (skins/). */
  pictures?: { livery: boolean; sheets: number; bumps: readonly boolean[]; weaves: number };
  /** Radius of the rim as a share of the tyre's. */
  rim: number;
  /** Its wheels have the tyres of the model, not the game's: from the rim out, the colour of the whole ring from this share of the radius on, as it looks when it turns quickly. With `out`, how far
   * out its wall is there (half its width is 0.3), the tyre at speed is turned from these rings, quite round, instead of cut out of the model's. */
  tyre?: readonly (readonly [from: number, color: number, out?: number])[];
  /** How much of each ring of the rim its spokes cover, from the hub outwards, 0..1: for the wheel at speed (temp/tools/cars/spokes.mjs measures it). Without it, it is guessed from the triangles. */
  spokes?: readonly number[];
  /** The steering wheel: middle of the rim, how far it leans back, its radius. */
  steering: { at: readonly number[]; tilt: number; radius: number };
  /** The boxes round the left headlamp and the left tail lamp. */
  lamps: { head: Box; tail: Box };
  low: CarParts;
  far: CarParts;
}
export const OWN_LOOKS = 32;

export interface Raw { p: Float32Array; n: Int8Array; m: Uint8Array; a: Uint8Array; t: Uint16Array | Uint32Array; /** Places on the car's pictures, two for each point. */ s?: Float32Array }

function bytes(b64: string): Uint8Array {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
/** Per point `of` numbers, each stored as the step from the point before. */
function steps(b64: string, n: number, of: number): Int32Array {
  const b = bytes(b64), all = n * of, out = new Int32Array(all);
  for (let k = 0; k < of; k++) {
    let at = 0;
    for (let i = 0; i < n; i++) { const j = k * n + i, z = b[j] | (b[all + j] << 8); at += (z >>> 1) ^ -(z & 1); out[i * of + k] = at; }
  }
  return out;
}
export function unpackMesh(q: PackedMesh): Raw {
  const p = Float32Array.from(steps(q.p, q.v, 3), (x) => (x * q.u) / 10000), f = steps(q.n, q.v, 2), n = new Int8Array(q.v * 3);
  for (let i = 0; i < q.v; i++) {
    let x = f[i * 2] / q.r, y = f[i * 2 + 1] / q.r; const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const h = x; x = (1 - Math.abs(y)) * (x < 0 ? -1 : 1); y = (1 - Math.abs(h)) * (y < 0 ? -1 : 1); }
    const l = 127 / Math.hypot(x, y, z);
    n[i * 3] = Math.round(x * l); n[i * 3 + 1] = Math.round(y * l); n[i * 3 + 2] = Math.round(z * l);
  }
  const b = bytes(q.t), c = q.c, t = q.v > 65535 ? new Uint32Array(c) : new Uint16Array(c); let next = 0;
  for (let i = 0; i < c; i++) { const d = b[i] | (b[c + i] << 8) | (q.w ? b[2 * c + i] << 16 : 0); t[i] = next - d; if (d === 0) next++; }
  return { p, n, m: bytes(q.m), a: Uint8Array.from(steps(q.a, q.v, 1), (x) => Math.round((x * 255) / 31)), t, ...(q.s ? { s: Float32Array.from(steps(q.s, q.v, 2), (x) => x / 16384) } : {}) };
}
