// An hour of endless respawns with a full room, in fast time: hits and crashes by the hundred, each of them told to everybody, and
// nothing that grows with them: not what the room keeps, not what it writes, not what somebody hears who opens the page again.
import { describe, expect, it } from 'vitest';
import { CrashDirector, type DirectorContext } from '../../src/game/crashDirector';
import type { CrashSim } from '../../src/game/crashPorts';
import { MultiplayerSession } from '../../src/game/multiplayer';
import { CARS_KNOWN, ClaimSender } from '../../src/game/runEvents';
import { createSnapshot } from '../../src/game/snapshot';
import type { RoomConnection, RoomConnectionOptions } from '../../src/net/contracts';
import { BUILD_ID, CAR_STATE_BYTES, CAR_STATE_TYPE, MAX_GONE_IDS, type BodyState, type ServerMessage } from '../../src/net/protocol';
import { ghostWreckPose } from '../../src/render/ghostWreck';
import { Harness } from './harness';

const MINUTE = 60_000, STEP = 500, V = 40;
const body = (z: number): BodyState => ({ px: 0, py: 0.6, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: V, wx: 0, wy: 0, wz: 0 });
function frameAt(z: number, runMs: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, runMs, true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, V * 100, true);
  return b.buffer;
}

/** The page of somebody in that room: its session and what plays the crashes, without a car, a picture or a line of its own. */
class Listener {
  private readonly snapshot = createSnapshot(new Set());
  private readonly session: MultiplayerSession;
  private readonly director: CrashDirector;
  private readonly ctx: DirectorContext;
  private events!: RoomConnectionOptions['events'];
  private heard = 0;
  constructor(private readonly h: Harness) {
    const none = (): void => {}, sim: CrashSim = {
      crash: () => null, hardHit: () => 0, newHitCount: () => 0, newHit: () => { throw new Error('none'); }, ragdollCount: () => 0, ragdoll: () => { throw new Error('none'); }, ejectOccupants: () => [],
      releaseRagdoll: none, setRagdollCap: none, setFollowedRagdoll: none, hostRagdolls: none, stepRagdolls: none, applyClaim: none, isOffSchedule: () => false, wreckPose: () => false, wreckMotion: none,
    };
    this.director = new CrashDirector(sim, { hardHit: none, ownCrash: none, remoteCrash: none, ragdollOf: none });
    this.session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://x', nickname: 'L', clientId: 'cid-l', localNow: () => h.t,
      host: { snapshot: this.snapshot, startRun: none, setClockFrozen: none, syncRunTime: (s) => { this.snapshot.runTime = s; }, setPaused: none },
      createConnection: (o) => { this.events = o.events; return { state: 'open', clock: { synced: true, rttMs: 40, now: () => h.t, addSample: none }, room: null, you: -1, connect: none, close: none, sendControl: none, sendCarState: none, sendHeadState: none } as unknown as RoomConnection; },
    });
    this.session.connect();
    this.ctx = { solo: false, you: 0, runSeed: 1, runActive: true, ownSeats: [0], ownOccupants: [0], net: null, events: this.session, wreckModel: (s, t, rest, out, model) => ghostWreckPose(s, t, null, out, rest, null, model), carOf: () => 'brz', lastDrawnPose: () => false };
  }
  hear(sent: readonly (string | ArrayBuffer)[]): void {
    for (const d of sent) if (typeof d === 'string') { this.heard++; this.events.onMessage(JSON.parse(d) as ServerMessage); }
    this.session.beforeSteps(true);
    this.session.afterSteps(this.snapshot.runTime);
    this.ctx.you = this.session.you;
    this.director.frame(this.h.t, this.session.timelineMs(), this.ctx);
  }
  /** What it keeps as a list; how many cars it knows to have left the schedule. */
  look(): { lists: [string, number][]; cars: number } {
    const lists: [string, number][] = [];
    for (const [who, o] of Object.entries({ session: this.session, director: this.director, wrecks: this.director.wrecks, claims: (this.director as unknown as { claims: object }).claims })) for (const [name, v] of Object.entries(o)) if (v instanceof Map || v instanceof Set || Array.isArray(v)) lists.push([`${who}.${name}`, Array.isArray(v) ? v.length : v.size]);
    expect(this.heard).toBeGreaterThan(0);
    return { lists, cars: lists.find(([n]) => n === 'wrecks.claimed')![1] };
  }
}

describe('an hour of endless respawns with eight cars', () => {
  it('no hit is refused, no list grows, little is written, and whoever comes back to the room hears little', () => {
    const h = new Harness(), socks = Array.from({ length: 8 }, () => h.join(undefined, { build: BUILD_ID }));
    h.send(socks[0], { t: 'endless', endless: true });
    h.advance(11_000);
    for (const s of socks) h.send(s, { t: 'ready', ready: true });
    h.toT0();
    const hits = socks.map(() => new ClaimSender()), z = socks.map((_, i) => 100 * i), back = socks.map(() => 0), life = socks.map(() => 0);
    const heard = new Set<number>(), wrote = h.writes, alarms = h.setAlarms;
    const page = new Listener(h);
    page.hear(socks[7].sent);
    let id = 0, crashes = 0, told = 0, most = 0, what = '';
    /** Everything the room keeps as a list, but for the cars that have left the schedule: those have a limit of their own. */
    const lists = (): void => {
      for (const [name, v] of Object.entries(h.room)) {
        const n = v instanceof Map || v instanceof Set ? v.size : Array.isArray(v) ? v.length : 0, limit = name === 'cleared' || name === 'claimed' ? MAX_GONE_IDS + 256 : Infinity;
        expect(n, name).toBeLessThanOrEqual(limit);
        if (limit === Infinity && n > most) { most = n; what = name; }
      }
      for (const [name, n] of page.look().lists) expect(n, name).toBeLessThanOrEqual(CARS_KNOWN);
    };
    const late = (): number => { const s = h.join(socks[3].name, { build: BUILD_ID }), bytes = s.sent.reduce((n, d) => n + (typeof d === 'string' ? d.length : d.byteLength), 0); socks[3] = s; return bytes; };
    let first = 0;
    for (let t = STEP; t <= 60 * MINUTE; t += STEP) {
      h.advance(STEP);
      for (let i = 0; i < 8; i++) {
        if (t < back[i]) continue; // (it lies there)
        z[i] += (V * STEP) / 1000;
        h.frameFrom(socks[i], frameAt(z[i], t));
        const at = (t / STEP + 13 * i) % 120, send = (car: number, runMs: number, state: BodyState): boolean => { h.send(socks[i], { t: 'claim', id: car, runMs, state }); return true; };
        if (at % 11 === 5) expect(hits[i].queue(id++, t, body(z[i] + 3))).toBe(true);
        hits[i].flush(h.t, send, at === 119);
        if (at !== 119) continue;
        h.send(socks[i], { t: 'crash', runMs: t, state: { ...body(z[i]), dx: 0, dy: 0, dz: 1 }, ...(life[i] > 0 ? { life: life[i] } : {}) });
        const p = h.player(i)!;
        expect([p.status, p.back?.life]).toEqual(['driving', ++life[i]]);
        back[i] = p.back!.ms; z[i] -= 50; crashes++;
      }
      for (const d of socks[7].sent) if (typeof d === 'string' && d.includes('"claim"')) heard.add((JSON.parse(d) as { id: number }).id); else if (typeof d === 'string' && d.includes('"kind":"crash"')) told++;
      page.hear(socks[7].sent);
      for (const s of socks) { expect(s.closed).toBeNull(); s.clear(); }
      if (t % MINUTE === 0) lists();
      if (t === 5 * MINUTE) first = late();
    }
    expect([crashes, id]).toEqual([expect.any(Number), expect.any(Number)]);
    expect(page.look().cars).toBe(CARS_KNOWN); // (it has heard of them all, and has forgotten the oldest)
    expect(crashes).toBeGreaterThan(400); expect(id).toBeGreaterThan(4096);
    expect([heard.size, told]).toEqual([id, crashes]);
    expect(most, what).toBeLessThan(200);
    const last = late();
    expect(first).toBeLessThan(40_000); expect(last).toBeLessThan(40_000);
    expect(h.writes - wrote).toBeLessThan(200); // (one row every 20 s)
    expect(h.setAlarms - alarms).toBeLessThan(400);
  }, 120_000);
});
