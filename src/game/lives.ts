// Cars that come back on the road after a crash, in the middle of a run (endless respawns, co-pilot, police). A car then has several
// lives, numbered from 0. Between a crash and `back`, the run time the next life starts at, it is not there: not drawn, not
// bumped into, and places of it from that time are not believed. Whoever rides or watches sees the past, so every question
// is asked for a run time, and a crash stays known after the car has come back. No allocation after construction.
import { MAX_PLAYERS } from '../net/protocol';

/** Whoever comes back does so this far behind the place of the crash, m, and at half the speed they had just before it. */
export const COME_BACK_M = 50;
/** But not slower than this, m/s: as fast as the slow lane, or the traffic runs into them. */
export const COME_BACK_SLOWEST = 82 / 3.6;
export const speedBack = (before: number): number => Math.max(COME_BACK_SLOWEST, before / 2 || 0);

/** Lives remembered per car. The one before the last is over on everybody's screen when a new one begins. */
const KEPT = 4;

export class Lives {
  private readonly life = new Int32Array(MAX_PLAYERS * KEPT).fill(-1);
  /** When this life ended with a crash (NaN: it has not, or nobody told us). */
  private readonly crash = new Float64Array(MAX_PLAYERS * KEPT).fill(Number.NaN);
  /** When the life after it began, or will (NaN: not known, or never). */
  private readonly back = new Float64Array(MAX_PLAYERS * KEPT).fill(Number.NaN);
  private readonly over = new Uint8Array(MAX_PLAYERS * KEPT);
  /** 1: the life after it never begins, though the room goes on naming it. */
  private readonly last = new Uint8Array(MAX_PLAYERS * KEPT);
  /** This life ended with no crash: police who go back to the others from far behind (ComeBack.far) drive on until they leap there. */
  private readonly leap = new Uint8Array(MAX_PLAYERS * KEPT);
  /** When the newest life of each car began (-Infinity: the first one). */
  private readonly since = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);

  /** Life `life` of this car ended at `runMs`. False: known already. */
  crashed(slot: number, life: number, runMs: number): boolean {
    const i = this.at(slot, life);
    if (this.crash[i] === this.crash[i]) return false;
    this.crash[i] = runMs;
    return true;
  }

  /** Whether we know how life `life` of this car ended. */
  knows(slot: number, life: number): boolean {
    const i = slot * KEPT + (life % KEPT);
    return this.life[i] === life && this.crash[i] === this.crash[i];
  }

  /** That crash did not happen. */
  undo(slot: number, life: number): void {
    const i = this.at(slot, life);
    this.crash[i] = Number.NaN;
  }

  /** The room says: life `life` (1 or later) of this car begins at `runMs`. Told again and again. `far`: with a leap, not after a crash. */
  returns(slot: number, life: number, runMs: number, far = false): void {
    const i = this.at(slot, life - 1);
    if (this.last[i] === 1) return;
    this.back[i] = runMs;
    this.leap[i] = far ? 1 : 0;
    if (runMs > this.since[slot]) this.since[slot] = runMs;
  }

  /** Life `life` of this car never begins after all, whatever was said of it (Pass the Bomb: the bomb went off before). What ended the one before stays: a wreck lies there. */
  stays(slot: number, life: number): void {
    const from = slot * KEPT, i = this.at(slot, life - 1);
    this.last[i] = 1;
    if (this.back[i] !== this.back[i]) return;
    this.back[i] = Number.NaN;
    this.leap[i] = 0;
    let since = Number.NEGATIVE_INFINITY;
    for (let k = from; k < from + KEPT; k++) if (this.back[k] > since) since = this.back[k];
    this.since[slot] = since;
  }

  /** The car is not on the road at run time `t`: it crashed, and is not back yet. */
  gone(slot: number, t: number): boolean {
    for (let i = slot * KEPT, end = i + KEPT; i < end; i++) {
      if (this.life[i] < 0) continue;
      const crash = this.crash[i], back = this.back[i];
      if (crash === crash ? t >= crash && !(t >= back) : t < back && this.leap[i] === 0) return true;
    }
    return false;
  }

  /** The newest life of this car begins with a leap: until its first place there is known, the car is where it was before. */
  leapt(slot: number): boolean {
    for (let i = slot * KEPT, end = i + KEPT; i < end; i++) if (this.leap[i] === 1 && this.back[i] === this.since[slot]) return true;
    return false;
  }

  /** A crash of this car is still to come after run time `t` (so it is there at `t`, whatever became of it since). */
  crashesAfter(slot: number, t: number): boolean {
    for (let i = slot * KEPT, end = i + KEPT; i < end; i++) if (t < this.crash[i]) return true;
    return false;
  }

  /** When the newest life of this car began; -Infinity for one that never crashed. */
  newestSince(slot: number): number { return this.since[slot]; }

  /** The newest life we know of has ended, and no other one is announced. */
  down(slot: number): boolean {
    for (let i = slot * KEPT, end = i + KEPT; i < end; i++) if (this.crash[i] === this.crash[i] && this.back[i] !== this.back[i]) return true;
    return false;
  }

  /** Once, when run time `t` reaches the return of a car whose crash we know: when it came back (its wreck and its people are to go). -Infinity: no such news. */
  ended(slot: number, t: number): number {
    let last = Number.NEGATIVE_INFINITY;
    for (let i = slot * KEPT, end = i + KEPT; i < end; i++) {
      if (this.over[i] === 1 || !(t >= this.back[i]) || this.crash[i] !== this.crash[i]) continue;
      this.over[i] = 1;
      if (this.back[i] > last) last = this.back[i];
    }
    return last;
  }

  /** A new run. */
  clear(): void {
    this.life.fill(-1);
    this.crash.fill(Number.NaN);
    this.back.fill(Number.NaN);
    this.over.fill(0);
    this.leap.fill(0);
    this.last.fill(0);
    this.since.fill(Number.NEGATIVE_INFINITY);
  }

  /** The place of a life; an older one that had it is forgotten. */
  private at(slot: number, life: number): number {
    const i = slot * KEPT + (life % KEPT);
    if (this.life[i] !== life) {
      this.life[i] = life;
      this.crash[i] = this.back[i] = Number.NaN;
      this.over[i] = this.leap[i] = this.last[i] = 0;
    }
    return i;
  }
}
