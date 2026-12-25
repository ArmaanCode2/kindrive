// The crash side of a run (P4, plan 5.5), between the simulation (B's API through CrashSim), the room
// (the session's send calls and event queues) and the game's feedback (E's shake and glass, the impact
// sound). Pure logic: no three.js, no DOM; the game calls it and draws what it says.
//
// After each own physics step (solo, or driving): claims for the traffic cars we hit (paced, before a crash
// on the same step, since the room takes claims only from a car still in the run), hard-hit feedback, and
// our own crash: ragdolls for every occupied seat with ejectSeed(run seed, us, runMs) (the seed the room
// puts in the crash event, so every client launches them the same), the crash report, the ragdoll camera.
// Once a frame, on this client's timeline (present for a driver, playback for riders and spectators):
// other players' crashes (their occupants' ragdolls, a ghost wreck blending from where we drew the car, the
// ragdoll camera for a rider of that car) and claims (out of our schedule, a ghost wreck instead). After a
// welcome in the middle of a run the room tells all of them again: what happened before we came only leaves
// its wreck. A crash that came straight from the other player's page (P5) may be taken back (`undone`): its ragdolls
// and wreck go, a rider is back in the car, and the room's version, if there is one, plays instead.
import { MAX_PLAYERS, PASSENGER_SEATS, RUN_START_Z, type BodyMotion, type BodyState, type CrashReport } from '../net/protocol';
import { CrashFlow, type CrashFlowEvent } from './crashFlow';
import { newWorldPose, type CrashSim, type SimCrash, type WorldPose } from './crashPorts';
import { ejectSeed } from './eject';
import { ClaimSender, newBodyState, type ClaimEventRecord, type CrashEventRecord, type TimelineQueue } from './runEvents';
import { crashWreckStart, playerKind } from '../render/ghostWreck';
import type { CarId } from '../vehicle/cars';
import { WreckNotes } from './wreckNotes';
import { GhostWrecks, scheduledCarLook, type WreckModel } from './wrecks';

/** The room side (the session); null in solo. */
export interface CrashNet {
  reportCrash(runMs: number, state: CrashReport, after: BodyMotion): void;
  /** False when the connection can't take it now (the claim stays pending); true once handled. */
  sendClaim(id: number, runMs: number, state: BodyState): boolean;
  /** How a wreck we simulate moves on (-1: our own car). False when it can't go out now. */
  sendWreck(id: number, runMs: number, state: BodyState): boolean;
}

/** What the player sees and hears (game.ts: E's shake, windshield and glass, the impact sound, ragdoll colours). */
export interface CrashFeedback {
  /** Our car took a hard hit of `dv` m/s (it keeps going). */
  hardHit(dv: number): void;
  /** Our car crashed (we are ejected). `seed`: the crash's eject seed (also seeds the glass burst). */
  ownCrash(crash: SimCrash, seed: number): void;
  /** Player car `car` crashed on our timeline (`state`: the car just before the impact, world coordinates). */
  remoteCrash(car: number, state: CrashReport, seed: number): void;
  /** Ragdoll `id` is player `playerId`'s body (its colours). */
  ragdollOf(id: number, playerId: number): void;
  /** The crash that threw us out of the car we rode in is taken back (P5): we sit in it again. */
  rideUndone?(): void;
  /** A wreck is taken off the road at `at` (world coordinates): whoever crashed there is back. */
  wreckGone?(at: WorldPose): void;
}

/** Per-frame facts from the game. Keep one object and update it (no allocation per frame). */
export interface DirectorContext {
  solo: boolean;
  /** Own slot (solo: 0). */
  you: number;
  /** Traffic seed of the run on our timeline (solo: the simulation's; multiplayer: the room's). */
  runSeed: number;
  /** The run is still going (multiplayer: the room's phase is running). */
  runActive: boolean;
  /** The car we crashed in, or ride in, comes back by itself: nothing to choose. */
  comesBack?: boolean;
  /** Our body has not come to rest yet: menu and result wait for it. */
  bodyMoving?: boolean;
  /** Occupied seats of our car, driver (0) first, then passengers in seat order. */
  ownSeats: number[];
  /** Who sits in each of ownSeats (player ids, same order). */
  ownOccupants: number[];
  net: CrashNet | null;
  /** The session's queues; null in solo. */
  events: { crashes: TimelineQueue<CrashEventRecord>; claims: TimelineQueue<ClaimEventRecord>; wrecks: TimelineQueue<ClaimEventRecord>; undone: number[]; gone: readonly number[]; backSince(slot: number): number } | null;
  /** The formula wrecks are drawn with, along this run's road. */
  wreckModel: WreckModel;
  /** Which car player `slot` drives in this run. */
  carOf(slot: number): CarId;
  /** Where we last drew player car `slot` (world coordinates); false if it was not drawn. */
  lastDrawnPose(slot: number, out: WorldPose): boolean;
}

/** Ragdolls waiting to be told whose they are (the snapshot lists them by seat, maybe a step later). */
const OWNER_SLOTS = 32;
const SEATS = PASSENGER_SEATS + 1;

export class CrashDirector {
  readonly flow = new CrashFlow();
  readonly wrecks = new GhostWrecks();
  /** Solo: distance from the start at the crash, metres (NaN before one). */
  soloDistance = Number.NaN;
  private readonly claims = new ClaimSender();
  private readonly notes = new WreckNotes();
  private readonly start = newBodyState();
  private followed = -1;
  private readonly from = newWorldPose();
  private readonly seats: number[] = [];
  /** Ring of spawned ragdoll ids with their crash's seat -> player table (OWNER_SLOTS x SEATS). */
  private readonly ownerIds = new Int32Array(OWNER_SLOTS).fill(-1);
  private readonly ownerSeats = new Int32Array(OWNER_SLOTS * SEATS).fill(-1);
  private ownerNext = 0;
  private ownersPending = 0;
  private readonly seatPlayers = new Int32Array(SEATS);
  private readonly look = { model: 0, colorIndex: 0 };
  /** Per player car: the ragdolls its crash threw out (to take them back). */
  private readonly thrown: number[][] = Array.from({ length: MAX_PLAYERS }, () => []);
  // Bound once: the queue handlers and the claim sender's callback (no closures per frame).
  private ctx: DirectorContext | null = null;
  private now = 0;
  private timeline = Number.NaN;
  private readonly onCrash = (rec: CrashEventRecord): void => this.remoteCrash(rec);
  private readonly onClaim = (rec: ClaimEventRecord): void => this.remoteClaim(rec);
  private readonly onWreck = (rec: ClaimEventRecord): void => {
    const ctx = this.ctx;
    if (!ctx) return;
    if (rec.id < 0) this.wrecks.correctPlayer(rec.by, rec.state, rec.runMs, this.timeline, this.now, ctx.wreckModel);
    else this.wrecks.correctTraffic(rec.id, rec.state, rec.runMs, this.timeline, this.now, ctx.wreckModel);
  };
  /** How many of the session's `gone` cars are off our schedule by now. */
  private goneTaken = 0;
  private readonly onGone = (i: number): void => {
    const ctx = this.ctx;
    if (ctx && !this.wrecks.trafficAt(i).own) this.feedback.wreckGone?.(this.wrecks.trafficPose(i, this.timeline, this.now, ctx.wreckModel, this.from));
  };
  /** Too many of one driver: the oldest wreck goes, and if we simulate it, out of our simulation as well. */
  private readonly onOldest = (i: number): void => {
    const { own, id } = this.wrecks.trafficAt(i);
    this.onGone(i);
    if (!own) return;
    this.sim.applyClaim(id);
    this.notes.forget(id);
  };
  private readonly sendWreck = (id: number, runMs: number, state: BodyState): boolean => this.ctx?.net?.sendWreck(id, runMs, state) ?? false;
  private readonly sendClaim = (id: number, runMs: number, state: BodyState): boolean => this.ctx?.net?.sendClaim(id, runMs, state) ?? false;

  constructor(private readonly sim: CrashSim, private readonly feedback: CrashFeedback) {}

  /**
   * After each physics step of our own car. `stepRunMs`: the run time of that step (stamps our claims).
   */
  afterStep(nowMs: number, ctx: DirectorContext, stepRunMs = Number.NaN): void {
    const sim = this.sim;
    this.ctx = ctx;
    const crash = sim.crash();
    const crashing = crash !== null && !this.flow.crashed;
    if (ctx.net && (crashing || !this.flow.crashed)) { // (what a wreck slides into is not ours to claim: Simulation.comeBack gives it back)
      const n = sim.newHitCount();
      for (let i = 0; i < n; i++) {
        const hit = sim.newHit(i);
        if (this.claims.queue(hit.id, stepRunMs, hit.state) && scheduledCarLook(ctx.runSeed, hit.id, stepRunMs / 1000, this.look)) this.notes.follow(hit.id, this.look.model, stepRunMs, hit.state);
      }
      // On the crash step every waiting claim goes out first, window or not: the room takes no claims
      // from a car that crashed.
      this.claims.flush(nowMs, this.sendClaim, crashing);
    }
    const dv = sim.hardHit();
    if (crashing) {
      this.ownCrash(nowMs, ctx, crash.runMs, crash);
    } else if (dv > 0) {
      this.feedback.hardHit(dv);
    }
    if (ctx.net && this.notes.following > 0) this.notes.look(stepRunMs, sim, ctx.wreckModel, this.sendWreck);
  }

  /**
   * Once a frame, after the steps: what reached our timeline, the ragdoll camera's target, and what the flow
   * asks for now (open the crash menu, show the solo result).
   */
  frame(nowMs: number, timelineMs: number, ctx: DirectorContext): CrashFlowEvent {
    this.ctx = ctx;
    this.now = nowMs;
    this.timeline = timelineMs;
    const ev = ctx.events;
    if (ev) {
      for (let i = 0; i < ev.undone.length; i++) this.takeBack(ev.undone[i]);
      ev.undone.length = 0;
      ev.crashes.drain(timelineMs, this.onCrash);
      ev.claims.drain(timelineMs, this.onClaim);
      ev.wrecks.drain(timelineMs, this.onWreck);
      for (let slot = 0; slot < MAX_PLAYERS; slot++) this.wrecks.clearOf(slot, ev.backSince(slot), this.onGone);
      for (; this.goneTaken < ev.gone.length; this.goneTaken++) { this.sim.applyClaim(ev.gone[this.goneTaken]); this.wrecks.hide(ev.gone[this.goneTaken]); }
    }
    if (ctx.net) this.claims.flush(nowMs, this.sendClaim);
    if (this.ownersPending > 0) this.resolveOwners();
    const id = this.flow.cameraOnRagdoll ? this.flow.resolveRagdoll(this.sim) : -1;
    this.follow(id);
    return this.flow.update(nowMs, ctx.runActive, ctx.bodyMoving ?? false, ctx.comesBack ?? false);
  }

  /** The player left the ragdoll camera (closed the menu, took a seat, chose to spectate). */
  leaveCamera(): void {
    this.flow.leaveCamera();
    this.follow(-1);
  }

  /** A new run (or restart, or back to the menu): forget everything of the last one. */
  resetRun(): void {
    this.flow.reset();
    this.wrecks.reset();
    this.claims.reset();
    this.notes.reset();
    this.goneTaken = 0;
    this.soloDistance = Number.NaN;
    this.followed = -1;
    this.sim.setFollowedRagdoll(-1);
    this.ownerIds.fill(-1);
    this.ownersPending = 0;
    for (const ids of this.thrown) ids.length = 0;
  }

  private ownCrash(nowMs: number, ctx: DirectorContext, runMs: number, crash: SimCrash): void {
    const seats = this.seats;
    seats.length = 0;
    this.seatPlayers.fill(-1);
    for (let i = 0; i < ctx.ownSeats.length; i++) {
      const seat = ctx.ownSeats[i];
      seats.push(seat);
      if (seat >= 0 && seat < SEATS) this.seatPlayers[seat] = ctx.ownOccupants[i] ?? -1;
    }
    if (seats.length === 0) {
      seats.push(0);
      this.seatPlayers[0] = ctx.you;
    }
    const seed = ejectSeed(ctx.runSeed, ctx.you, runMs);
    const ids = this.sim.ejectOccupants(crash, seed, seats, true, ctx.carOf(ctx.you));
    this.throwOut(ctx.you, ids);
    this.flow.start(ctx.solo ? 'solo' : 'drive', nowMs, 0, ids, runMs, ctx.you);
    if (ctx.solo) this.soloDistance = Math.max(0, crash.pz - RUN_START_Z);
    this.claims.dropPending(); // the room takes no claims from a car that is out
    if (ctx.net) {
      ctx.net.reportCrash(runMs, crash, crash.after);
      this.notes.follow(-1, playerKind(ctx.carOf(ctx.you)), runMs, crashWreckStart(crash, this.start, crash.after));
    }
    this.feedback.ownCrash(crash, seed);
  }

  private remoteCrash(rec: CrashEventRecord): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const after = rec.hasAfter ? rec.after : null;
    if (rec.car === ctx.you) {
      // Our own: our simulation shows it already, unless this page was reloaded since.
      if (!this.flow.crashed) this.wrecks.startPlayer(rec.car, rec.state, rec.runMs, this.now, null, after, playerKind(ctx.carOf(rec.car)));
      return;
    }
    this.wrecks.startPlayer(rec.car, rec.state, rec.runMs, this.now, ctx.lastDrawnPose(rec.car, this.from) ? this.from : null, after, playerKind(ctx.carOf(rec.car)));
    if (rec.past) return;
    const seats = this.seats;
    seats.length = 0;
    this.seatPlayers.fill(-1);
    let mySeat = -1;
    for (let i = 0; i < rec.count; i++) {
      const seat = rec.seats[i];
      if (seat >= 0 && seat < SEATS) this.seatPlayers[seat] = rec.occupants[i];
      if (rec.occupants[i] === ctx.you) mySeat = seat;
    }
    // Our own seat first: the simulation spawns a prefix of the seats when its ragdoll cap bites, and the
    // ragdoll our camera follows must be in it. (Each launch depends on its seat only, not the order.)
    if (mySeat >= 0) seats.push(mySeat);
    for (let i = 0; i < rec.count; i++) if (rec.seats[i] !== mySeat) seats.push(rec.seats[i]);
    const ids = this.sim.ejectOccupants(rec.state, rec.seed, seats, false, ctx.carOf(rec.car)); // a remote crash: no collisions with cars
    this.throwOut(rec.car, ids);
    if (mySeat >= 0) this.flow.start('ride', this.now, mySeat, ids, rec.runMs, rec.car);
    if (!rec.again) this.feedback.remoteCrash(rec.car, rec.state, rec.seed);
  }

  /** These are the people of player car `car`. */
  private throwOut(car: number, ids: readonly number[]): void {
    const thrown = this.thrown[car];
    if (thrown) {
      thrown.length = 0;
      for (let i = 0; i < ids.length; i++) thrown.push(ids[i]);
    }
    this.expectOwners(ids);
  }

  /** Our own car is on the road again (Simulation.comeBack): what our crash left behind goes, everybody else's stays. */
  comeBack(you: number): void {
    this.clearPeople(you);
    this.wrecks.cancelPlayer(you);
    this.notes.forget(-1);
    this.flow.reset();
    this.follow(-1);
  }

  /** What has played of player car `car`'s crash did not happen, or is over since the car is back: ragdolls, wreck and the rider's camera go. */
  private takeBack(car: number): void {
    if (!this.thrown[car]) return;
    if (this.ctx && this.wrecks.hasPlayer(car) && this.timeline - this.ctx.events!.backSince(car) < 1000 * this.wrecks.secondsSince(car, this.timeline) && this.wrecks.playerPose(car, this.timeline, this.now, this.ctx.wreckModel, this.from)) this.feedback.wreckGone?.(this.from);
    this.clearPeople(car);
    this.wrecks.cancelPlayer(car);
    if (this.flow.source !== 'ride' || this.flow.car !== car) return;
    this.flow.cancel();
    this.feedback.rideUndone?.();
    this.follow(-1);
  }

  private clearPeople(car: number): void {
    const thrown = this.thrown[car];
    for (const id of thrown) {
      this.sim.releaseRagdoll(id);
      for (let k = 0; k < OWNER_SLOTS; k++) {
        if (this.ownerIds[k] !== id) continue;
        this.ownerIds[k] = -1;
        this.ownersPending--;
      }
    }
    thrown.length = 0;
  }

  /** Remember whose ragdolls these will be (seat -> player of the crash just ejected); resolved by seat. */
  private expectOwners(ids: readonly number[]): void {
    for (let i = 0; i < ids.length; i++) {
      const k = this.ownerNext;
      this.ownerNext = (k + 1) % OWNER_SLOTS;
      if (this.ownerIds[k] < 0) this.ownersPending++;
      this.ownerIds[k] = ids[i];
      for (let s = 0; s < SEATS; s++) this.ownerSeats[k * SEATS + s] = this.seatPlayers[s];
    }
    this.resolveOwners(); // the simulation may list them at once
  }

  /** Tell the view whose body each new ragdoll is, once the snapshot lists it (with its seat). */
  private resolveOwners(): void {
    const sim = this.sim;
    const n = sim.ragdollCount();
    for (let i = 0; i < n && this.ownersPending > 0; i++) {
      const r = sim.ragdoll(i);
      for (let k = 0; k < OWNER_SLOTS; k++) {
        if (this.ownerIds[k] !== r.id) continue;
        const player = r.seat >= 0 && r.seat < SEATS ? this.ownerSeats[k * SEATS + r.seat] : -1;
        this.ownerIds[k] = -1;
        this.ownersPending--;
        if (player >= 0) this.feedback.ragdollOf(r.id, player);
        break;
      }
    }
  }

  /**
   * A claim reached our timeline. Someone else's: the car leaves our schedule (and our simulation, if we
   * had a body for it) and coasts as a ghost. Ours: we keep simulating that wreck while we drive (no
   * applyClaim: it would release it), and the ghost is what we see once we watch instead.
   */
  private remoteClaim(rec: ClaimEventRecord): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const own = rec.by === ctx.you && this.sim.isOffSchedule(rec.id); // (not after a reload: this simulation never hit it)
    if (!own) this.sim.applyClaim(rec.id);
    const look = this.look;
    if (!scheduledCarLook(ctx.runSeed, rec.id, rec.runMs / 1000, look)) look.model = look.colorIndex = 0;
    this.wrecks.addTraffic(rec.id, rec.state, rec.runMs, look.model, look.colorIndex, own, rec.by, this.onOldest);
  }

  private follow(id: number): void {
    if (id === this.followed) return;
    this.followed = id;
    this.sim.setFollowedRagdoll(id);
  }
}
