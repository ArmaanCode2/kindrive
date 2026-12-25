// Police chase: who is police when, and when a runner is caught. A police car that stays right behind a runner for some
// seconds turns them into police; nothing else does, no crash either. The room alone decides, from the places it hears (ChaseTrack); every page runs the same
// clock on its own picture, only to show it (CatchClocks). Pure, and light enough for the room server: which way the road
// goes is taken from how the cars move, not from the road.
import { MAX_PLAYERS } from '../net/protocol';
import type { TrafficLevel } from '../traffic/conveyor';
import type { Spikes } from './spikes';

/** The first police cars stand still so long, run time. */
export const HEAD_START_MS = 10_000;
/** So long a police car has to stay behind a runner. */
export const CATCH_MS = 8000;
/** A gap of no more than this is forgiven (a lorry in between, a corner, a place that came late): the clock waits. */
export const CATCH_GAP_MS = 1000;
/**
 * A crash is no way out: the clock stands while the runner is away and for so long after that, and goes on as soon as police are behind them again. Once they are found it is a clock like any other.
 * Only time with police behind them counts, however far: whoever stays back while the police are ahead gains nothing by it.
 */
export const CATCH_KEPT_MS = 15_000;
/** Police have been behind them again for so long: found. (A car that only flashes past is not, and what one page sees of that another one does not.) */
const FOUND_MS = 1000;
/**
 * And it changes nothing for the police: whoever was right behind a runner as they crashed may come back with them, so far behind them, m, until so
 * long after the runner is on the road again. The car itself has shot past, and without that it would take it half a minute to be behind them again.
 */
export const WITH_M = 20;
export const WITH_MS = 5000;
/** How far behind counts, and how far to the side (about one lane), m, from middle to middle. */
export const CATCH_BEHIND_M = 30;
export const CATCH_SIDE_M = 5;
/** Whoever has just joined the police catches and bumps nobody for so long. */
export const FRESH_MS = 3000;
/** The chase is over after so long per kilometre at the latest: 90 km/h on average reach the gate. */
export const CHASE_MS_PER_KM = 40_000;

/** What the traffic changes, m and ms: how far behind counts, and what gap is forgiven; how far behind the last runner police may come back to the chase (`far`), and how near (`near`). */
export interface Reach { readonly within: number; readonly gap: number; readonly far: number; readonly near: number }
const OPEN: Reach = { within: CATCH_BEHIND_M, gap: CATCH_GAP_MS, far: 400, near: 200 };
/**
 * In heavy traffic and rush hour a faster car is worth little, and there is always somebody in between: police count from further away, and may
 * come back sooner and nearer. By trial (tools/chasetrial.ts) 53 and 36 % of runners as good as the police are caught then; with the numbers of an open road 31 and 14 %.
 */
const FULL: Reach = { within: 50, gap: 3000, far: 200, near: 80 };
export const reachOf = (level: TrafficLevel): Reach => (level === 'packed' || level === 'busy' ? FULL : OPEN);

/** In place of who caught them: see ChaseState. */
export const TOOK_OVER = -2;

/** How a chase stands. All of it is in the room's snapshot; every change has its run time, since viewers see the past. */
export interface ChaseState {
  /** The police from the start: a bit per slot. */
  first: number;
  /** How many runners there were at the start. */
  runners: number;
  /** Runners who joined the police, in their order: from when on, who caught them (TOOK_OVER: the police had left, and they were the last of the runners). */
  joined: { slot: number; ms: number; by: number }[];
  /** The strip of spikes that was laid last. */
  spikes?: Spikes;
}

/** How many of so many drivers start as police. */
export const policeFor = (drivers: number): number => (drivers >= 5 ? 2 : 1);

/** Whether the driver of `slot` is police at run time `t`. */
export function isPolice(c: Readonly<ChaseState>, slot: number, t: number): boolean {
  if (((c.first >> slot) & 1) === 1) return true;
  for (let i = 0; i < c.joined.length; i++) if (c.joined[i].slot === slot) return t >= c.joined[i].ms;
  return false;
}

/** Whether that driver is police by now, or is about to be (a catch is known a moment after it on a page that is ahead). */
export const everPolice = (c: Readonly<ChaseState>, slot: number): boolean => ((c.first >> slot) & 1) === 1 || c.joined.some((j) => j.slot === slot);

/** From when on the helicopter helps the police, run time: when half of the runners are caught, if there were two or more. Infinity: it does not come. */
export const helicopterFrom = (c: Readonly<ChaseState>): number => (c.runners < 2 ? Infinity : c.joined[Math.ceil(c.runners / 2) - 1]?.ms ?? Infinity);

/** Whether that driver gives the others a head start: police from the start, or in place of them. */
export function waits(c: Readonly<ChaseState>, slot: number): boolean {
  if (((c.first >> slot) & 1) === 1) return true;
  for (let i = 0; i < c.joined.length; i++) if (c.joined[i].slot === slot) return c.joined[i].by === TOOK_OVER;
  return false;
}

/** From when on that driver can catch somebody (Infinity: a runner). */
export function catchesFrom(c: Readonly<ChaseState>, slot: number): number {
  if (((c.first >> slot) & 1) === 1) return HEAD_START_MS;
  for (let i = 0; i < c.joined.length; i++) {
    const { slot: s, ms, by } = c.joined[i];
    if (s === slot) return (by === TOOK_OVER ? Math.max(ms, HEAD_START_MS) : ms) + FRESH_MS;
  }
  return Infinity;
}

/** Slower than this a car says nothing about which way the road goes, m/s. */
const ROLLS = 3;

/**
 * How far a police car at (px, pz) is behind a runner at (rx, rz), m, if it is near enough to count; -1 otherwise. The
 * velocities say which way the road goes there: the runner's, or the police car's if the runner stands.
 */
export function behind(px: number, pz: number, pvx: number, pvz: number, rx: number, rz: number, rvx: number, rvz: number, within = CATCH_BEHIND_M): number {
  const dx = rx - px, dz = rz - pz;
  if (dx * dx + dz * dz > (within + CATCH_SIDE_M) ** 2) return -1;
  let x = rvx, z = rvz, n = Math.hypot(x, z);
  if (n < ROLLS) { x = pvx; z = pvz; n = Math.hypot(x, z); }
  if (n < ROLLS) return dz >= 0 && Math.hypot(dx, dz) <= within ? Math.hypot(dx, dz) : -1; // (both stand)
  const along = (dx * x + dz * z) / n, side = (dx * z - dz * x) / n;
  return along >= 0 && along <= within && Math.abs(side) <= CATCH_SIDE_M ? along : -1;
}

/** One clock per runner. */
export class CatchClocks {
  /** How long somebody has been behind them, ms. */
  readonly ms = new Float64Array(MAX_PLAYERS);
  /** Who was last. */
  readonly by = new Int32Array(MAX_PLAYERS).fill(-1);
  private readonly seenAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly at = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  /** The clock stands until then, or until they are found (CATCH_KEPT_MS); and how long police have been behind them since the crash, ms. */
  private readonly kept = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly found = new Float64Array(MAX_PLAYERS);
  /** At the last moment no police were behind them at all: that time does not run out. */
  private readonly free = new Uint8Array(MAX_PLAYERS);
  /** When each runner crashed last, and since when they are back on the road (NaN: they lie there). */
  private readonly fell = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly back = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  /** Per runner and police car: when the one was last right behind the other, and when it last came back with them. */
  private readonly near = new Float64Array(MAX_PLAYERS * MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly took = new Float64Array(MAX_PLAYERS * MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);

  constructor(public gap = CATCH_GAP_MS, private readonly keep = CATCH_KEPT_MS) {}

  /** The runner in `slot` has crashed and is off the road at `t`. */
  away(slot: number, t: number): void {
    this.at[slot] = t;
    this.free[slot] = this.found[slot] = 0;
    if (this.back[slot] === this.back[slot]) { this.fell[slot] = t; this.back[slot] = Number.NaN; }
    if (this.ms[slot] > 0) this.kept[slot] = t + this.keep;
  }

  /** How long the clock of `slot` still waits for police after a crash, ms; 0: it does not. */
  waits(slot: number, t: number): number { return this.ms[slot] > 0 && t - this.seenAt[slot] > this.gap ? Math.max(0, this.kept[slot] - t) : 0; }

  /** Police car `by` is right behind the runner in `slot` at `t` (all that are; `step` has only the nearest one). */
  sees(slot: number, by: number, t: number): void { this.near[slot * MAX_PLAYERS + by] = t; }

  /** Police car `by` comes back with the runner in `slot` at `t`: once for each crash. */
  takes(slot: number, by: number, t: number): void { this.took[slot * MAX_PLAYERS + by] = t; }

  /** Police car `by` has left the road itself: it has its own way back. */
  leaves(by: number): void { for (let i = 0; i < MAX_PLAYERS; i++) this.near[i * MAX_PLAYERS + by] = Number.NEGATIVE_INFINITY; }

  /** The runner police car `by` was right behind as they crashed, and may come back with at `t`; -1: there is none. `may`: whether that runner still counts. */
  lost(by: number, t: number, may?: (slot: number) => boolean): number {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const k = i * MAX_PLAYERS + by;
      if (this.ms[i] > 0 && (may === undefined || may(i)) && this.kept[i] > Number.NEGATIVE_INFINITY && this.near[k] >= this.fell[i] - this.gap && !(this.took[k] > this.fell[i]) && !(t > this.back[i] + WITH_MS)) return i;
    }
    return -1;
  }

  /** The clock of `slot` waits for as long as all police are ahead of them. */
  stands(slot: number, t: number): boolean { return this.free[slot] === 1 && this.waits(slot, t) > 0; }

  /** At run time `t` police car `by` is right behind the runner in `slot` (-1: nobody is). `any`: some police car is behind them, near or far. Returns the clock. */
  step(slot: number, t: number, by: number, any = true): number {
    const passed = t - this.at[slot];
    if (this.back[slot] !== this.back[slot]) this.back[slot] = t;
    this.free[slot] = any ? 0 : 1;
    if (!any && passed > 0 && this.kept[slot] >= this.at[slot]) this.kept[slot] += passed;
    this.at[slot] = t;
    const goesOn = t - this.seenAt[slot] <= this.gap, kept = t <= this.kept[slot];
    if (by >= 0) {
      this.ms[slot] = goesOn && passed > 0 ? this.ms[slot] + passed : kept ? this.ms[slot] : 0;
      this.seenAt[slot] = t;
      if (goesOn && passed > 0 && (this.found[slot] += passed) >= FOUND_MS) this.kept[slot] = Number.NEGATIVE_INFINITY;
      this.by[slot] = by; // (another car takes over the clock)
    } else if (!goesOn && !kept) this.ms[slot] = 0;
    return this.ms[slot];
  }

  /** The runner in `slot` is none any more. */
  stop(slot: number): void {
    this.ms[slot] = 0;
    this.by[slot] = -1;
    this.seenAt[slot] = this.kept[slot] = Number.NEGATIVE_INFINITY;
  }

  clear(): void {
    this.ms.fill(0);
    this.by.fill(-1);
    this.seenAt.fill(Number.NEGATIVE_INFINITY);
    this.kept.fill(Number.NEGATIVE_INFINITY);
    this.at.fill(Number.NaN);
    this.fell.fill(Number.NaN);
    this.back.fill(Number.NEGATIVE_INFINITY);
    this.near.fill(Number.NEGATIVE_INFINITY);
    this.took.fill(Number.NEGATIVE_INFINITY);
  }
}

/** The room looks at this many moments a second. */
const STEP_MS = 200;
/** It waits so long for the places of a car that says nothing. */
const PATIENCE_MS = 1500;
/** A car is carried on along its way for no longer than this, then it stands. */
const CARRY_MS = 1000;
const KEPT = 40;
/** Nearer to each other than this in time, places add nothing. */
const APART_MS = 80;

/** What the room knows of where the cars were, and its clocks. */
export class ChaseTrack {
  private readonly t = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly x = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly z = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly vx = new Float64Array(MAX_PLAYERS * KEPT);
  private readonly vz = new Float64Array(MAX_PLAYERS * KEPT);
  /** Per slot: places kept, and where the next one goes. */
  private readonly n = new Int32Array(MAX_PLAYERS);
  private readonly next = new Int32Array(MAX_PLAYERS);
  private readonly newest = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  /** Per slot: the car was off the road from `gone` to `again`, and on it before that from `since` on. */
  private readonly since = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly gone = new Float64Array(MAX_PLAYERS).fill(Number.POSITIVE_INFINITY);
  private readonly again = new Float64Array(MAX_PLAYERS).fill(Number.POSITIVE_INFINITY);
  /** Per slot: it has left the road, and no moment since then has been looked at. */
  private readonly news = new Uint8Array(MAX_PLAYERS);
  private readonly clocks = new CatchClocks();
  private reach = OPEN;
  /** The moment looked at last (NaN: none yet). */
  private seen = Number.NaN;
  /** Some police car is behind the runner nearest() was last asked about. */
  private any = false;
  private readonly p = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly r = { x: 0, z: 0, vx: 0, vz: 0 };
  /** Who was caught at the moments looked at by the last call of look(). */
  readonly caught: { slot: number; ms: number; by: number }[] = [];

  clear(): void {
    this.n.fill(0);
    this.next.fill(0);
    this.newest.fill(Number.NEGATIVE_INFINITY);
    this.since.fill(Number.NEGATIVE_INFINITY);
    this.gone.fill(Number.POSITIVE_INFINITY);
    this.again.fill(Number.POSITIVE_INFINITY);
    this.news.fill(0);
    this.clocks.clear();
    this.seen = Number.NaN;
    this.caught.length = 0;
  }

  /**
   * The car is off the road from run time `gone` to `again`, and then somewhere else. Where it was before still counts for
   * the moments before: the room looks at them a little later, and a catch just before a crash is a catch.
   */
  leave(slot: number, gone: number, again: number): void {
    if (this.again[slot] < Infinity) this.since[slot] = this.again[slot];
    this.gone[slot] = gone;
    this.again[slot] = again;
    this.news[slot] = 1;
  }

  /** Whether the runner in `slot`, whose last moment on the road was `t`, may turn out to be caught by then: police were behind them, and the room has not looked that far yet. */
  open(slot: number, t: number): boolean { return this.clocks.ms[slot] > 0 && this.seen < t && this.clocks.ms[slot] + t - this.seen >= CATCH_MS; }

  /** Every moment up to `t` has been looked at. */
  past(t: number): boolean { return this.seen + STEP_MS > t; }

  /** The car of `slot` has crashed, and the room has not looked as far as that yet: who was right behind it is not known. */
  unseen(slot: number): boolean { return this.news[slot] === 1; }

  /** As CatchClocks: the runner police car `by` may come back with now, as far as the room has looked. */
  lost(by: number, may?: (slot: number) => boolean): number { return this.clocks.lost(by, this.seen, may); }
  takes(slot: number, by: number, t: number): void { this.clocks.takes(slot, by, t); }

  /** What the traffic of this run changes. */
  set on(reach: Reach) { this.reach = reach; this.clocks.gap = reach.gap; }

  /** The car of `slot` was here at run time `t`, ms. */
  note(slot: number, t: number, x: number, z: number, vx: number, vz: number): void {
    if (!(t >= this.newest[slot] + APART_MS)) return;
    this.newest[slot] = t;
    const i = slot * KEPT + this.next[slot];
    this.t[i] = t; this.x[i] = x; this.z[i] = z; this.vx[i] = vx; this.vz[i] = vz;
    this.next[slot] = (this.next[slot] + 1) % KEPT;
    if (this.n[slot] < KEPT) this.n[slot]++;
  }

  /**
   * Look at every moment up to `now` (run time) for which there are places of all cars that are `here` (a bit per slot: on the
   * road and connected), or that is so old that nobody waits any longer. `there(slot, t)`: that car counts then (police or
   * runner, on the road, not through the gate). Whoever is caught is in `caught`; the caller lets them join, in that order.
   */
  look(chase: Readonly<ChaseState>, here: number, now: number, there: (slot: number, t: number) => boolean): number {
    this.caught.length = 0;
    if (Number.isNaN(this.seen)) this.seen = Math.floor(now / STEP_MS) * STEP_MS;
    for (;;) {
      const t = this.seen + STEP_MS;
      if (t > now) break;
      if (t > now - PATIENCE_MS) {
        let waits = false;
        for (let s = 0; s < MAX_PLAYERS; s++) if (((here >> s) & 1) === 1 && this.newest[s] < t) waits = true;
        if (waits) break;
      }
      this.seen = t;
      for (let s = 0; s < MAX_PLAYERS; s++) {
        const off = t >= this.gone[s] && t < this.again[s];
        if (t >= this.gone[s]) this.news[s] = 0;
        if (isPolice(chase, s, t)) { if (off) this.clocks.leaves(s); continue; }
        if (off) { this.clocks.away(s, t); continue; }
        if (!there(s, t)) continue;
        if (!this.at(s, t, this.r)) { this.clocks.step(s, t, -1); continue; } // (back on the road, and no place of theirs is here: time passes all the same, and if their line is gone none will come)
        if (this.clocks.step(s, t, this.nearest(chase, s, t, there), this.any) >= CATCH_MS) this.caught.push({ slot: s, ms: t, by: this.clocks.by[s] });
      }
      if (this.caught.length > 0) break; // (from here on they are police)
    }
    return this.caught.length;
  }

  /** The police car right behind the runner in `slot`, who is at `r` at `t`; -1: none is near enough. */
  private nearest(chase: Readonly<ChaseState>, slot: number, t: number, there: (slot: number, t: number) => boolean): number {
    const { p, r } = this;
    let by = -1, least = Infinity;
    this.any = false;
    for (let s = 0; s < MAX_PLAYERS; s++) {
      if (!(t >= catchesFrom(chase, s)) || !there(s, t) || !this.at(s, t, p)) continue;
      if (p.z <= r.z) this.any = true;
      const d = behind(p.x, p.z, p.vx, p.vz, r.x, r.z, r.vx, r.vz, this.reach.within);
      if (d >= 0) this.clocks.sees(slot, s, t);
      if (d >= 0 && d < least) { least = d; by = s; }
    }
    return by;
  }

  /** Where the car was at `t`; false: nothing is known of it from around then. */
  private at(slot: number, t: number, out: { x: number; z: number; vx: number; vz: number }): boolean {
    const n = this.n[slot], base = slot * KEPT, back = t >= this.again[slot];
    if (!back && t >= this.gone[slot]) return false;
    // (Only places of the same life say where it was.)
    const from = back ? this.again[slot] : this.since[slot], to = back ? Infinity : this.gone[slot];
    let after = -1;
    for (let k = 1; k <= n; k++) {
      const i = base + ((this.next[slot] - k + KEPT) % KEPT);
      if (this.t[i] >= to) continue;
      if (this.t[i] < from) return false;
      if (this.t[i] > t) { after = i; continue; }
      out.vx = this.vx[i]; out.vz = this.vz[i];
      if (after >= 0) {
        const f = (t - this.t[i]) / (this.t[after] - this.t[i]);
        out.x = this.x[i] + f * (this.x[after] - this.x[i]);
        out.z = this.z[i] + f * (this.z[after] - this.z[i]);
      } else {
        const s = Math.min(CARRY_MS, t - this.t[i]) / 1000;
        out.x = this.x[i] + s * out.vx;
        out.z = this.z[i] + s * out.vz;
      }
      return true;
    }
    return false;
  }
}
