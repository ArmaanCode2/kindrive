// What a police car is painted with: dark ends, white doors, a band in the player's own colour all round, lettering on both
// sides, bonnet and boot, and big numbers for the roof. Worked out in code, for each of the three cars from its own bodywork
// (bodyMap.ts): between the wheels, under the windows, wherever a word fits. Nobody's real police wears it. Layout and use: policeGlsl.ts.
import * as THREE from 'three';
import { CAR_IDS, type CarId } from '../vehicle/cars';
import { bodyMap, OTHER, PAINT, type BodyMap, type Side } from './bodyMap';
import { heroBody } from './heroCars';
import { LIVERY } from './policeGlsl';

type P2 = readonly [number, number];
export type Maps = Record<Side, BodyMap>;
const SIDES: readonly Side[] = ['left', 'top', 'front', 'rear'];
export function mapsOf(id: CarId): Maps {
  const { body, glass } = heroBody(id, 1);
  return Object.fromEntries(SIDES.map((s) => [s, bodyMap(body, glass, s)])) as Maps;
}

/** What is at a place of a map; its height out of the picture there (NaN: nothing). */
const cell = (m: BodyMap, u: number, v: number): number => { const x = Math.round((u - m.u0) / m.step), y = Math.round((v - m.v0) / m.step); return x < 0 || y < 0 || x >= m.nu || y >= m.nv ? -1 : y * m.nu + x; };
export const whatAt = (m: BodyMap, u: number, v: number): number => { const i = cell(m, u, v); return i < 0 ? 0 : m.what[i]; };
export const outAt = (m: BodyMap, u: number, v: number): number => { const i = cell(m, u, v); return i < 0 ? Number.NaN : m.out[i]; };

/** A word on the car: its middle and height, on which picture. `clear`: all of it lies on paint. */
export interface Word { side: Side; u: number; v: number; high: number; clear: boolean }
/** Where things go on one car, metres. */
export interface Places {
  /** The doors: from the rear wheel to the front one, lower edge of the paint, and the windows' lower edge. */
  rear: number; front: number; low: number; belt: number;
  side: Word; bonnet: Word; boot: Word;
}

/**
 * The biggest place for a word `wide` times as long as it is high, no higher than `most`, inside a window of the picture;
 * nearest to (u, v). `turned`: it runs along v (words across bonnet and boot, seen from above). `any`: not on paint alone, but not on
 * glass either: then it gets a sheet of its own (policeKit.ts). Gaps between two panels may cross it.
 */
function fit(m: BodyMap, from: P2, to: P2, wide: number, most: number, u: number, v: number, turned = false, any = false): Word {
  const sum = new Int32Array((m.nu + 1) * (m.nv + 1)), w = m.nu + 1;
  for (let y = 0; y < m.nv; y++) for (let x = 0, row = 0; x < m.nu; x++) { const k = m.what[y * m.nu + x]; row += k === PAINT || (any && k === OTHER) ? 0 : 1; sum[(y + 1) * w + x + 1] = sum[y * w + x + 1] + row; }
  const [x0, y0] = [Math.max(0, Math.ceil((from[0] - m.u0) / m.step)), Math.max(0, Math.ceil((from[1] - m.v0) / m.step))], [x1, y1] = [Math.min(m.nu, Math.floor((to[0] - m.u0) / m.step)), Math.min(m.nv, Math.floor((to[1] - m.v0) / m.step))];
  for (let high = most; high > 0.07; high -= 0.01) {
    const a = Math.round((turned ? high : high * wide) / m.step), b = Math.round((turned ? high * wide : high) / m.step); let best = Number.POSITIVE_INFINITY, at: P2 | null = null;
    for (let y = y0; y + b <= y1; y++) for (let x = x0; x + a <= x1; x++) {
      if (sum[(y + b) * w + x + a] - sum[y * w + x + a] - sum[(y + b) * w + x] + sum[y * w + x] > a * b * 0.03) continue;
      const mu = m.u0 + (x + a / 2) * m.step, mv = m.v0 + (y + b / 2) * m.step, off = Math.hypot(mu - u, mv - v);
      if (off < best) { best = off; at = [mu, mv]; }
    }
    if (at) return { side: m.side, u: at[0], v: at[1], high, clear: !any };
  }
  return { side: m.side, u, v, high: 0, clear: false };
}

/** Length of the word POLICE for one of height. */
export const WORD = 'POLICE';
export function wordLength(word: string): number { let n = -GAP; for (const c of word) n += (LETTERS[c]?.w ?? 0.4) + GAP; return n; }

export function placesOf(m: Maps): Places {
  const at = (z: number): number => whatAt(m.left, z, 0.55);
  const run = (dir: 1 | -1): number => { let z = 0, miss = 0; while (Math.abs(z) < 2 && miss < 0.1) { z += dir * 0.02; miss = at(z) === PAINT ? 0 : miss + 0.02; } return z - dir * miss; };
  const front = run(1), rear = run(-1);
  let low = 0.5, belt = 0.6; while (low > 0.1 && whatAt(m.left, 0, low - 0.02) === PAINT) low -= 0.02; while (belt < 1.2 && whatAt(m.left, 0, belt + 0.02) === PAINT) belt += 0.02;
  const wide = wordLength(WORD), lean = LEAN;
  // Between the slanting ends of the white, over the band.
  const side = fit(m.left, [rear + 0.12 - lean * (BAND[1] + 0.05 - 0.5), BAND[1] + 0.03], [front - 0.08 - lean * (belt - 0.5), belt - 0.02], wide, 0.3, (front + rear) / 2, (BAND[1] + belt) / 2);
  // Ahead of the windscreen and behind the cabin: in the middle, or not at all.
  const middle = (map: BodyMap, from: number, to: number, most: number): Word => { const x = (wide * most) / 2 + 0.03; const on = fit(map, [from, -x], [to, x], wide, most, (from + to) / 2, 0, true); return on.high >= 0.75 * most ? on : [on, fit(map, [from, -x], [to, x], wide, most, (from + to) / 2, 0, true, true)].reduce((a, b) => (b.high > a.high * 1.2 ? b : a)); };
  const bonnet = middle(m.top, 1.1, 2.15, 0.2), deck = middle(m.top, -2.2, -1.1, 0.2), back = fit(m.rear, [-0.95, 0.5], [0.95, 1.1], wide, 0.17, 0, 0.9);
  if (Math.abs(back.u) > 0.03) back.high = 0;
  return { rear, front, low, belt, side, bonnet, boot: back.high >= deck.high * 0.7 ? back : deck };
}

/** The band in the player's colour, metres over the road; how far things lean back for each metre they rise. */
const BAND: P2 = [0.39, 0.5];
const LEAN = 0.42;

// ---------------------------------------------------------------- shapes, as distances to their edges

/** Letters and numbers one high, as lines through their middle. */
const T = 0.21, A = T / 2, GAP = 0.17;
interface Glyph { w: number; lines: readonly (readonly P2[])[] }
const W = 0.74, B = W - A, H = 1 - A, C = 0.17, M = 0.47;
const LETTERS: Record<string, Glyph> = {
  P: { w: W, lines: [[[A, 0], [A, 1]], [[A, H], [B - C, H], [B, H - C], [B, M + C], [B - C, M], [A, M]]] },
  O: { w: W, lines: [[[A, 0.5], [A, H - C], [A + C, H], [B - C, H], [B, H - C], [B, A + C], [B - C, A], [A + C, A], [A, A + C], [A, 0.52]]] },
  L: { w: 0.62, lines: [[[A, 1], [A, 0]], [[0, A], [0.62, A]]] },
  I: { w: T, lines: [[[A, 0], [A, 1]]] },
  C: { w: W, lines: [[[B, 0.66], [B, H - C], [B - C, H], [A + C, H], [A, H - C], [A, A + C], [A + C, A], [B - C, A], [B, A + C], [B, 0.34]]] },
  E: { w: 0.64, lines: [[[A, 0], [A, 1]], [[0, H], [0.64, H]], [[0, 0.5], [0.58, 0.5]], [[0, A], [0.64, A]]] },
  1: { w: 0.5, lines: [[[0.36, 0], [0.36, 1]], [[0.36, H - 0.02], [0.06, 0.72]]] },
  2: { w: W, lines: [[[A, 0.68], [A, H - C], [A + C, H], [B - C, H], [B, H - C], [B, 0.6], [A, 0.2]], [[A, 0.24], [A, 0]], [[0, A], [W, A]]] },
  3: { w: W, lines: [[[A, 0.74], [A, H - C], [A + C, H], [B - C, H], [B, H - C], [B, 0.5 + C], [B - C, 0.5], [B, 0.5 - C], [B, A + C], [B - C, A], [A + C, A], [A, A + C], [A, 0.26]], [[0.28, 0.5], [B - 0.1, 0.5]]] },
  4: { w: W, lines: [[[0.52, 0], [0.52, 1]], [[0.5, H], [A - 0.02, 0.34]], [[0, 0.3], [W, 0.3]]] },
  5: { w: W, lines: [[[W, H], [0, H]], [[A, 1], [A, 0.45]], [[A, 0.56], [B - C, 0.56], [B, 0.56 - C], [B, A + C], [B - C, A], [A + C, A], [A, A + C], [A, 0.28]]] },
  6: { w: W, lines: [[[B, 0.74], [B, H - C], [B - C, H], [A + C, H], [A, H - C], [A, A + C], [A + C, A], [B - C, A], [B, A + C], [B, 0.55 - C], [B - C, 0.55], [A, 0.55]]] },
  7: { w: W, lines: [[[0, H], [W, H]], [[B - 0.02, 1], [B - 0.02, 0.8], [0.26, 0]]] },
  8: { w: W, lines: [[[B - C, 0.52], [B, 0.52 + C], [B, H - C], [B - C, H], [A + C, H], [A, H - C], [A, 0.52 + C], [A + C, 0.52], [B - C, 0.52], [B, 0.52 - C], [B, A + C], [B - C, A], [A + C, A], [A, A + C], [A, 0.52 - C], [A + C, 0.52]]] },
};

/** The picture while it is made: how far inside the white, and inside the player's colour, each place is, metres. */
class Sheet {
  readonly w = Math.round(LIVERY.column * 3 * LIVERY.perMetre); readonly h = Math.round(LIVERY.height * LIVERY.perMetre);
  readonly white = new Float32Array(this.w * this.h).fill(-1); readonly own = new Float32Array(this.w * this.h).fill(-1);

  /** Each place of a rectangle anew. */
  fill(x: number, y: number, w: number, h: number, at: (x: number, y: number, i: number) => void): void {
    const k = LIVERY.perMetre;
    for (let j = Math.max(0, Math.floor(y * k)); j < Math.min(this.h, Math.ceil((y + h) * k)); j++) for (let i = Math.max(0, Math.floor(x * k)); i < Math.min(this.w, Math.ceil((x + w) * k)); i++) at((i + 0.5) / k - x, (j + 0.5) / k - y, j * this.w + i);
  }
  /** A face with straight sides that bulges everywhere, in or out of `to`; `grow`: that much bigger. */
  piece(points: readonly P2[], to: Float32Array, cutOut = false, grow = 0): void {
    const reach = grow + 2 * LIVERY.ramp, xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), x = Math.min(...xs) - reach, y = Math.min(...ys) - reach, mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
    const sides = points.map((a, i) => { const b = points[(i + 1) % points.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = (b[1] - a[1]) / l, ny = (a[0] - b[0]) / l; if ((mx - a[0]) * nx + (my - a[1]) * ny < 0) { nx = -nx; ny = -ny; } return [nx, ny, -(a[0] * nx + a[1] * ny)]; });
    this.fill(x, y, Math.max(...xs) + reach - x, Math.max(...ys) + reach - y, (px, py, i) => {
      let d = Number.POSITIVE_INFINITY; for (const s of sides) d = Math.min(d, (px + x) * s[0] + (py + y) * s[1] + s[2]);
      d += grow; to[i] = cutOut ? Math.min(to[i], -d) : Math.max(to[i], d);
    });
  }
  /** A word, its middle at (x, y); `right` and `up`: the ways it runs on the picture. */
  word(text: string, x: number, y: number, high: number, right: P2, up: P2, to: Float32Array, cutOut = false, grow = 0): void {
    let at = -wordLength(text) / 2; const put = (u: number, v: number): P2 => [x + (right[0] * u + up[0] * v) * high, y + (right[1] * u + up[1] * v) * high];
    for (const c of text) {
      const g = LETTERS[c]; if (!g) { at += 0.4 + GAP; continue; }
      for (const line of g.lines) for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l;
        // As far past a bend as its outer corner is.
        const over = (p?: P2, q?: P2): number => { if (!p || !q) return 0; const m = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(1, Math.max(-1, ((q[0] - p[0]) * dx + (q[1] - p[1]) * dy) / m)); return A * Math.tan(Math.acos(k) / 2); };
        const s = Math.min(A, over(line[i - 1], a)), e = Math.min(A, over(b, line[i + 2])), q = (t: number, n: number): P2 => put(at + a[0] + dx * t - dy * n, a[1] - 0.5 + dy * t + dx * n);
        this.piece([q(-s, A), q(l + e, A), q(l + e, -A), q(-s, -A)], to, cutOut, grow);
      }
      at += g.w + GAP;
    }
  }
  pixels(): Uint8Array {
    const px = new Uint8Array(this.w * this.h * 2), of = (d: number): number => Math.round(255 * Math.min(1, Math.max(0, 0.5 + (0.5 * d) / LIVERY.ramp)));
    for (let i = 0; i < this.white.length; i++) { px[i * 2] = of(this.white[i]); px[i * 2 + 1] = of(this.own[i]); }
    return px;
  }
}

/** The picture of all three cars. `cars`: maps and places in the order of CAR_IDS. */
export function drawLivery(cars: readonly { maps: Maps; places: Places }[]): { pixels: Uint8Array; width: number; height: number } {
  const s = new Sheet(), L = LIVERY, cos = 1 / Math.hypot(1, LEAN);
  cars.forEach(({ maps, places: p }, car) => {
    const x = car * L.column, lineAt = (z0: number, z: number, y: number): number => (z0 - LEAN * (y - 0.5) - z) * cos; // behind a line that leans back: more than 0
    const front = p.front - 0.06, rear = p.rear + 0.05;
    /** The whole pattern as a function of the place alone, whatever the picture is seen from: so nothing breaks where bonnet or roof turns into the side. */
    const paint = (z: number, y: number, i: number): void => {
      const band = Math.min(y - BAND[0], BAND[1] - y), sash = Math.min(lineAt(rear - 0.05, z, y), -lineAt(rear - 0.2, z, y)), own = Math.max(band, sash);
      s.own[i] = own; s.white[i] = Math.min(lineAt(front, z, y), -lineAt(rear, z, y), -own - 0.02);
    };
    for (const v of [L.left, L.right]) s.fill(x, v, L.long, L.tall, (a, y, i) => paint(a - L.z0, y, i));
    const deep = (m: BodyMap, u: number, v: number, none: number): number => { for (const d of [0, 0.03, -0.03, 0.06, -0.06, 0.1, -0.1]) for (const e of [0, 0.04, -0.04]) { const o = outAt(m, u + d, v + e); if (!Number.isNaN(o)) return o; } return none; };
    s.fill(x, L.top, L.long, L.wide, (a, b, i) => { const z = a - L.z0; paint(z, deep(maps.top, b - L.x0, z, 0.8), i); });
    for (const [u, m, none] of [[0, maps.front, 2.1], [L.rear, maps.rear, -2.1]] as const) s.fill(x + u, L.ends, L.wide, L.tall, (a, y, i) => paint(deep(m, a - L.x0, y, none), y, i));
    // The words. From the side the nose is on the left of one side and on the right of the other.
    const w = p.side; for (const [v, dir] of [[L.left, -1], [L.right, 1]] as const) s.word(WORD, x + w.u + L.z0, v + w.v, w.high, [dir, 0], [0, 1], s.white, true);
    // (Seen from above, u runs across the car; on the picture it runs along it.)
    if (p.bonnet.high) s.word(WORD, x + p.bonnet.u + L.z0, L.top + p.bonnet.v + L.x0, p.bonnet.high, [0, 1], [-1, 0], s.white);
    if (p.boot.high && p.boot.side === 'top') s.word(WORD, x + p.boot.u + L.z0, L.top + p.boot.v + L.x0, p.boot.high, [0, -1], [1, 0], s.white);
    else if (p.boot.high) s.word(WORD, x + L.rear + p.boot.u + L.x0, L.ends + p.boot.v, p.boot.high, [-1, 0], [0, 1], s.white);
  });
  // Numbers: white with a dark line round them, on the player's colour.
  for (let n = 0; n < 8; n++) {
    const x = (n + 0.5) * L.digit, y = L.digits + L.digit / 2;
    s.fill(n * L.digit, L.digits - 0.02, L.digit, L.digit, (_a, _b, i) => { s.own[i] = 1; });
    s.word(String(n + 1), x, y, 0.4, [1, 0], [0, 1], s.white); s.word(String(n + 1), x, y, 0.4, [1, 0], [0, 1], s.own, true, 0.026);
  }
  return { pixels: s.pixels(), width: s.w, height: s.h };
}

/** The same as a picture for the graphics card. */
export function liveryTexture(cars: readonly { maps: Maps; places: Places }[]): THREE.DataTexture {
  const { pixels, width, height } = drawLivery(cars), t = new THREE.DataTexture(pixels, width, height, THREE.RGFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** Every car with its maps and places, in the order of CAR_IDS. */
export const policeBodies = (): { maps: Maps; places: Places }[] => CAR_IDS.map((id) => { const maps = mapsOf(id); return { maps, places: placesOf(maps) }; });
