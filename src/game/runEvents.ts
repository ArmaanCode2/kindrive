// P4 run events on the player's own timeline (plan 5.9: drivers see the present, riders and spectators the
// playback time). A crash or a claim is stamped with its run time; it takes effect when this client's
// timeline reaches that time, so a viewer sees the car crash where the interpolated car actually is. Unlike
// the horn queue (timeline.ts) nothing is dropped for being late: a claim must always reach the schedule and
// a late crash still leaves a wreck. Fixed capacity, pooled records, sorted by run time; no allocation after
// construction. Also the outgoing claim pacing (the room drops more than 5 claims a second per socket).
import { isBodyState, MAX_CLAIMS_PER_RUN, MAX_TRAFFIC_ID, PASSENGER_SEATS, type BodyMotion, type BodyState, type CrashReport } from '../net/protocol';

const SEATS = PASSENGER_SEATS + 1;

export interface Timed {
  runMs: number;
}

export interface CrashEventRecord extends Timed {
  car: number;
  at: number;
  seed: number;
  state: CrashReport;
  /** Motion after the impact; only valid with `hasAfter`. */
  after: BodyMotion;
  hasAfter: boolean;
  /** It happened before this page came into the run (the room tells it again): only the wreck is left of it. */
  past: boolean;
  /** P5: it stands in for a version of the same crash that has played already (and is taken back): no second bang. */
  again: boolean;
  /** Occupants (player ids, driver first) and their seats; `count` are valid. */
  occupants: number[];
  seats: number[];
  count: number;
}

export interface ClaimEventRecord extends Timed {
  id: number;
  by: number;
  at: number;
  state: BodyState;
}

export const newBodyState = (): BodyState => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
});

export const newCrashReport = (): CrashReport => ({ ...newBodyState(), dx: 0, dy: 0, dz: 1 });

export function copyBodyState(from: BodyState, to: BodyState): void {
  to.px = from.px; to.py = from.py; to.pz = from.pz;
  to.qx = from.qx; to.qy = from.qy; to.qz = from.qz; to.qw = from.qw;
  to.vx = from.vx; to.vy = from.vy; to.vz = from.vz;
  to.wx = from.wx; to.wy = from.wy; to.wz = from.wz;
}

export function copyCrashReport(from: CrashReport, to: CrashReport): void {
  copyBodyState(from, to);
  to.dx = from.dx; to.dy = from.dy; to.dz = from.dz;
}

export function copyBodyMotion(from: BodyMotion, to: BodyMotion): void {
  to.vx = from.vx; to.vy = from.vy; to.vz = from.vz; to.wy = from.wy;
}

export const newCrashEvent = (): CrashEventRecord => ({
  runMs: 0, car: -1, at: 0, seed: 0, state: newCrashReport(), after: { vx: 0, vy: 0, vz: 0, wy: 0 }, hasAfter: false, past: false, again: false,
  occupants: new Array<number>(SEATS).fill(-1), seats: new Array<number>(SEATS).fill(-1), count: 0,
});

export const newClaimEvent = (): ClaimEventRecord => ({ runMs: 0, id: -1, by: -1, at: 0, state: newBodyState() });

export function copyCrashEvent(
  msg: { car: number; at: number; runMs: number; seed: number; state: CrashReport; after?: BodyMotion; occupants: readonly number[]; seats: readonly number[] },
  out: CrashEventRecord,
): void {
  out.car = msg.car;
  out.at = msg.at;
  out.runMs = msg.runMs;
  out.seed = msg.seed;
  copyCrashReport(msg.state, out.state);
  out.past = out.again = false;
  out.hasAfter = msg.after !== undefined;
  if (msg.after) copyBodyMotion(msg.after, out.after);
  const n = Math.min(SEATS, msg.occupants.length, msg.seats.length);
  for (let i = 0; i < n; i++) {
    out.occupants[i] = msg.occupants[i];
    out.seats[i] = msg.seats[i];
  }
  out.count = n;
}

export function copyClaimEvent(msg: { id: number; by: number; at: number; runMs: number; state: BodyState }, out: ClaimEventRecord): void {
  out.id = msg.id;
  out.by = msg.by;
  out.at = msg.at;
  out.runMs = msg.runMs;
  copyBodyState(msg.state, out.state);
}

/** So many traffic cars that have left the schedule a page remembers: nobody is near the older ones any more. More than the room can tell again after a lost connection. */
export const CARS_KNOWN = 2048;
/** One more of them. */
export function remember(ids: Set<number>, id: number): void {
  ids.add(id);
  if (ids.size > CARS_KNOWN) for (const oldest of ids) { ids.delete(oldest); return; }
}

/** What is known to be waiting of these: a few for each crash, and they are taken at once (a viewer's a few seconds later). */
export const WRECK_EVENTS = 96;

/** Records waiting for the timeline, earliest first. */
export class TimelineQueue<T extends Timed> {
  private readonly items: T[] = [];
  private readonly free: T[] = [];
  private count = 0;

  constructor(readonly capacity: number, create: () => T) {
    for (let i = 0; i < capacity; i++) this.free.push(create());
  }

  get size(): number {
    return this.count;
  }

  /** A record at run time `runMs` for the caller to fill, or null when full. */
  push(runMs: number): T | null {
    const rec = this.free.pop();
    if (!rec) return null;
    rec.runMs = runMs;
    // Insertion sort: events arrive almost in order.
    let i = this.count++;
    while (i > 0 && this.items[i - 1].runMs > runMs) {
      this.items[i] = this.items[i - 1];
      i--;
    }
    this.items[i] = rec;
    return rec;
  }

  /** As `push`, but when it is full the earliest record gives way (a hidden tab takes nothing out: what counts then is the newest). */
  pushNewest(runMs: number): T | null {
    if (this.free.length === 0 && this.count > 0) {
      const old = this.items[0];
      for (let i = 1; i < this.count; i++) this.items[i - 1] = this.items[i];
      this.count--;
      this.free.push(old);
    }
    return this.push(runMs);
  }

  /** Hand every record at or before `timelineMs` to `take`, earliest first, and recycle it. NaN: none. */
  drain(timelineMs: number, take: (rec: T) => void): void {
    if (!(timelineMs >= this.peekRunMs())) return;
    let n = 0;
    while (n < this.count && this.items[n].runMs <= timelineMs) n++;
    for (let i = 0; i < n; i++) take(this.items[i]);
    for (let i = 0; i < n; i++) this.free.push(this.items[i]);
    for (let i = n; i < this.count; i++) this.items[i - n] = this.items[i];
    this.count -= n;
  }

  /** Take the first record that `match` picks out of the queue; false if none is waiting. */
  remove(match: (rec: T) => boolean): boolean {
    for (let i = 0; i < this.count; i++) {
      if (!match(this.items[i])) continue;
      this.free.push(this.items[i]);
      this.count--;
      for (; i < this.count; i++) this.items[i] = this.items[i + 1];
      return true;
    }
    return false;
  }

  clear(): void {
    for (let i = 0; i < this.count; i++) this.free.push(this.items[i]);
    this.count = 0;
  }

  private peekRunMs(): number {
    return this.count > 0 ? this.items[0].runMs : Number.POSITIVE_INFINITY;
  }
}

/**
 * Claims sent per second: under the room's per-socket limit of 5 (more are dropped), with room for timer
 * jitter. A crash step's claims go out regardless (see ClaimSender.flush).
 */
export const CLAIM_SEND_PER_SECOND = 4;

interface OutClaim {
  id: number;
  runMs: number;
  state: BodyState;
}

/**
 * Outgoing claims (multiplayer drivers): one per traffic id per run, at most MAX_CLAIMS_PER_RUN waiting, paced to
 * CLAIM_SEND_PER_SECOND (a sliding one-second window), the rest sent as soon as the window allows. A claim
 * the connection can't take now (send returns false) stays first in line and costs no window. States are
 * copied (the snapshot's newHits entries are reused) and checked with the room's own validator.
 */
export class ClaimSender {
  /** The cars claimed in this run, the newest ones: with endless respawns there is no end to them. */
  private readonly ids = new Set<number>();
  /** A ring: `head` and `tail` only go up. */
  private readonly waiting: OutClaim[] = [];
  private head = 0;
  private tail = 0;
  /** Local times of the last CLAIM_SEND_PER_SECOND sends (ring). */
  private readonly sentAt = new Float64Array(CLAIM_SEND_PER_SECOND).fill(Number.NEGATIVE_INFINITY);
  private sentIndex = 0;

  constructor() {
    for (let i = 0; i < MAX_CLAIMS_PER_RUN; i++) this.waiting.push({ id: 0, runMs: 0, state: newBodyState() });
  }

  get pending(): number {
    return this.tail - this.head;
  }

  /** Queue a claim; false if it is a duplicate, invalid, or too many are waiting. */
  queue(id: number, runMs: number, state: BodyState): boolean {
    if (!Number.isInteger(id) || id < 0 || id > MAX_TRAFFIC_ID || !Number.isFinite(runMs) || !isBodyState(state)) return false;
    if (this.pending >= MAX_CLAIMS_PER_RUN || this.ids.has(id)) return false;
    remember(this.ids, id);
    const c = this.waiting[this.tail++ % MAX_CLAIMS_PER_RUN];
    c.id = id;
    c.runMs = runMs;
    copyBodyState(state, c.state);
    return true;
  }

  /**
   * Send what the window allows now (`force`: everything waiting, as on a crash step, when the room is
   * about to stop taking our claims). `send` returns false when the connection can't take it yet.
   */
  flush(nowMs: number, send: (id: number, runMs: number, state: BodyState) => boolean, force = false): void {
    while (this.head < this.tail) {
      // Unless forced: the oldest of the last N sends must be a second old.
      if (!force && nowMs - this.sentAt[this.sentIndex] < 1000) return;
      const c = this.waiting[this.head % MAX_CLAIMS_PER_RUN];
      if (!send(c.id, c.runMs, c.state)) return; // not now: keep it first in line
      this.head++;
      this.sentAt[this.sentIndex] = nowMs;
      this.sentIndex = (this.sentIndex + 1) % CLAIM_SEND_PER_SECOND;
    }
  }

  /** Forget what has not gone out yet (the car is out of the run: the room would ignore it). */
  dropPending(): void {
    this.head = this.tail;
  }

  /** A new run. */
  reset(): void {
    this.ids.clear();
    this.head = this.tail = 0;
    this.sentAt.fill(Number.NEGATIVE_INFINITY);
    this.sentIndex = 0;
  }
}
