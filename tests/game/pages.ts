// Players' pages for tests of the modes: the real simulation, session, trackers and links in the real room, on made-up time,
// without a picture. Everybody keeps to a line and a speed; there is no traffic.
import { afterAll, vi } from 'vitest';
import { CrashDirector, type DirectorContext } from '../../src/game/crashDirector';
import { SimulationCrashApi } from '../../src/game/crashPorts';
import { MultiplayerSession, type SessionOptions } from '../../src/game/multiplayer';
import { trafficOf, type RaceChoice } from '../../src/game/race';
import { Simulation, type SimInput } from '../../src/game/simulation';
import type { RoomConnection, RoomConnectionEvents } from '../../src/net/contracts';
import { createMeshConnection } from '../../src/net/index';
import { START_DELAY_MS, type PlayerInfo, type RoomSnapshot, type ServerMessage } from '../../src/net/protocol';
import { GROUP, groups, PHYSICS_DT, RAPIER } from '../../src/physics/physics';
import { ghostWreckPose } from '../../src/render/ghostWreck';
import type { TrafficLevel } from '../../src/traffic/conveyor';
import { placeBack, placeWith } from '../../src/traffic/roomiest';
import { ROAD } from '../../src/world/road';
import { steerToward } from '../../tools/driver';
import { RoomWorld } from '../net/roomWorld';

export const STEP = 1000 / 60;
/** One way, ms, between the pages and to the room: `KINDRIVE_LAG_MS=300 vitest run tests/game/chaseRoom.test.ts` plays the same tests on a slow line. */
export const LAG = Number(process.env.KINDRIVE_LAG_MS ?? 0);
export const MIDDLE = ROAD.laneOffset(1, -1);

export class Page {
  readonly sim = new Simulation(42);
  readonly session: MultiplayerSession;
  readonly input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  conn!: RoomConnection;
  /** What the session last put on the simulation: the traffic of a run follows from it. */
  given: { seed: number; race: RaceChoice; traffic: TrafficLevel } | null = null;
  /** Frames run. */
  on = true;
  /** The line it keeps to, metres beside the middle of the road, and its speed, m/s. */
  lane = MIDDLE;
  speed = 0;
  /** A steering key that is held (1: left), instead of keeping to the line; null: none. */
  key: number | null = null;
  /** Two Drivers, in the seat with the pedals: what this player presses. With a `speed` they keep the car at it, by what they see of it. */
  readonly foot: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  /** What this tab keeps over a reload. */
  readonly tab: Map<string, string>;
  /** Our own crash and those of the others, as the game plays them (without the picture). */
  readonly director: CrashDirector;
  /** Own crashes the simulation has reported. */
  crashes = 0;
  private readonly ctx: DirectorContext;

  constructor(readonly world: RoomWorld, readonly name: string, readonly links = true, tab = new Map<string, string>(), menu: Pick<SessionOptions, 'sky' | 'traffic'> = {}) {
    const { sim } = this;
    this.tab = tab;
    this.director = new CrashDirector(new SimulationCrashApi(sim), { hardHit: () => {}, ownCrash: () => { this.crashes++; }, remoteCrash: () => {}, ragdollOf: () => {} });
    this.ctx = {
      solo: false, you: 0, runSeed: 0, runActive: false, ownSeats: [0], ownOccupants: [0], net: null, events: null, carOf: () => 'brz', lastDrawnPose: () => false,
      wreckModel: (s, t, rest, out, model) => ghostWreckPose(s, t, (z) => sim.road.elevation(z), out, rest, (z) => sim.road.lateral(z), model),
    };
    sim.traffic.preStep = () => {};
    this.session = new MultiplayerSession({
      code: 'ABC234', url: 'ws://room', nickname: name, clientId: `cid-${name}`, localNow: () => world.timers.now, ...menu,
      host: {
        snapshot: sim.snapshot,
        startRun: (seed, slot, car, sky, race, tune, traffic) => { this.given = { seed, race, traffic }; sim.restartRun(seed, slot, car, sky, trafficOf(race), tune, traffic); this.director.resetRun(); },
        retune: (tune, ghost) => sim.retune(tune, ghost),
        blowUp: () => { sim.blowUp(); },
        comeBack: (z, speed, beside, ghostMs) => {
          const p = beside === undefined ? null : this.session.remotes[beside].pose;
          const at = p ? placeWith(sim.trafficSeed, sim.runTime, z, sim.road.offsetAt(p.px, p.pz), this.session.turnBack()) : placeBack(sim.trafficSeed, sim.runTime, z, speed, this.session.you, [], this.session.turnBack(), ghostMs !== undefined); // (Game.comeBack; blind ones are always in the slow lane)
          sim.comeBack(at.z, ROAD.laneOffset(at.lane, -1), speed, ghostMs);
          this.director.comeBack(this.session.you);
        },
        setBumps: (on) => { sim.setBumps(on); return sim.bumps; },
        setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
        syncRunTime: (s) => sim.syncRunTime(s),
        setPaused: (paused, s) => sim.setPaused(paused, s),
        restoreCar: (state) => sim.restoreCar(state),
      },
      store: { getItem: (k) => tab.get(k) ?? null, setItem: (k, v) => { tab.set(k, v); } },
      createConnection: (o) => (this.conn = createMeshConnection({ ...o, events: this.told(o.events), timers: world.timers, WebSocketImpl: world.socketImpl(name), createPeer: links ? world.rtc.create : null })),
    });
    this.session.connect();
  }

  /** A test that plays the room's part of a mode: what this page is shown instead of the snapshots that come (null: as they are). `retell`: it changed. */
  shows: ((room: RoomSnapshot) => RoomSnapshot) | null = null;
  private last: Extract<ServerMessage, { t: 'room' | 'welcome' }> | null = null;
  retell: () => void = () => {};
  private told(events: RoomConnectionEvents): RoomConnectionEvents {
    const onMessage = (msg: ServerMessage): void => {
      if (msg.t !== 'room' && msg.t !== 'welcome') return events.onMessage(msg);
      this.last = msg;
      events.onMessage(this.shows ? { ...msg, room: this.shows(msg.room) } : msg);
    };
    this.retell = () => { if (this.last) onMessage({ t: 'room', room: this.last.room }); };
    return { ...events, onMessage };
  }

  frame(steps: number): void {
    const { session, sim, director, ctx } = this, now = this.world.timers.now;
    session.localCrashView = director.flow.source === 'drive' && director.flow.cameraOnRagdoll;
    session.beforeSteps(true);
    if (!session.driving) { this.press(); session.shareControls(this.foot, false); } // (Game.frame)
    ctx.net = session;
    ctx.events = session;
    ctx.you = Math.max(0, session.you);
    ctx.runSeed = session.timelineSeed;
    ctx.runActive = session.state.room?.phase === 'running';
    ctx.comesBack = session.comesBack;
    if (session.viewing) sim.hostRagdolls(20);
    else for (let i = 0; i < steps; i++) {
      this.drive();
      sim.step(this.input);
      session.afterStep();
      if (session.driving || session.localCrashView || session.blowing) director.afterStep(now, ctx, sim.snapshot.runTime * 1000);
    }
    sim.takeShift();
    session.afterSteps(sim.snapshot.runTime - PHYSICS_DT / 2);
    director.frame(now, session.timelineMs(), ctx);
  }

  /** A wall right in front of the car: it crashes as in the game, with everything a real impact does. */
  wall(): void {
    const q = this.sim.snapshot.carCurr, v = this.sim.snapshot.velocity, n = Math.hypot(v.x, v.z), x = v.x / n, z = v.z / n, a = Math.atan2(x, z) / 2;
    const made = this.sim.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(5, 3, 0.5)
      .setTranslation(q.x + 6 * x, q.y + 1, q.z + 6 * z).setRotation({ x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) })
      .setCollisionGroups(groups(GROUP.WORLD, 0xffff)));
    this.walls.push(made);
  }

  /** Take the walls away again (the car may come back this way). */
  clear(): void {
    for (const w of this.walls.splice(0)) this.sim.physics.world.removeCollider(w, false);
  }

  private readonly walls: import('@dimforge/rapier3d-compat').Collider[] = [];

  private drive(): void {
    const { sim, input } = this, q = sim.snapshot.carCurr, z = this.z, v = this.v, ahead = sim.road.pointAt(z + Math.max(10, 0.6 * v), this.lane), off = this.speed - v;
    input.steer = steerToward(q.x, z, q.qx, q.qy, q.qz, q.qw, ahead.x, ahead.z, 3);
    if (this.key !== null) input.steer = this.key;
    input.throttle = Math.min(1, Math.max(0, 0.25 + 0.4 * off));
    input.brake = off < -1 || this.speed === 0 ? Math.min(1, -0.2 * off) : 0;
    if (this.director.flow.crashed) input.throttle = input.brake = input.steer = 0;
    input.handbrake = false;
    this.session.shareControls(input, !this.director.flow.crashed); // (Two Drivers: these pedals are another page's)
    if (this.session.heldMs() > 0) { input.throttle = 0; input.brake = v > 2 ? 1 : 0; input.handbrake = v <= 2; }
  }

  private press(): void {
    const { session, foot } = this;
    if (session.duoPart !== 'pedals' || this.speed === 0) return;
    const p = session.remotes[session.myCar()].pose, off = this.speed - Math.hypot(p.vx, p.vz);
    foot.throttle = Math.min(1, Math.max(0, 0.25 + 0.4 * off));
    foot.brake = off < -1 ? Math.min(1, -0.2 * off) : 0;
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
    this.world.rtc.delayMs = LAG || 25;
    if (LAG > 0) this.world.roomMs = LAG;
  }

  /** Everybody's frames, `steps` physics steps each, for so long. */
  async go(ms: number, each?: () => void, steps = 1): Promise<void> {
    for (let t = 0; t < ms - 1; t += steps * STEP) {
      for (const p of this.pages) if (p.on) p.frame(steps);
      each?.();
      await this.world.advance(steps * STEP);
    }
  }

  /** On a slow line only: so many ways, for what a test expects to have arrived by now. */
  async news(ways: number): Promise<void> { if (LAG > 0) await this.go(ways * LAG); }

  /** They join, the first one picks the mode, all get ready: at run time 0. */
  async start(race: RaceChoice, names: string[], links: (name: string) => boolean = () => true): Promise<Page[]> {
    for (const n of names) { this.pages.push(new Page(this.world, n, links(n))); await this.go(400 + 4 * LAG, undefined, 3); }
    await this.go(3000 + 4 * LAG, undefined, 3);
    this.pages[0].session.chooseRace(race);
    await this.go(1000 + 4 * LAG, undefined, 3);
    await this.again();
    return this.pages;
  }

  /** Player `name` opens the page again (in the same tab): the old one is gone at once. */
  reload(name: string): Page {
    const i = this.pages.findIndex((p) => p.name === name), old = this.pages[i];
    for (const s of this.world.sockets) if (s.sock.name === name && !s.ws.closing) s.ws.cut();
    old.on = false;
    old.session.close();
    old.sim.dispose();
    return (this.pages[i] = new Page(this.world, name, old.links, old.tab));
  }

  /** Everybody ready in the lobby: the next run, at run time 0. */
  async again(): Promise<void> {
    for (const p of this.pages) if (!p.me.ready) p.session.toggleReady();
    await this.go(START_DELAY_MS + 400 + LAG, undefined, 3);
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
