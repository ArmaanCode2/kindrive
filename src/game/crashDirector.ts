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
// ragdoll camera for a rider of that car) and claims (out of our schedule, a ghost wreck instead).
import { RUN_START_Z, type BodyState, type CrashReport } from '../net/protocol';
import { CrashFlow, type CrashFlowEvent } from './crashFlow';
import { newWorldPose, type CrashSim, type WorldPose } from './crashPorts';
import { ejectSeed } from './eject';
import { ClaimSender, type ClaimEventRecord, type CrashEventRecord, type TimelineQueue } from './runEvents';
import { GhostWrecks, scheduledCarLook } from './wrecks';

/** The room side (the session); null in solo. */
export interface CrashNet {
  reportCrash(runMs: number, state: CrashReport): void;
  sendClaim(id: number, runMs: number, state: BodyState): void;
}

/** What the player sees and hears (game.ts: E's shake and windshield, the impact sound). */
export interface CrashFeedback {
  /** Our car took a hard hit of `dv` m/s (it keeps going). */
  hardHit(dv: number): void;
  /** Our car crashed (we are ejected). */
  ownCrash(state: CrashReport): void;
  /** Player car `car` crashed on our timeline. */
  remoteCrash(car: number): void;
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
  /** Occupied seats of our car, driver (0) first, then passengers in seat order. */
  ownSeats: number[];
  net: CrashNet | null;
  /** The session's queues; null in solo. */
  events: { crashes: TimelineQueue<CrashEventRecord>; claims: TimelineQueue<ClaimEventRecord> } | null;
  /** Where we last drew player car `slot` (world coordinates); false if it was not drawn. */
  lastDrawnPose(slot: number, out: WorldPose): boolean;
}

export class CrashDirector {
  readonly flow = new CrashFlow();
  readonly wrecks = new GhostWrecks();
  /** Solo: distance from the start at the crash, metres (NaN before one). */
  soloDistance = Number.NaN;
  private readonly claims = new ClaimSender();
  private followed = -1;
  private readonly from = newWorldPose();
  private readonly seats: number[] = [];
  private readonly look = { model: 0, colorIndex: 0 };
  // Bound once: the queue handlers and the claim sender's callback (no closures per frame).
  private ctx: DirectorContext | null = null;
  private now = 0;
  private readonly onCrash = (rec: CrashEventRecord): void => this.remoteCrash(rec);
  private readonly onClaim = (rec: ClaimEventRecord): void => this.remoteClaim(rec);
  private readonly sendClaim = (id: number, runMs: number, state: BodyState): void => this.ctx?.net?.sendClaim(id, runMs, state);

  constructor(private readonly sim: CrashSim, private readonly feedback: CrashFeedback) {}

  /**
   * After each physics step of our own car. `stepRunMs`: the run time of that step (stamps our claims).
   */
  afterStep(nowMs: number, ctx: DirectorContext, stepRunMs = Number.NaN): void {
    const sim = this.sim;
    this.ctx = ctx;
    if (ctx.net) {
      const n = sim.newHitCount();
      for (let i = 0; i < n; i++) {
        const hit = sim.newHit(i);
        this.claims.queue(hit.id, stepRunMs, hit.state);
      }
      this.claims.flush(nowMs, this.sendClaim);
    }
    const dv = sim.hardHit();
    const crash = sim.crash();
    if (crash && !this.flow.crashed) {
      this.ownCrash(nowMs, ctx, crash.runMs, crash);
    } else if (dv > 0) {
      this.feedback.hardHit(dv);
    }
  }

  /**
   * Once a frame, after the steps: what reached our timeline, the ragdoll camera's target, and what the flow
   * asks for now (open the crash menu, show the solo result).
   */
  frame(nowMs: number, timelineMs: number, ctx: DirectorContext): CrashFlowEvent {
    this.ctx = ctx;
    this.now = nowMs;
    const ev = ctx.events;
    if (ev) {
      ev.crashes.drain(timelineMs, this.onCrash);
      ev.claims.drain(timelineMs, this.onClaim);
    }
    if (ctx.net) this.claims.flush(nowMs, this.sendClaim);
    const id = this.flow.cameraOnRagdoll ? this.flow.resolveRagdoll(this.sim) : -1;
    this.follow(id);
    return this.flow.update(nowMs, ctx.runActive);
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
    this.soloDistance = Number.NaN;
    this.followed = -1;
    this.sim.setFollowedRagdoll(-1);
  }

  private ownCrash(nowMs: number, ctx: DirectorContext, runMs: number, crash: CrashReport): void {
    const seats = this.seats;
    seats.length = 0;
    for (let i = 0; i < ctx.ownSeats.length; i++) seats.push(ctx.ownSeats[i]);
    if (seats.length === 0) seats.push(0);
    const ids = this.sim.ejectOccupants(crash, ejectSeed(ctx.runSeed, ctx.you, runMs), seats);
    this.flow.start(ctx.solo ? 'solo' : 'drive', nowMs, 0, ids, runMs, ctx.you);
    if (ctx.solo) this.soloDistance = Math.max(0, crash.pz - RUN_START_Z);
    this.claims.dropPending(); // the room takes no claims from a car that is out
    ctx.net?.reportCrash(runMs, crash);
    this.feedback.ownCrash(crash);
  }

  private remoteCrash(rec: CrashEventRecord): void {
    const ctx = this.ctx;
    if (!ctx || rec.car === ctx.you) return; // our own: spawned and drawn from our simulation already
    const seats = this.seats;
    seats.length = 0;
    let mySeat = -1;
    for (let i = 0; i < rec.count; i++) {
      seats.push(rec.seats[i]);
      if (rec.occupants[i] === ctx.you) mySeat = rec.seats[i];
    }
    const ids = this.sim.ejectOccupants(rec.state, rec.seed, seats);
    this.wrecks.startPlayer(rec.car, rec.state, rec.runMs, this.now, ctx.lastDrawnPose(rec.car, this.from) ? this.from : null);
    if (mySeat >= 0) this.flow.start('ride', this.now, mySeat, ids, rec.runMs, rec.car);
    this.feedback.remoteCrash(rec.car);
  }

  private remoteClaim(rec: ClaimEventRecord): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.sim.applyClaim(rec.id);
    const look = this.look;
    if (!scheduledCarLook(ctx.runSeed, rec.id, rec.runMs / 1000, look)) look.model = look.colorIndex = 0;
    this.wrecks.addTraffic(rec.id, rec.state, rec.runMs, look.model, look.colorIndex);
  }

  private follow(id: number): void {
    if (id === this.followed) return;
    this.followed = id;
    this.sim.setFollowedRagdoll(id);
  }
}
