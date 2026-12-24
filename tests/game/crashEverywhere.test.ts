// Phase 5, step 6, all together: real sessions and crash directors for four players in the real room, the links
// between three of them, one with the way through the room only. Whoever crashes, everybody ends up with the same
// ragdolls, each thrown once, whichever copy of the crash came first.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrashDirector, type DirectorContext } from '../../src/game/crashDirector';
import type { CrashSim, RagdollState, SimCrash } from '../../src/game/crashPorts';
import { MultiplayerSession } from '../../src/game/multiplayer';
import { createSnapshot, type SimSnapshot } from '../../src/game/snapshot';
import { createMeshConnection } from '../../src/net/index';
import { START_DELAY_MS, type CrashReport } from '../../src/net/protocol';
import { ghostWreckPose } from '../../src/render/ghostWreck';
import { RoomWorld } from '../net/roomWorld';

const SPEED = 30;

class Sim implements CrashSim {
  state: SimCrash | null = null;
  readonly ragdolls: RagdollState[] = [];
  /** Every throw, as what decides how the bodies fly. */
  readonly thrown: string[] = [];
  private id = 0;
  crash() { return this.state; }
  hardHit() { return 0; }
  newHitCount() { return 0; }
  newHit(): never { throw new Error('none'); }
  ragdollCount() { return this.ragdolls.length; }
  ragdoll(i: number) { return this.ragdolls[i]; }
  ejectOccupants(crash: CrashReport, seed: number, seats: number[]): number[] {
    this.thrown.push(`${seed} at ${crash.pz} with ${[...seats].sort().join()}`);
    return seats.map((seat) => { this.ragdolls.push({ id: ++this.id, seat, parts: [] }); return this.id; });
  }
  releaseRagdoll(id: number) { const i = this.ragdolls.findIndex((r) => r.id === id); if (i >= 0) this.ragdolls.splice(i, 1); }
  setRagdollCap() {} setFollowedRagdoll() {} hostRagdolls() {} stepRagdolls() {} applyClaim() {}
  isOffSchedule() { return false; }
  wreckPose() { return false; } wreckMotion() {}
}

class Player {
  readonly snapshot: SimSnapshot = createSnapshot(new Set());
  readonly sim = new Sim();
  readonly director: CrashDirector;
  readonly session: MultiplayerSession;
  readonly bangs: number[] = [];
  private readonly ctx: DirectorContext;
  constructor(private readonly w: RoomWorld, readonly name: string, links: boolean) {
    this.director = new CrashDirector(this.sim, { hardHit() {}, ownCrash() {}, remoteCrash: (car) => this.bangs.push(car), ragdollOf() {} });
    this.session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://room', nickname: name, clientId: `cid-${name}`, localNow: () => w.timers.now,
      host: { snapshot: this.snapshot, startRun() {}, setClockFrozen() {}, syncRunTime: (s) => { this.snapshot.runTime = s; }, setPaused() {}, restoreCar() {} },
      createConnection: (o) => createMeshConnection({ ...o, timers: w.timers, WebSocketImpl: w.socketImpl(name), createPeer: links ? w.rtc.create : null }),
    });
    this.ctx = { solo: false, you: 0, runSeed: 0, runActive: true, ownSeats: [0], ownOccupants: [0], net: this.session, events: this.session, wreckModel: (s, t, rest, out, model) => ghostWreckPose(s, t, null, out, rest, null, model), carOf: () => 'brz', lastDrawnPose: () => false };
    this.session.connect();
  }
  get conn() { return (this.session as unknown as { conn: ReturnType<typeof createMeshConnection> }).conn; }
  frame(): void {
    const s = this.session, snap = this.snapshot;
    s.beforeSteps(true);
    snap.tick += 3;
    snap.carCurr.z = 20 + SPEED * Math.max(0, snap.runTime);
    snap.velocity.z = SPEED;
    const c = this.ctx;
    c.you = Math.max(0, s.you);
    c.runSeed = s.timelineSeed;
    const riders = (s.state.room?.players ?? []).filter((p) => p.status === 'riding' && p.seat?.car === c.you).sort((x, y) => x.seat!.seat - y.seat!.seat);
    c.ownSeats = [0, ...riders.map((p) => p.seat!.seat)];
    c.ownOccupants = [c.you, ...riders.map((p) => p.id)];
    if (s.driving) this.director.afterStep(this.w.timers.now, c, snap.runTime * 1000);
    s.afterSteps(snap.runTime);
    this.director.frame(this.w.timers.now, s.timelineMs(), c);
  }
  crash(over: Partial<SimCrash> = {}): void {
    const z = this.snapshot.carCurr.z;
    this.sim.state = {
      px: 0, py: 0, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: SPEED, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
      runMs: Math.round(this.snapshot.runTime * 1000), after: { vx: 0, vy: 0, vz: 6, wy: 0.2 }, ...over,
    };
  }
}

describe('a crash, seen by everybody', () => {
  let w: RoomWorld;
  let all: Player[];
  beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => {}); w = new RoomWorld(); w.roomMs = 600; });
  afterEach(() => vi.restoreAllMocks());

  /** Ann (driver), Ben (driver), Cat (rides with Ann, seat 2), Dan (driver, no links). */
  async function start(): Promise<void> {
    all = ['Ann', 'Ben', 'Cat', 'Dan'].map((n) => new Player(w, n, n !== 'Dan'));
    await go(6000);
    all[2].session.chooseRole('passenger', { car: 0, seat: 2 });
    await go(1500);
    for (const p of all) p.session.toggleReady();
    await go(1300 + START_DELAY_MS + 4000);
    expect(all.map((p) => p.session.viewMode)).toEqual(['drive', 'drive', 'ride', 'drive']);
  }
  async function go(ms: number, each?: () => void): Promise<void> {
    for (let t = 0; t < ms; t += 50) { for (const p of all) p.frame(); await w.advance(50); each?.(); }
  }
  const throws = () => all.map((p) => p.sim.thrown);

  it('the same throw on every screen, once each; the linked ones see it a second earlier than the one without a link', async () => {
    await start();
    all[0].crash();
    const at: number[] = [];
    const t0 = w.timers.now;
    await go(4000, () => all.forEach((p, i) => { if (p.sim.thrown.length && at[i] === undefined) at[i] = w.timers.now - t0; }));
    const own = all[0].sim.thrown[0];
    expect(own).toMatch(/with 0,2$/);
    expect(throws()).toEqual([[own], [own], [own], [own]]);
    expect(at[1]).toBeLessThanOrEqual(150);
    expect(at[3]).toBeGreaterThanOrEqual(1200);
    expect(all.map((p) => p.sim.ragdolls.length)).toEqual([2, 2, 2, 2]);
    expect(all[1].bangs).toEqual([0]);
    expect(all[2].director.flow.source).toBe('ride'); // Cat flew with the car
    await go(10_000);
    expect(throws()).toEqual([[own], [own], [own], [own]]);
    expect(w.hub.player(0)?.status).toBe('out');
  });

  it('the room changes the report (its place is far off): everybody ends with the room\'s version', async () => {
    await start();
    // Ann's page tells her friends a place 25 m from the one it tells the room.
    const mesh = (all[0].conn as unknown as { mesh: { sendText(s: number, t: string): boolean } }).mesh;
    const text = mesh.sendText.bind(mesh);
    mesh.sendText = (slot, t) => { const v = JSON.parse(t); v.state.pz += 25; return text(slot, JSON.stringify(v)); };
    all[0].crash();
    await go(4000);
    const right = all[3].sim.thrown[0];
    for (const i of [1, 2]) {
      expect(all[i].sim.thrown).toHaveLength(2);
      expect(all[i].sim.thrown[1]).toBe(right);
      expect(all[i].sim.ragdolls).toHaveLength(2); // the first ones are gone
    }
    expect(all[1].bangs).toEqual([0]);
    expect(all[2].director.flow.cameraOnRagdoll).toBe(true);
  });

  it('a crash told only to friends, never to the room: taken back, the car drives on for them, the rider sits in it', async () => {
    await start();
    const mesh = (all[0].conn as unknown as { mesh: { sendText(s: number, t: string): boolean } }).mesh;
    const z = all[0].snapshot.carCurr.z;
    const state = { px: 0, py: 0, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: SPEED, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
    for (const slot of [1, 2]) mesh.sendText(slot, JSON.stringify({ k: 'crash', run: 1, runMs: Math.round(all[0].snapshot.runTime * 1000), state }));
    await go(1000);
    expect(all[1].sim.ragdolls).toHaveLength(2);
    expect(all[1].session.remotes[0].visible).toBe(false);
    await go(9000);
    expect(all[1].sim.ragdolls).toHaveLength(0);
    expect(all[1].director.wrecks.hasPlayer(0)).toBe(false);
    expect(all[1].session.remotes[0].visible).toBe(true);
    expect(all[2].director.flow.crashed).toBe(false);
    expect(all[2].session.viewMode).toBe('ride');
    expect(all[3].sim.thrown).toEqual([]);
    expect(w.hub.player(0)?.status).toBe('driving');
  });

  it('two crash in the same moment, and the last one ends the run: everybody has every throw once', async () => {
    await start();
    all[0].crash();
    all[1].crash();
    await go(3000);
    all[3].crash();
    await go(5000);
    const sorted = throws().map((t) => [...t].sort());
    expect(sorted[0]).toHaveLength(3);
    for (const t of sorted) expect(t).toEqual(sorted[0]);
    expect(w.hub.room.snapshot()?.phase).toBe('lobby');
  });
});
