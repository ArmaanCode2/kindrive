// Bumping all together: two pages with the real simulation, session, trackers and links, in the real room. One car drives
// into the other, and each page works out its own half.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerSession } from '../../src/game/multiplayer';
import { trafficOf } from '../../src/game/race';
import { BODY_ORIGIN_HEIGHT, Simulation, type SimInput } from '../../src/game/simulation';
import type { RoomConnection } from '../../src/net/contracts';
import { createMeshConnection } from '../../src/net/index';
import { START_DELAY_MS } from '../../src/net/protocol';
import { initPhysics, PHYSICS_DT } from '../../src/physics/physics';
import { Road, ROAD } from '../../src/world/road';
import { steerToward } from '../../tools/driver';
import { RoomWorld } from '../net/roomWorld';

beforeAll(async () => {
  await initPhysics();
});

const STEP = 1000 / 60, LANE = ROAD.laneOffset(1, -1);

/** Straight for a while from about `from` on. */
function straight(from: number): number {
  const road = new Road(42);
  for (let z = from; ; z += 5) {
    let most = 0;
    for (let d = 0; d <= 80; d += 10) most = Math.max(most, Math.abs(road.lateralBend(z + d)));
    if (most <= 0.0007) return z;
  }
}
const Z0 = straight(2600);

/** One player's page: what the game's frame loop does, without the picture. */
class Page {
  readonly sim = new Simulation(42);
  readonly session: MultiplayerSession;
  readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  conn!: RoomConnection;
  /** Frames run. */
  on = true;
  slot = -1;
  private steers = false;
  /** The line it keeps to, metres beside the middle of the road. */
  lane = LANE;

  constructor(w: RoomWorld, readonly name: string, links = true) {
    const { sim } = this;
    sim.traffic.preStep = () => {}; // no traffic
    this.session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://room', nickname: name, clientId: `cid-${name}`, localNow: () => w.timers.now,
      host: {
        snapshot: sim.snapshot,
        startRun: (seed, slot, car, sky, race, tune, traffic) => sim.restartRun(seed, slot, car, sky, trafficOf(race), tune, traffic),
        setBumps: (on) => { sim.setBumps(on); return sim.bumps; },
        setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
        syncRunTime: (s) => sim.syncRunTime(s),
        setPaused: (paused, s) => sim.setPaused(paused, s),
        restoreCar: (state) => sim.restoreCar(state),
      },
      createConnection: (o) => (this.conn = createMeshConnection({ ...o, timers: w.timers, WebSocketImpl: w.socketImpl(name), createPeer: links ? w.rtc.create : null })),
    });
    this.session.connect();
  }

  frame(steps: number): void {
    const { session, sim } = this;
    session.beforeSteps(true);
    if (session.viewing) sim.hostRagdolls(Z0);
    else {
      for (let i = 0; i < steps; i++) {
        this.steer();
        sim.step(this.input);
        session.afterStep();
      }
    }
    sim.takeShift();
    session.afterSteps(sim.snapshot.runTime - PHYSICS_DT / 2);
  }

  private steer(): void {
    const at = this.real(1), ahead = this.sim.road.pointAt(at.z + Math.max(10, 0.6 * this.speed), this.lane), q = this.sim.snapshot.carCurr;
    this.input.steer = this.steers ? steerToward(at.x, at.z, q.qx, q.qy, q.qz, q.qw, ahead.x, ahead.z, 3) : 0;
  }

  /** On the middle lane (or this line) at world z, at this speed. */
  place(z: number, speed: number, lane = LANE): void {
    this.lane = lane;
    const { road } = this.sim, p = road.levelAt(z, lane), x = p.x, y = p.y, t = road.tangent(z), yaw = Math.atan2(t.x, t.z);
    this.sim.restoreCar({
      px: x, py: y + BODY_ORIGIN_HEIGHT, pz: z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: Math.sin(yaw) * speed, vy: 0, vz: Math.cos(yaw) * speed, wx: 0, wy: 0, wz: 0,
    });
    this.steers = true;
  }

  /** Where our car really is, `alpha` of the way between the last two steps (world). */
  real(alpha: number): { x: number; z: number } {
    const { carPrev: a, carCurr: b, originZ } = this.sim.snapshot;
    return { x: a.x + (b.x - a.x) * alpha, z: a.z + (b.z - a.z) * alpha + originZ };
  }
  get speed(): number { const v = this.sim.snapshot.velocity; return Math.hypot(v.x, v.z); }
  /** `other`'s stand-in here. */
  standIn(other: Page) { return this.sim.bumps!.friends[other.slot]; }
}

describe('two cars in a room', () => {
  let w: RoomWorld;
  let all: Page[];
  let linkTexts: string[];
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    w = new RoomWorld();
    w.rtc.delayMs = 25;
    linkTexts = [];
    const carry = w.rtc.carry.bind(w.rtc);
    vi.spyOn(w.rtc, 'carry').mockImplementation((from, label, data, lossy) => {
      if (typeof data === 'string') linkTexts.push(data);
      carry(from, label, data, lossy);
    });
  });
  afterEach(() => {
    for (const p of all) p.sim.dispose();
    vi.restoreAllMocks();
  });

  async function go(ms: number, each?: () => void, steps = 1): Promise<void> {
    for (let t = 0; t < ms - 1; t += steps * STEP) {
      for (const p of all) if (p.on) p.frame(steps);
      each?.();
      await w.advance(steps * STEP);
    }
  }
  /** Everybody drives, 5.5 s into a run in clear weather. The first name leads the room. */
  async function start(bumping: boolean, names = ['Ann', 'Ben'], links: (name: string) => boolean = () => true): Promise<void> {
    all = [];
    for (const n of names) { all.push(new Page(w, n, links(n))); await go(400, undefined, 3); }
    await go(3000, undefined, 3);
    all[0].session.chooseSky({ weather: 'clear', time: 'day' });
    if (bumping) all[0].session.chooseBumping(true);
    await go(1000, undefined, 3);
    expect(all.map((p) => p.session.bumping)).toEqual(all.map(() => bumping));
    for (const p of all) p.session.toggleReady();
    await go(START_DELAY_MS + 5700, undefined, 3);
    for (const p of all) p.slot = p.session.you;
    expect(all.map((p) => p.session.driving)).toEqual(all.map(() => true));
    expect(all.map((p) => p.sim.bumps !== null)).toEqual(all.map(() => bumping));
  }
  const bumpTexts = () => linkTexts.filter((t) => t.includes('"k":"bump"'));

  it('one drives into the other: both pages feel it, each for its own car, and draw the other where it is touched', async () => {
    await start(true);
    const [a, b] = all;
    a.place(Z0, 31); b.place(Z0 + 24, 25);
    let t = 0, most = 0, change = 0;
    const last = [Number.NaN, Number.NaN];
    await go(5000, () => {
      if ((t += STEP) < 1000) return; // (put there from far away: news first)
      [[a, b], [b, a]].forEach(([me, other], i) => {
        const r = me.session.remotes[other.slot], real = other.real(0.5);
        expect(r.visible).toBe(true);
        const off = r.pose.pz - real.z;
        most = Math.max(most, Math.abs(off), Math.abs(r.pose.px - real.x));
        if (last[i] === last[i]) change = Math.max(change, Math.abs(off - last[i]));
        last[i] = off;
      });
    });
    expect(a.standIn(b).touches).toBeGreaterThan(0);
    expect(b.standIn(a).touches).toBeGreaterThan(0);
    expect(a.speed - b.speed).toBeLessThan(2.5); // (6 m/s before)
    expect(most).toBeLessThan(0.6);
    expect(change).toBeLessThan(0.2); // no jump, from one picture to the next
    expect(all.map((p) => p.sim.snapshot.crash)).toEqual([null, null]);
    expect(all.map((p) => p.session.driving)).toEqual([true, true]);
    expect(bumpTexts().length).toBeGreaterThan(0); // each told the other, and the room heard nothing of it
    expect(w.sent.some((s) => typeof s.data === 'string' && s.data.includes('"k":"bump"'))).toBe(false);
  });

  it('with the switch off one drives through the other as ever', async () => {
    await start(false);
    const [a, b] = all;
    a.place(Z0, 31); b.place(Z0 + 14, 25);
    await go(5000);
    expect(a.real(1).z).toBeGreaterThan(b.real(1).z + 5);
    expect(a.speed - b.speed).toBeGreaterThan(2.5);
    expect(bumpTexts()).toEqual([]);
  });

  it('one drives through a friend who is reached through the room only', async () => {
    await start(true, ['Ann', 'Cat'], (n) => n !== 'Cat');
    const [a, c] = all;
    a.place(Z0, 31); c.place(Z0 + 14, 25);
    await go(5000, () => {
      expect(a.standIn(c).solid).toBe(false);
      expect(c.standIn(a).solid).toBe(false);
    });
    expect(a.standIn(c).friend).toMatchObject({ inRun: true, direct: false });
    expect(a.real(1).z).toBeGreaterThan(c.real(1).z + 5);
    expect(a.speed - c.speed).toBeGreaterThan(2.5);
  });

  it('a touch that only the friend felt: our car gets the push it missed', async () => {
    await start(true);
    const [a, b] = all;
    a.place(Z0, 25); b.place(Z0, 25, LANE - 2.3);
    await go(1200);
    expect(b.standIn(a).solid).toBe(true);
    expect(b.standIn(a).touches).toBe(0);
    const ahead = b.real(1).z - a.real(1).z, runMs = Math.round(a.session.runMs());
    a.conn.sendBump!({ t: 'bump', car: b.slot, runMs, jx: 0, jy: 0, jz: 1.5 * b.sim.car.spec.mass, px: 0, py: 0, pz: 0 });
    await go(1000);
    expect(b.sim.bumps!.notesUsed).toBe(1);
    expect(b.real(1).z - a.real(1).z).toBeGreaterThan(ahead + 0.6);
    expect(a.sim.bumps!.notesUsed).toBe(0);
  });

  it('one pushes the other against the rail: on both pages the cars stand where they are, not inside each other or the rail', async () => {
    await start(true);
    const [a, b] = all, rail = -(ROAD.outerEdge + 0.2 - 0.9);
    a.place(Z0, 25, rail + 0.4); b.place(Z0, 25, rail + 3);
    await go(1200);
    b.lane = rail - 1; // steers right into the other one
    let deep = 0, longest = 0, off = 0;
    await go(3000, () => {
      const [p, q] = [a.real(1), b.real(1)], { road } = a.sim, gap = Math.abs(road.offsetAt(p.x, p.z) - road.offsetAt(q.x, q.z)) - 1.8;
      deep = gap < -0.35 ? deep + STEP : 0;
      longest = Math.max(longest, deep);
      const seen = b.session.remotes[a.slot], real = a.real(0.5);
      off = Math.max(off, Math.abs(road.offsetAt(seen.pose.px, seen.pose.pz) - road.offsetAt(real.x, real.z)));
    });
    expect(b.standIn(a).touches).toBeGreaterThan(0);
    expect(longest).toBeLessThan(150);
    expect(off).toBeLessThan(0.5);
    expect(all.map((p) => p.sim.snapshot.crash)).toEqual([null, null]);
  });

  it('a friend who leans on us and is gone the next moment: no jolt, and nobody there any more', async () => {
    await start(true);
    const [a, b] = all;
    a.place(Z0, 25); b.place(Z0 + 6, 25);
    a.input.throttle = 1;
    b.input.brake = 0.1;
    await go(2500);
    expect(a.standIn(b).touches).toBeGreaterThan(0);
    b.on = false;
    b.session.close();
    let was = a.speed, jolt = 0;
    await go(1500, () => { jolt = Math.max(jolt, Math.abs(a.speed - was)); was = a.speed; });
    expect(jolt).toBeLessThan(0.7);
    expect(a.standIn(b).solid).toBe(false);
    expect(a.sim.snapshot.crash).toBeNull();
  });

  it('nobody bumps into a hidden tab, nor into the ghost that comes back from it', async () => {
    await start(true);
    const [a, b] = all;
    a.place(Z0 + 12, 25); b.place(Z0, 25);
    await go(1000);
    expect(a.standIn(b).solid).toBe(true);
    b.on = false;
    b.session.setHidden(true);
    await go(400);
    expect(a.standIn(b).solid).toBe(false);
    b.on = true;
    b.session.setHidden(false);
    a.input.throttle = b.input.throttle = 0.3; // (he lost some speed: he stays behind her, and near)
    await go(1500);
    expect([a.standIn(b).solid, b.standIn(a).solid]).toEqual([false, false]);
    await go(3000);
    expect([a.standIn(b).solid, b.standIn(a).solid]).toEqual([true, true]);
  });

  it('whoever leaves the car, or watches, touches nobody', async () => {
    await start(true);
    const [a, b] = all;
    a.place(Z0, 25); b.place(Z0 + 10, 25);
    await go(1000);
    expect(a.standIn(b).solid).toBe(true);
    b.session.leaveCar();
    await go(1500);
    expect(b.session.viewing).toBe(true);
    expect(a.standIn(b)).toMatchObject({ solid: false, friend: { inRun: false } });
    expect(b.sim.bumps!.friends.some((f) => f.solid || f.friend.inRun)).toBe(false);
    expect(b.session.remotes[a.slot].visible).toBe(true); // still sees the other drive
  });

  it('a reload in the middle comes back into the same run with bumping on; the next run is as the leader has it by then', async () => {
    await start(true);
    const [a, b] = all;
    a.session.chooseBumping(false);
    b.on = false;
    b.session.close();
    b.sim.dispose();
    await go(500, undefined, 3);
    const again = all[1] = new Page(w, 'Ben');
    await go(3000, undefined, 3);
    expect(again.session.you).toBe(1);
    expect(again.session.driving).toBe(true);
    expect(again.session.bumping).toBe(false);
    expect(again.sim.bumps).not.toBeNull();
    await go(3000, undefined, 3);
    for (const p of all) p.session.toggleRestart();
    for (let i = 0; i < 40 && a.session.state.room?.run?.runId !== 2; i++) await go(500, undefined, 3);
    await go(START_DELAY_MS + 1000, undefined, 3);
    expect(all.map((p) => [p.session.appliedRunId, p.session.driving, p.sim.bumps])).toEqual([[2, true, null], [2, true, null]]);
  });
});
