// Pass the Bomb in the room, as far as it stands by itself: who is still in it, who is drawn, what becomes of a hit, of a crash right in front
// of the bomb car and of whoever leaves, when it goes off, and what counts for the results. The rules themselves are in src/game/bomb.ts; the room
// (room.ts) calls this with what it hears, and does what follows from it to the cars.
//
// All that matters is in the state that is saved (`play.bomb`, and the counts in the players' records). What is in memory only, the places and
// the hits that are thought about, is a second old at most: a room that was asleep begins it anew. All times are run times, ms.
import {
  AFTER_ZERO_MS, BLAST_UP, BLOWN_MS, dodged, draw, DRAW_LEAD_MS, endHold, HIDDEN_FOR_MS, HIT_OLD_MS, HitJudge, holdNow, LATE_MS, leapBehind, pass, type BombState, type Hold, type Verdict, timeUp,
} from '../src/game/bomb';
import { HitPlaces } from '../src/game/hitPlaces';
import { decodeCarState, newCarStateRecord } from '../src/net/codec';
import { CAR_STATE_BYTES, MAX_PLAYERS, MAX_REPORTED_COORD, MAX_REPORTED_SPEED, type BodyMotion, type CrashReport, type RunInfo, type RunResult } from '../src/net/protocol';
import { DEFAULT_CAR } from '../src/vehicle/cars';
import { halfLength, halfWidth } from '../src/vehicle/shapes';
import type { PlayerRecord, RoomState } from './room';

/** `hit` messages, per socket: a limit of their own, so that a scrape neither gets lost nor uses up what a crash needs. Many more than that is a flood. */
export const HITS_PER_SECOND = 6;
export const HIT_BURST = 12;
export const HIT_ABUSE_DROPS = 5 * HITS_PER_SECOND;
/** Every such message starts with this (JSON.stringify keeps the order of `{ t: 'hit', ... }`). */
export const HIT_PREFIX = '{"t":"hit"';
/** A touch told of so long after the crash of one of the two may still have been before it: the two pages do not see each other at the very same place. */
const CRASH_SLACK_MS = 200;

const onRoad = (p: Readonly<PlayerRecord>): boolean => p.status === 'driving' || p.status === 'paused';

/** The hold that ended with a bang while the car it went off in is still on the road: its crash is on its way (null: there is none). They are out already. */
export function blownUp(st: Readonly<RoomState>): Hold | null {
  const b = st.play?.bomb, h = b !== undefined && b.holds.length > 0 ? b.holds[b.holds.length - 1] : null;
  if (h === null || h.bang !== true || st.outcomes[h.slot] !== null) return null;
  const p = st.players[h.slot];
  return p !== null && onRoad(p) ? h : null;
}

/** Whether `slot` is still in the round. */
export function inRound(st: Readonly<RoomState>, slot: number): boolean {
  const p = st.players[slot];
  return p !== null && onRoad(p) && st.outcomes[slot] === null && blownUp(st)?.slot !== slot;
}

/** How many are still in it. */
export function left(st: Readonly<RoomState>): number {
  let n = 0;
  for (let i = 0; i < MAX_PLAYERS; i++) if (inRound(st, i)) n++;
  return n;
}

/** The last ones went out together: whoever lasted longest (-1: nobody drove). */
export function lastedLongest(outcomes: readonly (Readonly<RunResult> | null)[]): number {
  let best = -1, most = -1;
  for (let i = 0; i < outcomes.length; i++) { const r = outcomes[i]; if (r !== null && r.timeMs > most) { most = r.timeMs; best = i; } }
  return best;
}

/** What the results of this mode say besides: written as somebody goes out or wins, for their record may be gone when the round is over. */
export function bombResult(b: Readonly<BombState>, p: Readonly<PlayerRecord>, r: RunResult): RunResult {
  if (p.passes) r.passes = p.passes;
  if (p.held) r.held = p.held;
  const h = b.holds[b.holds.length - 1];
  if (r.outcome === 'bombed' && h?.bang === true && h.slot === r.id) r.by = h.by;
  return r;
}

const within = (v: number, lim: number): number => (v > lim ? lim : v < -lim ? -lim : v);

/** How the car of `slot` blew up, from its last place in `frames` (one car state after the other); null: there is none. */
export function blast(frames: Uint8Array, slot: number): { state: CrashReport; after: BodyMotion } | null {
  const c = newCarStateRecord();
  if (!decodeCarState(new DataView(frames.buffer, frames.byteOffset + slot * CAR_STATE_BYTES, CAR_STATE_BYTES), c)) return null;
  const vx = within(c.vx, MAX_REPORTED_SPEED), vy = within(c.vy, MAX_REPORTED_SPEED), vz = within(c.vz, MAX_REPORTED_SPEED), v = Math.hypot(vx, vz);
  return {
    state: {
      px: within(c.px, MAX_REPORTED_COORD), py: c.py, pz: within(c.pz, MAX_REPORTED_COORD), qx: c.qx, qy: c.qy, qz: c.qz, qw: c.qw, vx, vy, vz, wx: c.wx, wy: c.wy, wz: c.wz,
      dx: v > 1 ? vx / v : 0, dy: 0, dz: v > 1 ? vz / v : 1,
    },
    after: { vx, vy: BLAST_UP, vz, wy: c.wy },
  };
}

export class BombRules {
  private readonly places = new HitPlaces();
  private readonly judge = new HitJudge((holder, slot, ms) => this.places.ahead(holder, slot, ms));
  private readonly zs = new Float64Array(MAX_PLAYERS);

  /** `crashedMs`: by slot, when the car last crashed or leapt (NaN: it has not, or the room has slept since). */
  constructor(private readonly state: () => RoomState | null, private readonly crashedMs: Float64Array) {}

  /** A run begins, or the room has been asleep in the middle of one. */
  begin(run: Readonly<RunInfo>): void {
    this.judge.clear();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const car = run.cars[i] ?? DEFAULT_CAR;
      this.places.clear(i);
      this.places.size(i, halfLength(car), halfWidth(car));
    }
  }

  /** The car of `slot` was here at `t`. */
  note(slot: number, t: number, x: number, z: number, vx: number, vz: number): void { this.places.note(slot, t, x, z, vx, vz); }

  /** It is back on the road, somewhere else. (Not as it crashes: a hit before that is still to be looked at.) */
  back(slot: number): void { this.places.clear(slot); }

  /** Whether the car of `slot` was on the road at `t`, or crashed no more than `slack` before. */
  private there(slot: number, t: number, slack: number): boolean {
    const st = this.state(), p = st === null ? null : st.players[slot];
    return st !== null && p !== null && inRound(st, slot) && (p.back === undefined || t >= p.back.ms || t < this.crashedMs[slot] + slack);
  }

  /** The room between two cars, for the judge. */
  private readonly gap = (a: number, b: number, ms: number): number => (this.there(a, ms, CRASH_SLACK_MS) && this.there(b, ms, CRASH_SLACK_MS) ? this.places.gap(a, b, ms) : Infinity);

  // ---------------------------------------------------------------- passes

  /** The page of `by` says that its car and that of `car` touched at `ms`. True: the bomb has gone over. */
  hear(st: RoomState, b: BombState, by: number, hit: Readonly<{ car: number; push: number; near?: true }>, ms: number, now: number): boolean {
    const h = holdNow(b);
    // (From long ago, or after the room has waited long enough for news from before zero.)
    if (h === null || now - ms > HIT_OLD_MS || now > h.zero + LATE_MS) return false;
    return this.goesTo(st, b, this.judge.hear(b, { by, car: hit.car, ms: Math.min(ms, now), push: hit.push, ...(hit.near ? { near: true } : {}) }, now, this.gap));
  }

  /** What has been thought about long enough. True: the bomb has gone over. */
  think(st: RoomState, b: BombState, now: number): boolean { return now >= this.judge.due() && this.goesTo(st, b, this.judge.late(b, now, this.gap)); }

  /** Somebody leaves the round: whatever is still thought about is decided first. True: the bomb has gone over. */
  decide(st: RoomState, b: BombState): boolean { return this.goesTo(st, b, this.judge.late(b, Infinity, this.gap)); }

  private goesTo(st: RoomState, b: BombState, v: Verdict | null): boolean {
    const h = holdNow(b);
    if (v === null || h === null) return false;
    this.count(st, h, v.ms);
    const p = st.players[h.slot];
    if (p !== null) p.passes = (p.passes ?? 0) + 1;
    pass(b, v.to, v.ms);
    return true;
  }

  /** How long somebody had it, for the results. */
  private count(st: RoomState, h: Readonly<Hold>, until: number): void {
    const p = st.players[h.slot], ms = Math.round(until - h.ms);
    if (p !== null && ms > (p.held ?? 0)) p.held = ms;
  }

  /** The driver of `slot` has crashed at `ms`. Right in front of the bomb car that is no way out: they get the bomb, a moment later (HitJudge.dodges). */
  crashed(st: RoomState, b: BombState, slot: number, ms: number, now: number): void {
    const at = Math.min(ms, now); // (a page's clock may be a little ahead)
    if (holdNow(b)?.slot === slot) this.judge.undodge(at); // (nobody runs from a bomb car that lies there)
    else this.dodge(st, b, slot, at, at, now);
  }

  /** The driver of `slot` has hidden their page: the same, by the newest place of theirs. */
  hid(st: RoomState, b: BombState, slot: number, now: number): void {
    const h = holdNow(b);
    if (h === null) return;
    const at = this.places.last(slot);
    if (now - at <= HIT_OLD_MS) this.dodge(st, b, slot, now, at, now);
  }

  /** `at`: when to look where the two were. */
  private dodge(st: RoomState, b: BombState, slot: number, ms: number, at: number, now: number): void {
    const h = holdNow(b), p = h === null ? null : st.players[h.slot];
    if (h === null || p === null || p.status !== 'driving' || !p.connected || now > h.zero + LATE_MS) return;
    // (Crashed, or in its leap, the bomb car was behind nobody.)
    if (!this.there(h.slot, ms, 0) || !this.there(slot, ms, CRASH_SLACK_MS)) return;
    const ahead = this.places.ahead(h.slot, slot, at);
    if (dodged(b, slot, ms, ahead)) this.judge.dodges(slot, ms, now);
    else if (ahead !== ahead && dodged(b, slot, ms, 0)) this.judge.dodges(slot, ms, now, false, at); // (the bomb car's places take longer to get here than the crash: it looks again)
  }

  // ---------------------------------------------------------------- the timer

  /** Whether the car of `slot` sends places right now: on the road, its page here and seen, and not lying there after a crash. */
  private sends(st: Readonly<RoomState>, slot: number, now: number): boolean {
    const p = st.players[slot], h = holdNow(st.play!.bomb!);
    // (The bomb car that would be back after zero stays away until it is decided.)
    return p !== null && p.status === 'driving' && p.connected && inRound(st, slot) && !(p.back !== undefined && (now < p.back.ms || (h?.slot === slot && p.back.ms >= h.zero)));
  }

  /** Nobody sends places: the room has to wake up by itself for what is due. */
  quiet(st: Readonly<RoomState>, now: number): boolean {
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.sends(st, i, now)) return false;
    return true;
  }

  /** The next moment at which something happens although nobody says anything (Infinity: there is none). */
  due(st: Readonly<RoomState>, b: Readonly<BombState>, now: number): number {
    const gone = blownUp(st), h = holdNow(b);
    let d = gone === null ? Infinity : gone.end! + BLOWN_MS;
    if (h !== null) d = Math.min(d, this.judge.due() < Infinity ? this.judge.due() : h.zero + (this.quiet(st, now) ? AFTER_ZERO_MS : LATE_MS));
    else if (b.next !== null) d = Math.min(d, b.next - DRAW_LEAD_MS);
    return d;
  }

  /** Whether it goes off now: zero is over, no hit from before it is thought about, and none is on its way any more. */
  goesOff(st: Readonly<RoomState>, b: Readonly<BombState>, now: number): boolean {
    const h = holdNow(b);
    if (h === null || now < h.zero + AFTER_ZERO_MS || this.judge.due() < Infinity) return false;
    if (now >= h.zero + LATE_MS) return true;
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.sends(st, i, now) && this.places.last(i) < h.zero + AFTER_ZERO_MS) return false;
    return true;
  }

  /** It goes off. */
  bang(st: RoomState, b: BombState, now: number): Hold | null {
    const h = holdNow(b);
    if (h === null) return null;
    this.count(st, h, h.zero);
    endHold(b, now, true);
    this.judge.clear();
    return h;
  }

  /** Whoever has it leaves the round at `ms` and takes it along (or they are the last one left): no bang. */
  takesAlong(st: RoomState, b: BombState, ms: number): void {
    const h = holdNow(b);
    if (h === null) return;
    this.count(st, h, ms);
    endHold(b, ms, false);
    this.judge.clear();
  }

  /** Somebody is drawn, by chance: whoever is in it. Their page hidden for a while: only if there is nobody else. True: somebody was. */
  draws(st: RoomState, b: BombState, run: Readonly<RunInfo>, now: number, chance: number): boolean {
    if (b.next === null || holdNow(b) !== null || now < b.next - DRAW_LEAD_MS || timeUp(b, now)) return false;
    const fits = (i: number, all: boolean): boolean => {
      const p = st.players[i];
      return p !== null && inRound(st, i) && (all || p.status === 'driving' || p.pausedSince === null || run.t0 + now - p.pausedSince < HIDDEN_FOR_MS);
    };
    for (const all of [false, true]) {
      let n = 0;
      for (let i = 0; i < MAX_PLAYERS; i++) if (fits(i, all)) n++;
      if (n === 0) continue;
      let k = chance % n;
      for (let i = 0; i < MAX_PLAYERS; i++) if (fits(i, all) && k-- === 0) {
        // (Never in the past: a room that was asleep would take time from them.)
        draw(b, i, Math.max(b.next, now));
        this.judge.clear();
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- R

  /**
   * Whom the bomb car of `slot` leaps behind (-1: not now). `zOf`: where a car is by now, NaN if it is not on the road. Whoever's page is
   * hidden or gone cannot be hit, so they neither keep the bomb car from it nor are they who it goes to, unless there is nobody else.
   */
  leap(st: Readonly<RoomState>, b: Readonly<BombState>, slot: number, now: number, zOf: (slot: number) => number): number {
    const h = holdNow(b);
    if (h === null || h.slot !== slot || now < h.ms || now >= h.zero || !this.sends(st, slot, now)) return -1;
    let any = false;
    for (let i = 0; i < MAX_PLAYERS; i++) { this.zs[i] = this.sends(st, i, now) ? zOf(i) : Number.NaN; if (i !== slot && this.zs[i] === this.zs[i]) any = true; }
    if (!any) for (let i = 0; i < MAX_PLAYERS; i++) if (i !== slot && st.players[i]?.status === 'paused' && this.there(i, now, 0)) this.zs[i] = zOf(i);
    return leapBehind(zOf(slot), this.zs, slot);
  }
}
