// A race as this page sees it: the moment our own car drives through the gate, who touched the traffic in a strict race, and
// where everybody stands right now. The rules are in race.ts; the room decides what counts. No allocation after construction.
import { MAX_PLAYERS } from '../net/protocol';
import { compareStandings, gateZ, raceShare, type Standing } from './race';

/** A touch counts after this long, ms, if it has not become a crash by then: a crash is told as a crash. */
export const TOUCH_MS = 700;

export interface Placed extends Standing {
  /** Metres to the gate (0: through it). */
  left: number;
}

export class RaceRun {
  /** Everybody still in the race, the leader first: entries 0..count-1. */
  readonly order: Placed[] = Array.from({ length: MAX_PLAYERS }, (_, id) => ({ id, ms: null, share: 0, left: 0 }));
  count = 0;
  private readonly far = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  /** Per slot: they drive on without a place, behind everybody who has one (Two Drivers: a team that has lost its second one). */
  private readonly placeless = new Uint8Array(MAX_PLAYERS);
  private lastZ = Number.NaN;
  private lastMs = Number.NaN;
  private through = false;
  /** The gate was driven through just now, step by step (not: a page that begins beyond it, or a car put there). */
  crossed = false;
  private touchedAt = Number.NaN;

  /** A new run. */
  reset(): void {
    this.count = 0;
    this.far.fill(Number.NaN);
    this.lastZ = this.lastMs = this.touchedAt = Number.NaN;
    this.through = false;
  }

  /**
   * After each physics step of our own car at world z `z`: the run time it went through the gate, ms, in the step it does (or
   * in the first one after a reload beyond the gate); else NaN.
   */
  step(km: number, z: number, runMs: number): number {
    const gate = gateZ(km), from = this.lastZ, since = this.lastMs;
    this.lastZ = z;
    this.lastMs = runMs;
    this.crossed = false;
    if (km <= 0 || this.through || !(z >= gate) || !(runMs >= 0)) return Number.NaN;
    this.through = true;
    // Between the two steps, so 60 steps a second do not round the time (nor a car put somewhere else: then it is now).
    this.crossed = from < gate && z - from < 5 && runMs > since;
    return this.crossed ? since + ((runMs - since) * (gate - from)) / (z - from) : runMs;
  }

  /** Our car is somewhere else now (back on the road after a crash): what comes next is no way driven. */
  moved(): void {
    this.lastZ = this.lastMs = Number.NaN;
  }

  /** Our car touched the traffic (strict races). Behind the gate it no longer matters. */
  touch(nowMs: number): void {
    if (!this.through && Number.isNaN(this.touchedAt)) this.touchedAt = nowMs; // (the first one; none after it was told)
  }

  /** True once, when a touch counts (`nowMs` infinite: any touch so far, at the gate). */
  touchDue(nowMs: number): boolean {
    if (!(nowMs - this.touchedAt >= TOUCH_MS)) return false;
    this.touchedAt = Number.POSITIVE_INFINITY; // not again in this run
    return true;
  }

  begin(): void {
    this.count = 0;
  }

  /**
   * One who is in the race: `ms`, their time at the gate, if they have one; `z`, where their car is (NaN: not seen just now,
   * so where it was last). `placeless`: they count for nothing.
   */
  add(id: number, z: number, ms: number | undefined, km: number, placeless = false): void {
    if (this.count >= MAX_PLAYERS || id < 0 || id >= MAX_PLAYERS) return;
    this.placeless[id] = placeless ? 1 : 0;
    if (z === z) this.far[id] = z;
    const at = this.far[id], p = this.order[this.count++];
    p.id = id;
    p.ms = ms ?? null;
    p.share = at === at ? raceShare(at, id, km) : 0;
    p.left = ms !== undefined ? 0 : Math.max(0, gateZ(km) - (at === at ? at : 0));
  }

  /** The same where the place on the road is all that counts (Last one out): `share` is then the world z in km. */
  addAt(id: number, z: number): void {
    if (this.count >= MAX_PLAYERS || id < 0 || id >= MAX_PLAYERS) return;
    this.placeless[id] = 0;
    if (z === z) this.far[id] = z;
    const p = this.order[this.count++];
    p.id = id;
    p.ms = null;
    p.left = 0;
    p.share = this.far[id] === this.far[id] ? this.far[id] / 1000 : 0;
  }

  /** All are in: put them in order (a handful, nearly in order already). */
  end(): void {
    const a = this.order;
    for (let i = 1; i < this.count; i++) for (let j = i; j > 0 && (this.placeless[a[j].id] - this.placeless[a[j - 1].id] || compareStandings(a[j], a[j - 1])) < 0; j--) { const t = a[j]; a[j] = a[j - 1]; a[j - 1] = t; }
  }

  /** The place of a player, from 1; 0: not in the race. */
  placeOf(id: number): number {
    for (let i = 0; i < this.count; i++) if (this.order[i].id === id) return i + 1;
    return 0;
  }
}
