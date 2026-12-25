// P4 run events on the player's timeline: crash and claim events wait until the timeline (present for a
// driver, playback for riders and spectators) reaches their run time, are never dropped for being late,
// and outgoing claims are deduplicated, capped and paced for the room's per-socket limit.
import { describe, expect, it } from 'vitest';
import {
  CARS_KNOWN, CLAIM_SEND_PER_SECOND, ClaimSender, copyCrashEvent, newClaimEvent, newCrashEvent, remember, TimelineQueue, type CrashEventRecord,
} from '../../src/game/runEvents';
import { MAX_CLAIMS_PER_RUN, MAX_GONE_IDS, type BodyState, type CrashReport } from '../../src/net/protocol';

const body = (over: Partial<BodyState> = {}): BodyState => ({
  px: 1, py: 0.6, pz: 500, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0, ...over,
});
const report = (over: Partial<CrashReport> = {}): CrashReport => ({ ...body(), dx: 0, dy: 0, dz: 1, ...over });

it('of the cars that have left the schedule a page remembers the newest ones, more than the room can tell again', () => {
  const ids = new Set<number>();
  for (let id = 0; id < 5000; id++) remember(ids, id);
  expect([ids.size, ids.has(4999), ids.has(5000 - CARS_KNOWN), ids.has(4999 - CARS_KNOWN)]).toEqual([CARS_KNOWN, true, true, false]);
  expect(CARS_KNOWN).toBeGreaterThan(MAX_GONE_IDS + MAX_CLAIMS_PER_RUN);
});

describe('TimelineQueue', () => {
  it('hands out records in run-time order once the timeline reaches them', () => {
    const q = new TimelineQueue(4, newCrashEvent);
    q.push(300)!.car = 3;
    q.push(100)!.car = 1;
    q.push(200)!.car = 2;
    const seen: number[] = [];
    const take = (r: CrashEventRecord) => seen.push(r.car);
    q.drain(150, take);
    expect(seen).toEqual([1]);
    q.drain(1e9, take);
    expect(seen).toEqual([1, 2, 3]);
    expect(q.size).toBe(0);
  });

  it('never drops a late record (a claim must always be applied)', () => {
    const q = new TimelineQueue(4, newClaimEvent);
    q.push(1000)!.id = 9;
    const seen: number[] = [];
    q.drain(1000 + 60_000, (r) => seen.push(r.id));
    expect(seen).toEqual([9]);
  });

  it('a NaN timeline plays nothing yet', () => {
    const q = new TimelineQueue(4, newClaimEvent);
    q.push(0);
    let n = 0;
    q.drain(Number.NaN, () => n++);
    expect(n).toBe(0);
    expect(q.size).toBe(1);
  });

  it('refuses pushes beyond its capacity and reuses records after a drain', () => {
    const q = new TimelineQueue(2, newClaimEvent);
    const a = q.push(1);
    const b = q.push(2);
    expect(b).not.toBeNull();
    expect(q.push(3)).toBeNull();
    q.drain(10, () => {});
    const again = q.push(4);
    expect([a, b]).toContain(again); // records come from the pool, none are made after construction
  });

  it('remove takes one waiting record out, wherever it stands, and keeps the order of the rest', () => {
    const q = new TimelineQueue(4, () => ({ runMs: 0, tag: '' }));
    for (const [t, tag] of [[10, 'a'], [20, 'b'], [30, 'c']] as const) q.push(t)!.tag = tag;
    expect(q.remove((r) => r.tag === 'b')).toBe(true);
    expect(q.remove((r) => r.tag === 'x')).toBe(false);
    expect(q.size).toBe(2);
    for (const [t, tag] of [[5, 'd'], [40, 'e']] as const) q.push(t)!.tag = tag; // its place is free again
    expect(q.push(50)).toBeNull();
    const out: string[] = [];
    q.drain(100, (r) => out.push(r.tag));
    expect(out).toEqual(['d', 'a', 'c', 'e']);
  });

  it('clear empties it', () => {
    const q = new TimelineQueue(4, newClaimEvent);
    q.push(1);
    q.push(2);
    q.clear();
    expect(q.size).toBe(0);
    expect(q.push(3)).not.toBeNull();
  });
});

describe('crash event records', () => {
  it('copies the event without keeping references to the message', () => {
    const rec = newCrashEvent();
    const state = report({ pz: 777 });
    copyCrashEvent({ car: 2, at: 5000, runMs: 4000, seed: 42, state, occupants: [2, 5, 6], seats: [0, 1, 3] }, rec);
    state.pz = 0;
    expect(rec.state.pz).toBe(777);
    expect(rec.car).toBe(2);
    expect(rec.seed).toBe(42);
    expect(rec.count).toBe(3);
    expect(rec.occupants.slice(0, 3)).toEqual([2, 5, 6]);
    expect(rec.seats.slice(0, 3)).toEqual([0, 1, 3]);
  });

  it('keeps at most four occupants (a car has four seats)', () => {
    const rec = newCrashEvent();
    copyCrashEvent({ car: 0, at: 0, runMs: 0, seed: 0, state: report(), occupants: [0, 1, 2, 3, 4], seats: [0, 1, 2, 3, 3] }, rec);
    expect(rec.count).toBe(4);
  });
});

describe('ClaimSender', () => {
  const sent: [number, number, number][] = [];
  const send = (id: number, runMs: number, s: BodyState): boolean => { sent.push([id, runMs, s.pz]); return true; };

  it('paces below the room\'s 5 claims a second', () => {
    expect(CLAIM_SEND_PER_SECOND).toBe(4);
  });

  it('keeps a claim pending while the connection cannot take it, without using up the window', () => {
    sent.length = 0;
    const c = new ClaimSender();
    c.queue(1, 10, body());
    c.queue(2, 20, body());
    let open = false;
    const maybe = (id: number, runMs: number, s: BodyState): boolean => (open ? send(id, runMs, s) : false);
    c.flush(0, maybe);
    c.flush(100, maybe);
    expect(sent).toEqual([]);
    expect(c.pending).toBe(2);
    open = true;
    c.flush(200, maybe);
    expect(sent.map((s) => s[0])).toEqual([1, 2]);
    expect(c.pending).toBe(0);
  });

  it('the crash step forces out every pending claim, even with the window full', () => {
    sent.length = 0;
    const c = new ClaimSender();
    for (let i = 0; i < CLAIM_SEND_PER_SECOND + 3; i++) c.queue(i, 0, body());
    c.flush(0, send);
    expect(sent).toHaveLength(CLAIM_SEND_PER_SECOND);
    c.flush(10, send, true);
    expect(sent).toHaveLength(CLAIM_SEND_PER_SECOND + 3);
  });

  it('sends each traffic id once per run, at most CLAIM_SEND_PER_SECOND a second, the rest a little later', () => {
    sent.length = 0;
    const c = new ClaimSender();
    for (let i = 0; i < 7; i++) c.queue(100 + i, 1000 + i, body({ pz: i }));
    c.queue(100, 2000, body()); // already queued
    c.flush(0, send);
    expect(sent.map((s) => s[0])).toEqual([100, 101, 102, 103, 104].slice(0, CLAIM_SEND_PER_SECOND));
    c.flush(999, send);
    expect(sent).toHaveLength(CLAIM_SEND_PER_SECOND);
    c.flush(1000, send);
    expect(sent.map((s) => s[0])).toEqual([100, 101, 102, 103, 104, 105, 106]);
    expect(sent[6]).toEqual([106, 1006, 6]);
    c.queue(103, 3000, body()); // sent already this run
    c.flush(5000, send);
    expect(sent).toHaveLength(7);
  });

  it('goes on after any number of hits (endless respawns), each car once', () => {
    sent.length = 0;
    const c = new ClaimSender();
    for (let i = 0; i < 3 * MAX_CLAIMS_PER_RUN; i++) {
      expect(c.queue(i, i, body({ pz: i }))).toBe(true);
      expect(c.queue(i >> 1, i, body())).toBe(false);
      if (i % 5 === 4) c.flush(1000 * i, send, true);
    }
    c.flush(1e7, send, true);
    expect(sent).toEqual(Array.from({ length: 3 * MAX_CLAIMS_PER_RUN }, (_, i) => [i, i, i]));
    c.reset();
    expect(c.queue(0, 0, body())).toBe(true);
  });

  it('drops states the room would refuse, and lets no more than MAX_CLAIMS_PER_RUN wait', () => {
    sent.length = 0;
    const c = new ClaimSender();
    expect(c.queue(1, 0, body({ vx: Number.NaN }))).toBe(false);
    expect(c.queue(-1, 0, body())).toBe(false);
    expect(c.queue(1.5, 0, body())).toBe(false);
    for (let i = 0; i < MAX_CLAIMS_PER_RUN; i++) expect(c.queue(i, 0, body())).toBe(true);
    expect(c.queue(MAX_CLAIMS_PER_RUN, 0, body())).toBe(false);
  });

  it('copies the state when queued (the snapshot entry is reused next step)', () => {
    sent.length = 0;
    const c = new ClaimSender();
    const s = body({ pz: 123 });
    c.queue(5, 10, s);
    s.pz = 0;
    c.flush(0, send);
    expect(sent).toEqual([[5, 10, 123]]);
  });

  it('reset starts a new run (the same ids may be claimed again)', () => {
    sent.length = 0;
    const c = new ClaimSender();
    c.queue(5, 10, body());
    c.flush(0, send);
    c.reset();
    c.queue(5, 10, body());
    c.queue(6, 10, body());
    c.flush(0, send); // the pacing window restarts too
    expect(sent.map((s) => s[0])).toEqual([5, 5, 6]);
  });

  it('can drop what is still waiting (the car went out: the room would ignore it)', () => {
    sent.length = 0;
    const c = new ClaimSender();
    for (let i = 0; i < 8; i++) c.queue(i, 0, body());
    c.flush(0, send);
    c.dropPending();
    c.flush(5000, send);
    expect(sent).toHaveLength(CLAIM_SEND_PER_SECOND);
  });
});
