// How much of today's free requests the rooms have used, and who is let in because of it (P8). Pure logic; the Durable
// Object around it (worker.ts, one for the whole game) gives it a clock and a place to save. Cloudflare's free plan allows
// 100,000 requests to Durable Objects a day (20 messages over a WebSocket count as one), and after that everything fails
// until midnight UTC. So the door closes a little before: rooms that are playing go on.

/** Free requests to Durable Objects a day. */
export const DAY_REQUESTS = 100_000;
/** From this share of them on: rooms that need the server send half as often; no new rooms; nobody new in the rooms there are. */
export const THRIFT_AT = 0.5, ROOMS_AT = 0.85, PLAYERS_AT = 0.95;
/** A room tells the gate each time it has used this many more. Every report is a request itself and one saved row. */
export const REPORT_EVERY = 100;
/** New rooms from everybody together: this many at once, then this many a minute. */
export const ROOMS_BURST = 100, ROOMS_PER_MINUTE = 40;
const DAY_MS = 86_400_000;

/** 0: open; 1: half used; 2: no new rooms; 3: nobody new. */
export type Level = 0 | 1 | 2 | 3;
export const OPEN: Level = 0, THRIFT: Level = 1, NO_ROOMS: Level = 2, NO_PLAYERS: Level = 3;

export interface GateState { day: number; used: number }
export interface GateDeps { now(): number; load(): GateState | undefined; save(state: GateState): void }

export const dayOf = (now: number): number => Math.floor(now / DAY_MS);

export function levelFor(used: number): Level {
  const share = used / DAY_REQUESTS;
  return share >= PLAYERS_AT ? NO_PLAYERS : share >= ROOMS_AT ? NO_ROOMS : share >= THRIFT_AT ? THRIFT : OPEN;
}

export class Gate {
  private state: GateState;
  private rooms = ROOMS_BURST;
  private roomsAt: number;

  constructor(private readonly deps: GateDeps) {
    this.roomsAt = deps.now();
    this.state = deps.load() ?? { day: dayOf(this.roomsAt), used: 0 };
  }

  /** Every question to the gate costs a request too. `sent`: what the Worker that asks has sent to rooms since it last asked. */
  level(sent = 0): Level {
    this.count(1 + believable(sent), sent > 0);
    return levelFor(this.state.used);
  }

  /** A room has used `requests` more. */
  report(requests: number): Level {
    this.count(1 + believable(requests), true);
    return levelFor(this.state.used);
  }

  /** Somebody wants a new room: the level, and whether they may have it. */
  create(sent = 0): { level: Level; ok: boolean } {
    const level = this.level(sent), now = this.deps.now();
    this.rooms = Math.min(ROOMS_BURST, this.rooms + (Math.max(0, now - this.roomsAt) * ROOMS_PER_MINUTE) / 60_000);
    this.roomsAt = now;
    if (level >= NO_ROOMS || this.rooms < 1) return { level, ok: false };
    this.rooms--;
    return { level, ok: true };
  }

  private count(n: number, save: boolean): void {
    const day = dayOf(this.deps.now());
    if (day !== this.state.day) this.state = { day, used: 0 };
    this.state.used += n;
    if (save) this.deps.save({ ...this.state });
  }
}

/** What asks is ours, but a number that is none must not close the game for a day. */
const believable = (n: number): number => (Number.isFinite(n) ? Math.min(Math.max(0, n), 25 * REPORT_EVERY) : 0);

/** What a room has used since it last told the gate. (Players coming in and new rooms are counted by the Worker: a room nobody ever made could not.) */
export class Usage {
  private messages = 0;
  private requests = 0;
  message(): void { this.messages++; }
  request(): void { this.requests++; }
  /** The number to report, once it is worth it (`last`: the room falls asleep now); 0: not yet. */
  due(last = false): number {
    const used = this.requests + this.messages / 20;
    if (used < (last ? REPORT_EVERY / 10 : REPORT_EVERY)) return 0;
    this.messages = this.requests = 0;
    return Math.round(used);
  }
}

/** Cloudflare's own words when the free requests or the free running time are used up. (Not just "exceeded": memory and processor limits are something else.) */
export const isDayOver = (err: unknown): boolean => /free tier/i.test(err instanceof Error ? err.message : String(err));
