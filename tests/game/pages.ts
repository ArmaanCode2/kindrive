// Players' pages for tests of the modes: the real simulation, session, trackers and links in the real room, on made-up time,
// without a picture. Everybody keeps to a line and a speed; there is no traffic.
import { afterAll, vi } from 'vitest';
import { MultiplayerSession } from '../../src/game/multiplayer';
import { trafficOf, type RaceChoice } from '../../src/game/race';
import { Simulation, type SimInput } from '../../src/game/simulation';
import type { RoomConnection } from '../../src/net/contracts';
import { createMeshConnection } from '../../src/net/index';
import { START_DELAY_MS, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import { PHYSICS_DT } from '../../src/physics/physics';
import { ROAD } from '../../src/world/road';
import { steerToward } from '../../tools/driver';
import { RoomWorld } from '../net/roomWorld';

export const STEP = 1000 / 60;
export const MIDDLE = ROAD.laneOffset(1, -1);

export class Page {
  readonly sim = new Simulation(42);
  readonly session: MultiplayerSession;
  readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  conn!: RoomConnection;
  /** Frames run. */
  on = true;
  /** The line it keeps to, metres beside the middle of the road, and its speed, m/s. */
  lane = MIDDLE;
  speed = 0;

  constructor(readonly world: RoomWorld, readonly name: string, links = true) {
    const { sim } = this;
    sim.traffic.preStep = () => {};
    this.session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://room', nickname: name, clientId: `cid-${name}`, localNow: () => world.timers.now,
      host: {
        snapshot: sim.snapshot,
        startRun: (seed, slot, car, sky, race) => sim.restartRun(seed, slot, car, sky, trafficOf(race)),
        setBumps: (on) => { sim.setBumps(on); return sim.bumps; },
        setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
        syncRunTime: (s) => sim.syncRunTime(s),
        setPaused: (paused, s) => sim.setPaused(paused, s),
        restoreCar: (state) => sim.restoreCar(state),
      },
      createConnection: (o) => (this.conn = createMeshConnection({ ...o, timers: world.timers, WebSocketImpl: world.socketImpl(name), createPeer: links ? world.rtc.create : null })),
    });
    this.session.connect();
  }

  frame(steps: number): void {
    const { session, sim } = this;
    session.beforeSteps(true);
    if (session.viewing) sim.hostRagdolls(20);
    else for (let i = 0; i < steps; i++) {
      this.drive();
      sim.step(this.input);
      session.afterStep();
    }
    sim.takeShift();
    session.afterSteps(sim.snapshot.runTime - PHYSICS_DT / 2);
  }

  private drive(): void {
    const { sim, input } = this, q = sim.snapshot.carCurr, z = this.z, v = this.v, ahead = sim.road.pointAt(z + Math.max(10, 0.6 * v), this.lane), off = this.speed - v;
    input.steer = steerToward(q.x, z, q.qx, q.qy, q.qz, q.qw, ahead.x, ahead.z, 3);
    input.throttle = Math.min(1, Math.max(0, 0.25 + 0.4 * off));
    input.brake = off < -1 || this.speed === 0 ? Math.min(1, -0.2 * off) : 0;
  }

  get z(): number { return this.sim.worldZ(); }
  get v(): number { const v = this.sim.snapshot.velocity; return Math.hypot(v.x, v.z); }
  get room(): RoomSnapshot { return this.session.state.room!; }
  get me(): PlayerInfo { return this.room.players.find((p) => p.id === this.session.you)!; }
}

/** A room full of pages. */
export class Party {
  readonly world = new RoomWorld();
  readonly pages: Page[] = [];

  constructor() {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    this.world.rtc.delayMs = 25;
  }

  /** Everybody's frames, `steps` physics steps each, for so long. */
  async go(ms: number, each?: () => void, steps = 1): Promise<void> {
    for (let t = 0; t < ms - 1; t += steps * STEP) {
      for (const p of this.pages) if (p.on) p.frame(steps);
      each?.();
      await this.world.advance(steps * STEP);
    }
  }

  /** They join, the first one picks the mode, all get ready: at run time 0. */
  async start(race: RaceChoice, names: string[], links: (name: string) => boolean = () => true): Promise<Page[]> {
    for (const n of names) { this.pages.push(new Page(this.world, n, links(n))); await this.go(400, undefined, 3); }
    await this.go(3000, undefined, 3);
    this.pages[0].session.chooseRace(race);
    await this.go(1000, undefined, 3);
    await this.again();
    return this.pages;
  }

  /** Everybody ready in the lobby: the next run, at run time 0. */
  async again(): Promise<void> {
    for (const p of this.pages) if (!p.me.ready) p.session.toggleReady();
    await this.go(START_DELAY_MS + 400, undefined, 3);
  }

  dispose(): void {
    for (const p of this.pages) p.sim.dispose();
    vi.restoreAllMocks();
  }
}

/** A party that is cleared away when the file is done. */
export function party(): Party {
  const p = new Party();
  afterAll(() => p.dispose());
  return p;
}
