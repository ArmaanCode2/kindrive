// What a police car is painted with: dark ends, white doors, a band in the player's own colour all round, lettering on both
// sides, bonnet and boot, and big numbers for the roof. Worked out in code, for each car from its own bodywork
// (bodyMap.ts): between the wheels, under the windows, wherever a word fits. Nobody's real police wears it. Layout and use: policeGlsl.ts.
import * as THREE from 'three';
import type { CarId } from '../vehicle/cars';
import { bodyMap, OTHER, PAINT, type BodyMap, type Side } from './bodyMap';
import { playerCar } from './playerModels';
import { LIVERY, LIVERY_HIGH, LIVERY_WIDE } from './policeGlsl';

type P2 = readonly [number, number];
export type Maps = Record<Side, BodyMap>;
export const SIDES: readonly Side[] = ['left', 'top', 'front', 'rear'];
/** A car from one side: some milliseconds. */
export function mapOf(id: CarId, side: Side): BodyMap {
  const { body, glass } = playerCar(id);
  return bodyMap(body, glass, side);
}

/** What is at a place of a map; its height out of the picture there (NaN: nothing). */
const cell = (m: BodyMap, u: number, v: number): number => { const x = Math.round((u - m.u0) / m.step), y = Math.round((v - m.v0) / m.step); return x < 0 || y < 0 || x >= m.nu || y >= m.nv ? -1 : y * m.nu + x; };
export const whatAt = (m: BodyMap, u: number, v: number): number => { const i = cell(m, u, v); return i < 0 ? 0 : m.what[i]; };
export const outAt = (m: BodyMap, u: number, v: number): number => { const i = cell(m, u, v); return i < 0 ? Number.NaN : m.out[i]; };

/** The bodywork of a map without its gaps, a little smoothed, anywhere between its places. `none`: where there is no car. */
function smoothed(m: BodyMap, none: number): (u: number, v: number) => number {
  const { nu, nv } = m; let h = m.out.slice();
  for (let pass = 0; pass < 7; pass++) {
    const s = h.slice();
    for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) {
      const i = y * nu + x; if (pass < 5 && !Number.isNaN(h[i])) continue; // (first the gaps are closed from their rims, then all of it is smoothed)
      let sum = 0, n = 0; for (let e = -1; e <= 1; e++) for (let f = -1; f <= 1; f++) { const X = x + e, Y = y + f; if (X < 0 || Y < 0 || X >= nu || Y >= nv) continue; const o = h[Y * nu + X]; if (!Number.isNaN(o)) { sum += o; n++; } }
      if (n > 0) s[i] = sum / n;
    }
    h = s;
  }
  const at = (x: number, y: number): number => { const o = h[Math.min(nv - 1, Math.max(0, y)) * nu + Math.min(nu - 1, Math.max(0, x))]; return Number.isNaN(o) ? none : o; };
  return (u, v) => { const x = (u - m.u0) / m.step, y = (v - m.v0) / m.step, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; };
}

/** A word on the car: its middle and height, on which map. `sheet`: it is not painted on but lies on a sheet over the bodywork (policeKit.ts). */
export interface Word { side: Side; u: number; v: number; high: number; sheet: boolean; /** On a flat bonnet: its letters are drawn out along the car so many times, as on a road, or nobody ahead could read them. */ long?: number }
/** Where things go on one car, metres. */
export interface Places {
  /** Fog lamps that would shine white beside the flashing ones: a plate is bolted on before them, its middle at this height. */
  shield?: number;
  /** Where a bonnet is so flat that from low down nobody reads what is on it: the word again, on a board on the push bar, its middle at this height. */
  board?: number;
  /** The push bar stands this much further ahead: the lip under the nose reaches further than the nose. */
  ahead?: number;
  /** On doors so low that the word finds no room over the band, the band lies this much lower. */
  drop?: number;
  /** The number lies this far behind the light bar (left out: 0.5): a short roof ends in a step. */
  number?: number;
  /** Painted blades beside the mouth, from so far ahead on at a height of 25 cm, and further up a little further ahead: there is no band on them (it would look like a lamp). */
  blades?: number;
  /** The doors: from the rear wheel to the front one, lower edge of the paint, and the windows' lower edge. */
  rear: number; front: number; low: number; belt: number;
  side: Word; bonnet: Word; boot: Word;
  /** A car as small as the Nano: its sills are seen from above and the lips of its bumpers from behind, where the maps of a car see something else (`Livery.add`). */
  small: boolean;
}
/** Places set by hand, for a car whose shape the rules in `found` do not fit. The Wrangler: its doors have hinges outside, its bonnet is flat, and what one sees of it from behind is the cover of the spare wheel, over the number plate. The Ferrari: only the front half of its doors is even, behind that they go in like a wave; and further ahead on its bonnet the push bar would hide the word. */
const BY_HAND: Partial<Record<CarId, Partial<Places>>> = {
  wrangler: { side: { side: 'left', u: -0.135, v: 0.905, high: 0.205, sheet: false }, bonnet: { side: 'top', u: 0, v: 1.4975, high: 0.21, sheet: false, long: 2.36 }, boot: { side: 'rear', u: 0, v: 1.135, high: 0.105, sheet: false }, shield: 0.62, board: 0.755 },
  ferrari: { side: { side: 'left', u: 0.245, v: 0.578, high: 0.21, sheet: false }, bonnet: { side: 'top', u: 0.01, v: 1.62, high: 0.17, sheet: false }, drop: 0.06, number: 0.33, blades: 1.722 },
  m4: { ahead: 0.02 },
  amg: { number: 0.5 }, // (its roof is rounder at High than on the map it is measured on)
};
/** Where things go on this car: found on its bodywork, or set by hand. */
export const placesOf = (m: Maps, id: CarId): Places => ({ ...found(m), ...BY_HAND[id] });

/**
 * The biggest place for a word `wide` times as long as it is high, no higher than `most`, inside a window of the map; nearest to
 * (u, v), and nowhere where the body turns away. `any`: not on paint alone, but not on glass either: then it gets a sheet of its
 * own (policeKit.ts). `gaps`: this share of the place may be something else, as where two panels meet. `swing`: at
 * most so far beside u.
 */
function fit(m: BodyMap, from: P2, to: P2, wide: number, most: number, u: number, v: number, any = false, gaps = 0.015, swing = 9, slope = STEEP): Word {
  const sum = new Int32Array((m.nu + 1) * (m.nv + 1)), w = m.nu + 1, o = m.out, smooth = !any && swing < 1, bent = (i: number, d: number): boolean => Math.abs(o[i + d] + o[i - d] - 2 * o[i]) > KINK * (Math.hypot(1, slope) / Math.hypot(1, STEEP));
  for (let y = 0; y < m.nv; y++) for (let x = 0, row = 0; x < m.nu; x++) { const i = y * m.nu + x, k = m.what[i], steep = Math.abs(m.out[i + 1] - m.out[i]) > slope * m.step || Math.abs(m.out[i + m.nu] - m.out[i]) > slope * m.step; row += (k === PAINT || (any && k === OTHER)) && !steep && !(smooth && (bent(i, 2) || bent(i, 2 * m.nu))) ? 0 : 1; sum[(y + 1) * w + x + 1] = sum[y * w + x + 1] + row; }
  const [x0, y0] = [Math.max(0, Math.ceil((from[0] - m.u0) / m.step)), Math.max(0, Math.ceil((from[1] - m.v0) / m.step))], [x1, y1] = [Math.min(m.nu, Math.floor((to[0] - m.u0) / m.step)), Math.min(m.nv, Math.floor((to[1] - m.v0) / m.step))];
  for (let high = most; high > 0.07; high -= 0.01) {
    const a = Math.round((high * wide) / m.step), b = Math.round(high / m.step); let best = Number.POSITIVE_INFINITY, at: P2 | null = null;
    for (let y = y0; y + b <= y1; y++) for (let x = x0; x + a <= x1; x++) {
      if (sum[(y + b) * w + x + a] - sum[y * w + x + a] - sum[(y + b) * w + x] + sum[y * w + x] > a * b * gaps) continue;
      const mu = m.u0 + (x + a / 2) * m.step, mv = m.v0 + (y + b / 2) * m.step, off = Math.hypot(mu - u, mv - v);
      if (off < best && Math.abs(mu - u) <= swing) { best = off; at = [mu, mv]; }
    }
    if (at) return { side: m.side, u: at[0], v: at[1], high, sheet: any };
  }
  return { side: m.side, u, v, high: 0, sheet: false };
}

/** Length of the word POLICE for one of height. */
export const WORD = 'POLICE';
export function wordLength(word: string): number { let n = -GAP; for (const c of word) n += (LETTERS[c]?.w ?? 0.4) + GAP; return n; }

function found(m: Maps): Places {
  const run = (dir: 1 | -1, y: number): number => { let z = 0, miss = 0; while (Math.abs(z) < 2 && miss < 0.1) { z += dir * 0.02; miss = whatAt(m.left, z, y) === PAINT ? 0 : miss + 0.02; } return z - dir * miss; };
  // From wheel to wheel, over the middle of most of them. The arches of a car with small wheels end below that, and it would run on to the ends of the car: there it is taken lower down.
  // (And where wide black arches leave little paint between the wheels, it is measured above them.)
  const ahead = run(1, 0.55), behind = -run(-1, 0.55), small = Math.min(ahead, behind) > END, height = small ? 0.44 : ahead + behind < 1.3 ? 0.88 : 0.55, front = run(1, height), rear = run(-1, height);
  let low = 0.5, belt = 0.6; while (low > 0.1 && whatAt(m.left, 0, low - 0.02) === PAINT) low -= 0.02; while (belt < 1.2 && whatAt(m.left, 0, belt + 0.02) === PAINT) belt += 0.02;
  const wide = wordLength(WORD), lean = LEAN;
  // Between the slanting ends of the white, over the band. (The doors of a small car are so short that the word would run into a handle: there it is a little smaller and stays below them.)
  const side = fit(m.left, [rear + 0.12 - lean * (BAND[1] + 0.05 - 0.5), BAND[1] + 0.03], [front - 0.08 - lean * (belt - 0.5), belt - 0.02], wide, small ? 0.27 : 0.3, (front + rear) / 2, small ? BAND[1] + 0.17 : (BAND[1] + belt) / 2, false, 0.04);
  // Ahead of the windscreen and behind the cabin, seen from above (across the car, and along it): in the middle, or not at all.
  const middle = (from: number, to: number, most: number): Word => {
    const x = (wide * most) / 2 + 0.03, on = fit(m.top, [-x, from], [x, to], wide, most, 0, (from + to) / 2, false, 0.001, MIDDLE);
    if (on.high >= 0.7 * most) return on;
    const over = fit(m.top, [-x, from], [x, to], wide, most, 0, (from + to) / 2, true, 0.03, MIDDLE); return over.high > on.high * 1.2 ? over : on;
  };
  // (A short car has a bonnet as steep as a windscreen: there the word is read from ahead, over the push bar.)
  const hood = middle(1.1, 2.15, 0.25), bonnet = hood.high > 0 ? hood : fit(m.front, [-0.6, 0.8], [0.6, belt + 0.12], wide, 0.2, 0, belt - 0.06, false, 0.001, MIDDLE, STEEPER), deck = middle(-2.2, -1.1, 0.2), back = fit(m.rear, [-0.95, 0.5], [0.95, 1.1], wide, 0.145, 0, 0.92, false, 0.001, MIDDLE); // (not over the badge)
  deck.sheet = true; // (there can be a second deck under a wing: from above both would wear it)
  return { rear, front, low, belt, side, bonnet, boot: back.high >= 0.13 ? back : deck, small };
}

/** The band in the player's colour, metres over the road; how far things lean back for each metre they rise. */
const BAND: P2 = [0.39, 0.5];
const LEAN = 0.42;
/** Steeper than this against the way one looks, a word would be seen from its edge. */
const STEEP = 0.75, STEEPER = 1.7;
/** No wheel arch begins so far from the middle of a car, m. */
const END = 1.45;
/** In the middle of the car: no further beside it than one step of the map. */
const MIDDLE = 0.021;
/** A word in the middle is painted on only where nothing sticks out or goes in by more than this within 4 cm: the edge of a scoop would cut a letter. */
const KINK = 0.012;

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
  readonly w = LIVERY_WIDE; readonly h = LIVERY_HIGH;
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
  /** As bytes for the graphics card; made row by row (`pack`), as all at once it holds up a picture. */
  readonly bytes = new Uint8Array(this.w * this.h * 2);
  private packed = 0;
  /** The next so many rows; true: that was all of it. */
  pack(rows: number): boolean {
    const to = Math.min(this.white.length, this.packed + rows * this.w), of = (d: number): number => Math.round(255 * Math.min(1, Math.max(0, 0.5 + (0.5 * d) / LIVERY.ramp)));
    for (let i = this.packed; i < to; i++) { this.bytes[i * 2] = of(this.white[i]); this.bytes[i * 2 + 1] = of(this.own[i]); }
    this.packed = to;
    return to === this.white.length;
  }
  /** Something changed: all of it anew. */
  unpack(): void { this.packed = 0; }
}

/** Where the field of a car is on the picture (its place in CAR_IDS), metres. */
export const fieldOf = (car: number): P2 => [(car % LIVERY.across) * LIVERY.column, Math.floor(car / LIVERY.across) * LIVERY.height];

/** The picture of all cars, made car by car (each some milliseconds), then `numbers`, then `texture` (again, when a car was added later: `unpack` the sheet first). */
export class Livery {
  readonly sheet = new Sheet();
  private made: THREE.DataTexture | null = null;

  /** `car`: its place in CAR_IDS. */
  add(car: number, maps: Maps, places: Places): void {
    const road = places.bonnet, p = road.long ? { ...places, bonnet: { ...road, high: 0 } } : places; // (letters drawn out are painted by themselves)
    const s = this.sheet, L = LIVERY, cos = 1 / Math.hypot(1, LEAN), [x, y0] = fieldOf(car), lineAt = (z0: number, z: number, y: number): number => (z0 - LEAN * (y - 0.5) - z) * cos; // behind a line that leans back: more than 0
    const front = p.front - 0.06, rear = p.rear + 0.05, down = p.drop ?? 0;
    /** The whole pattern as a function of the place alone, whatever the picture is seen from: so nothing breaks where bonnet or roof turns into the side. */
    const paint = (z: number, y: number, i: number, free = 9): void => {
      const band = Math.min(y - BAND[0] + down, BAND[1] - down - y), sash = Math.min(lineAt(rear - 0.05, z, y), -lineAt(rear - 0.2, z, y)), own = Math.min(free, Math.max(band, sash));
      s.own[i] = own; s.white[i] = Math.min(lineAt(front, z, y), -lineAt(rear, z, y), -own - 0.02);
    };
    /** How far behind the blades beside the mouth: less than 0 on them. */
    const free = (z: number, y: number): number => (p.blades === undefined ? 9 : p.blades + 0.6 * (y - 0.25) - z);
    for (const v of [L.left, L.right]) s.fill(x, y0 + v, L.long, L.tall, (a, y, i) => paint(a - L.z0, y, i, free(a - L.z0, y)));
    const roof = smoothed(maps.top, 0.8), nose = smoothed(maps.front, 2.1), tail = smoothed(maps.rear, -2.1);
    // (Beside the doors of a small car nothing but its sill and the hollows of its handles looks up: the rear one lies behind the sill, higher up, and before the stripe; under its bumpers one would see through to the white of the doors; and what looks back so far out are edges in the doors: dark, or they would be thin lines in the player's colour.)
    const sill = p.small ? 0.6 : 9, end = p.small ? 1.25 : -9;
    s.fill(x, y0 + L.top, L.long, L.wide, (a, b, i) => { const z = a - L.z0; paint(z, Math.abs(b - L.x0) > sill ? (z < p.rear + 0.1 ? 0.83 : 0.3) : roof(b - L.x0, z), i, p.blades === undefined ? 9 : 1.6 - z); });
    s.fill(x, y0 + L.ends, L.wide, L.tall, (a, y, i) => { const across = Math.abs(a - L.x0), z = Math.max(end, nose(a - L.x0, y)); paint(z, y, i, p.blades !== undefined && across < 0.9 ? 0.4 - across : 9); });
    s.fill(x + L.rear, y0 + L.ends, L.wide, L.tall, (a, y, i) => paint(p.small && y > BAND[1] && Math.abs(a - L.x0) > 0.66 ? end : Math.min(-end, tail(a - L.x0, y)), y, i));
    // The words. From the side the nose is on the left of one side and on the right of the other.
    const w = p.side; for (const [v, dir] of [[L.left, -1], [L.right, 1]] as const) s.word(WORD, x + w.u + L.z0, y0 + v + w.v, w.high, [dir, 0], [0, 1], s.white, true);
    if (road.long) for (const [to, cutOut, grow] of [[s.white, false, 0], [s.own, true, 0.03]] as const) s.word(WORD, x + road.v + L.z0, y0 + L.top + road.u + L.x0, road.high, [0, 1], [-road.long, 0], to, cutOut, grow);
    // (Seen from above, u runs across the car; on the picture it runs along it.)
    const white = (word: Word, wx: number, wy: number, right: P2, up: P2): void => { if (word.high > 0 && !word.sheet) { s.word(WORD, wx, wy, word.high, right, up, s.white); s.word(WORD, wx, wy, word.high, right, up, s.own, true, 0.03); } };
    if (p.bonnet.side === 'top') white(p.bonnet, x + p.bonnet.v + L.z0, y0 + L.top + p.bonnet.u + L.x0, [0, 1], [-1, 0]);
    else {
      // Half of so steep a bonnet takes its paint from the picture from ahead, half from the one from above: there each place gets what the other has at its height.
      const b = p.bonnet, k = L.perMetre, wide = (wordLength(WORD) * b.high) / 2 + 0.05, high = b.high / 2 + 0.05;
      white(b, x + b.u + L.x0, y0 + L.ends + b.v, [1, 0], [0, 1]);
      s.fill(x + L.z0 + 0.9, y0 + L.top + L.x0 + b.u - wide, L.long - L.z0 - 0.9, 2 * wide, (a, c, i) => {
        const across = b.u - wide + c, y = roof(across, a + 0.9); if (Math.abs(y - b.v) > high) return;
        const px = (x + L.x0 + across) * k - 0.5, py = (y0 + L.ends + y) * k - 0.5, fx = Math.floor(px), fy = Math.floor(py), at = fy * s.w + fx, e = px - fx, f = py - fy;
        for (const to of [s.white, s.own]) to[i] = (to[at] * (1 - e) + to[at + 1] * e) * (1 - f) + (to[at + s.w] * (1 - e) + to[at + s.w + 1] * e) * f;
      });
    }
    white(p.boot, x + L.rear + p.boot.u + L.x0, y0 + L.ends + p.boot.v, [-1, 0], [0, 1]);
  }

  /** The word for sheets, and the numbers: white with a dark line round them, on the player's colour. */
  numbers(): void {
    const s = this.sheet, L = LIVERY;
    s.word(WORD, L.wordAt[0], L.wordAt[1], L.wordHigh, [1, 0], [0, 1], s.white);
    for (let n = 0; n < 8; n++) {
      const x = (n + 0.5) * L.digit, y = L.digits + L.digit / 2;
      s.fill(n * L.digit, L.digits - 0.02, L.digit, L.digit, (_a, _b, i) => { s.own[i] = 1; });
      s.word(String(n + 1), x, y, 0.4, [1, 0], [0, 1], s.white); s.word(String(n + 1), x, y, 0.4, [1, 0], [0, 1], s.own, true, 0.026);
    }
  }

  /** The same as a picture for the graphics card. */
  texture(): THREE.DataTexture {
    while (!this.sheet.pack(this.sheet.h));
    if (this.made) { this.made.needsUpdate = true; return this.made; }
    const t = this.made = new THREE.DataTexture(this.sheet.bytes, this.sheet.w, this.sheet.h, THREE.RGFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }
}
