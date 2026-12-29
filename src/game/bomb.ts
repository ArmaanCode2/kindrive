// Pass the Bomb: who has the bomb, until when, what counts as a hit, and where R puts a bomb car that nobody is ahead of. The room
// alone decides (server/room.ts), the pages report hits and show what it says. Pure, and light enough for the room server.
//
// All times are run times, ms. Whoever rides or watches sees the past, so every question is asked for a moment: the last few
// holders stay known, and a page shows a pass when its own picture gets there.
import { MAX_PLAYERS } from '../net/protocol';

/** The first bomb comes so long after the start, and the next one so long after a bang. */
export const FIRST_BOMB_MS = 5000;
export const NEXT_BOMB_MS = 5000;
/** The timer of a new bomb, and with so many players or more at the start of the run. */
export const FUSE_MS = 30_000;
export const FUSE_MANY_MS = 20_000;
export const MANY = 5;
/** Each pass makes the timer so much shorter, but never shorter than the least. */
export const FUSE_LESS_MS = 3000;
export const FUSE_LEAST_MS = 10_000;
/** Whoever got the bomb cannot give it back to the one who gave it for so long: the two drive through each other. */
export const NO_BACK_MS = 3000;
/** News of a hit from before zero may come so much later: the room waits with the bang. */
export const LATE_MS = 700;
/** R: nobody this far ahead of the bomb car, m, and it is put so far behind whoever is nearest. */
export const NOBODY_WITHIN_M = 200;
export const LEAP_BEHIND_M = 60;

/** How long the timer runs after so many passes of this bomb. `drivers`: how many there were at the start of the run. */
export const fuseMs = (drivers: number, passes: number): number => Math.max(FUSE_LEAST_MS, (drivers >= MANY ? FUSE_MANY_MS : FUSE_MS) - FUSE_LESS_MS * passes);

/** Somebody has the bomb from `ms` on; it explodes at `zero`. */
export interface Hold {
  slot: number;
  ms: number;
  zero: number;
  /** Who gave it to them; -1: they were drawn. */
  by: number;
  /** It ended without a pass: it exploded (`bang`), or they left the run and took it along. */
  end?: number;
  bang?: true;
}

/** How the bomb stands: all of it is in the room's snapshot. */
export interface BombState {
  /** How many drove at the start of the run. */
  drivers: number;
  /** Bombs so far, and passes of the newest one. */
  n: number;
  passes: number;
  /** The newest holders, the last one last (HOLDS_KEPT of them at most). */
  holds: Hold[];
  /** When the next one is drawn; null while somebody has one, and once it is over. */
  next: number | null;
  /** The last one left; -1: nobody yet. */
  won: number;
}
export const HOLDS_KEPT = 5;

export const newBomb = (drivers: number): BombState => ({ drivers, n: 0, passes: 0, holds: [], next: FIRST_BOMB_MS, won: -1 });

/** No run has more bombs than drivers, nor more passes than this. */
const MOST_PASSES = 100_000, LATEST_MS = 1e9;
/** Whether a value is a well-formed state of the bomb, as a fresh copy with only its own fields; null: it is not. */
export function pickBomb(v: unknown): BombState | null {
  if (typeof v !== 'object' || v === null) return null;
  const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi, time = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x <= LATEST_MS;
  const { drivers, n, passes, holds, next, won } = v as Record<string, unknown>;
  if (!int(drivers, 0, MAX_PLAYERS) || !int(n, 0, MOST_PASSES) || !int(passes, 0, MOST_PASSES) || !(next === null || time(next)) || !int(won, -1, MAX_PLAYERS - 1)) return null;
  if (!Array.isArray(holds) || holds.length > HOLDS_KEPT) return null;
  const list: Hold[] = [];
  for (const h of holds as unknown[]) {
    if (typeof h !== 'object' || h === null) return null;
    const { slot, ms, zero, by, end, bang } = h as Record<string, unknown>;
    if (!int(slot, 0, MAX_PLAYERS - 1) || !time(ms) || !time(zero) || !int(by, -1, MAX_PLAYERS - 1)) return null;
    if ((end !== undefined && !time(end)) || (bang !== undefined && bang !== true)) return null;
    list.push({ slot, ms, zero, by, ...(end === undefined ? {} : { end }), ...(bang ? { bang } : {}) });
  }
  return { drivers, n, passes, holds: list, next, won };
}

/** Who has the bomb by the newest news (also while it is late: up to LATE_MS after zero); null: nobody. */
export function holdNow(b: Readonly<BombState>): Hold | null {
  const h = b.holds.length > 0 ? b.holds[b.holds.length - 1] : null;
  return h === null || h.end !== undefined ? null : h;
}

/** Who had it at run time `t`; null: nobody. */
export function holdAt(b: Readonly<BombState>, t: number): Hold | null {
  for (let i = b.holds.length - 1; i >= 0; i--) {
    const h = b.holds[i];
    if (t < h.ms) continue;
    return h.end !== undefined && t >= h.end ? null : h;
  }
  return null;
}

/** Whether the cars of these two drive through each other at run time `t`: right after a pass from one to the other. No other pair does. */
export function noHitBack(b: Readonly<BombState>, a: number, c: number, t: number): boolean {
  for (let i = b.holds.length - 1; i >= 0; i--) {
    const h = b.holds[i];
    if (t < h.ms) continue;
    if (t >= h.ms + NO_BACK_MS) return false;
    if (h.by >= 0 && ((h.slot === a && h.by === c) || (h.slot === c && h.by === a))) return true;
  }
  return false;
}

function add(b: BombState, h: Hold): void {
  b.holds.push(h);
  if (b.holds.length > HOLDS_KEPT) b.holds.shift();
}

/** The room has drawn `slot` for a new bomb. */
export function draw(b: BombState, slot: number, ms: number): void {
  b.n++;
  b.passes = 0;
  b.next = null;
  add(b, { slot, ms, zero: ms + fuseMs(b.drivers, 0), by: -1 });
}

/** The bomb goes over to `slot`, at the moment of the hit. */
export function pass(b: BombState, slot: number, ms: number): void {
  const h = holdNow(b);
  if (h === null) return;
  b.passes++;
  add(b, { slot, ms, zero: ms + fuseMs(b.drivers, b.passes), by: h.slot });
}

/** It has exploded (`bang`), or its holder has left the run: another one comes a moment later. */
export function endHold(b: BombState, ms: number, bang: boolean): void {
  const h = holdNow(b);
  if (h === null) return;
  h.end = Math.max(h.ms, ms);
  if (bang) h.bang = true;
  b.next = h.end + NEXT_BOMB_MS;
}

/** Whether R works, and behind whom: the place of the nearest of the others in `zs` (NaN: not on the road); -1: somebody is within reach ahead, or nobody is left. */
export function leapBehind(z: number, zs: ArrayLike<number>, self: number): number {
  let near = -1, least = Infinity;
  for (let i = 0; i < zs.length; i++) {
    const d = zs[i] - z;
    if (i === self || !(d === d)) continue;
    if (d > 0 && d <= NOBODY_WITHIN_M) return -1;
    if (Math.abs(d) < least) { least = Math.abs(d); near = i; }
  }
  return near;
}

// ---------------------------------------------------------------- hits

/** A page says: my car (`by`) and that one (`car`) touched. */
export interface Hit {
  by: number;
  car: number;
  /** When, run time, and how hard: by how much it changed the other car's speed, m/s. */
  ms: number;
  push: number;
  /** The two have no direct link and drive through each other: they were on top of each other for NEAR_MS. */
  near?: true;
}
/** Only the bomb car felt it: the room waits so long for the other one, */
export const HIT_WAIT_MS = 400;
/** then it counts from this push on, m/s, */
export const HIT_FROM = 1;
/** if the places the room knows have the two cars no further apart than this, m. */
export const HIT_WITHIN_M = 1.5;
/** Where the cars were then may not be known yet: it asks again so often, and so long at most. */
const ASK_AGAIN_MS = 100;
const ASK_FOR_MS = 400;
/** Whoever says they were hit is believed, but not from further away than this, m. (Else a friend could take the bomb from anywhere to save somebody.) */
export const HIT_BELIEVED_M = 10;
/** Without a direct link: nearer than this for so long is a hit. */
export const NEAR_M = 1;
export const NEAR_MS = 300;

/** The bomb goes to `to`, hit at `ms`. */
export interface Verdict { to: number; ms: number }

/** What the room makes of the hits it hears of. */
export class HitJudge {
  /** By slot of the car that was hit: what the bomb car said of it, and until when the other one is waited for (room's clock). */
  private readonly ms = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly until = new Float64Array(MAX_PLAYERS).fill(Infinity);
  /** And until when the room asks for the places. */
  private readonly last = new Float64Array(MAX_PLAYERS);

  clear(): void {
    this.ms.fill(Number.NaN);
    this.until.fill(Infinity);
  }

  /** When the room has waited long enough for somebody (Infinity: it waits for nobody). */
  due(): number {
    let d = Infinity;
    for (let i = 0; i < MAX_PLAYERS; i++) d = Math.min(d, this.until[i]);
    return d;
  }

  /**
   * A page tells of a hit at `now` (the room's clock). `gap(a, b, ms)`: the room between those two cars at run time ms by the
   * places the room has, m (NaN: not known). The one who was hit is believed at once, for it is against them.
   */
  hear(b: Readonly<BombState>, r: Readonly<Hit>, now: number, gap: (a: number, b: number, ms: number) => number): Verdict | null {
    const h = holdNow(b);
    if (h === null || r.by === r.car) return null;
    const to = r.by === h.slot ? r.car : r.car === h.slot ? r.by : -1;
    if (to < 0 || !counts(h, to, r.ms)) return null;
    // (Their pages only see each other through the room, whose places are as good as theirs: it looks for itself.)
    if (r.near) return gap(h.slot, to, r.ms) <= HIT_WITHIN_M && gap(h.slot, to, r.ms - NEAR_MS) <= HIT_WITHIN_M ? this.goes(to, r.ms) : null;
    if (r.by === to) {
      if (gap(h.slot, to, r.ms) > HIT_BELIEVED_M) return null; // (not known: believed)
      // (Somebody else was hit before them, and the bomb car has said so.)
      let first = to, ms = r.ms;
      for (let i = 0; i < MAX_PLAYERS; i++) if (i !== to && this.ms[i] < ms && counts(h, i, this.ms[i]) && gap(h.slot, i, this.ms[i]) <= HIT_WITHIN_M) { first = i; ms = this.ms[i]; }
      return this.goes(first, ms);
    }
    if (!(r.push >= HIT_FROM) || this.ms[to] <= r.ms) return null;
    this.ms[to] = r.ms;
    if (this.until[to] === Infinity) { this.until[to] = now + HIT_WAIT_MS; this.last[to] = this.until[to] + ASK_FOR_MS; }
    return null;
  }

  /** What has waited long enough: the earliest of it that counts. */
  late(b: Readonly<BombState>, now: number, gap: (a: number, b: number, ms: number) => number): Verdict | null {
    const h = holdNow(b);
    let to = -1;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (now < this.until[i]) continue;
      const ms = this.ms[i], room = h !== null && counts(h, i, ms) ? gap(h.slot, i, ms) : Infinity;
      if (room !== room && now < this.last[i]) { this.until[i] = now + ASK_AGAIN_MS; continue; }
      if (room <= HIT_WITHIN_M && (to < 0 || ms < this.ms[to])) to = i;
      else { this.ms[i] = Number.NaN; this.until[i] = Infinity; }
    }
    return to < 0 ? null : this.goes(to, this.ms[to]);
  }

  private goes(to: number, ms: number): Verdict {
    this.clear(); // (what else was said was about the one who has it no more)
    return { to, ms };
  }
}

/** Whether a hit of the holder and `to` at `ms` can pass the bomb. */
function counts(h: Readonly<Hold>, to: number, ms: number): boolean {
  return ms >= h.ms && ms < h.zero && !(to === h.by && ms < h.ms + NO_BACK_MS);
}
