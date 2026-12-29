// Everything that runs at the fixed 60 Hz physics rate, behind one step(input) call: steering
// smoothing, the player's car, traffic physics, road collision streaming and the floating origin.
// It does not import three.js, and the renderer reads only `snapshot` (plain numbers, see snapshot.ts),
// never the Rapier bodies. Moving it into a Web Worker would still need a message layer that posts
// the snapshot and receives input, but no change to the simulation itself.
//
// Multiplayer hooks: restartRun(seed, slot) starts a shared run; setClockFrozen holds the clock during
// the countdown; syncRunTime keeps run time on the shared server clock (so every player's traffic
// matches); setPaused brakes the car and makes it a ghost while the tab is hidden or offline.
//
// P4: the crash detector (snapshot.crash / hardHit; the car becomes a wreck), the ragdoll pool
// (ejectOccupants, releaseRagdoll, setRagdollCap, setFollowedRagdoll; snapshot.ragdolls), viewers hosting
// ragdolls without a car (hostRagdolls, stepRagdolls), and traffic claims (snapshot.newHits, applyClaim).
//
// Off unless the room has it on: friends' cars one can bump into (setBumps, bumpCars.ts).
//
// Coordinates: snapshot poses (car, wrecks, ragdolls) are physics coordinates (world minus
// snapshot.originZ); crash reports, hit states and ejectOccupants' crash are world coordinates.
// The bodies remember the origin they were placed at: if something else moves physics.originZ (the
// game's view origin while watching), the next call here moves every body to match before using it.
import { DEFAULT_TRAFFIC, setTrafficAmount, type TrafficAmount, type TrafficLevel } from '../traffic/conveyor';
import { conditionsAt, FINE_DAY, newConditions, wetGrip, type SkyChoice } from '../world/conditions';
import { hashInts } from '../core/prng';
import { approach, AS_BUILT, carAnswer, smoothSteer, STICK_RATE, stickSteer } from '../input/steering';
import { CRASH_DETECT_GRACE_MS, RESUME_GHOST_MOST_MS, RESUME_GHOST_MS, RUN_START_Z, spawnSlot, type BodyState, type CrashReport } from '../net/protocol';
import { PHYSICS_DT, PhysicsWorld, type RAPIER } from '../physics/physics';
import { RagdollPool } from '../physics/ragdoll';
import { TrafficPhysics } from '../traffic/trafficPhysics';
import { BumpCars, type BumpTuning } from './bumpCars';
import { CrashDetector } from '../vehicle/crashDetector';
import { DEFAULT_CAR, specOf, type CarId, type Tune } from '../vehicle/cars';
import { PlayerCar, type DriveControls } from '../vehicle/playerCar';
import { halfLength, halfWidth } from '../vehicle/shapes';
import { CHUNK } from '../world/chunkGeometry';
import { ColliderStreamer } from '../world/colliderStreamer';
import { roadSeedOf, Road, ROAD } from '../world/road';
import { coverAt, fallAt } from '../world/works';
import { BLAST_UP } from './bomb';
import { Boost, BOOST } from './boost';
import { SPIKES, Tyres, type Spikes } from './spikes';
import { copyPose, createSnapshot, newBodyState, newPose, type CrashState, type SimSnapshot } from './snapshot';
import { StepTime } from './stepTime';

/** Rebase the floating origin whenever the car is this far from it. */
export const REBASE_DISTANCE = 1000;
export const START_Z = RUN_START_Z;
export const START_LANE = 1;
/** Physics body origin height above the road at rest. */
export const BODY_ORIGIN_HEIGHT = 0.57;
/**
 * Physics steps the game may run in one frame to catch up. 5 keeps the run clock on the shared clock
 * down to 12 fps (a 30 fps laptop halved by Energy Saver is 15 fps); a step costs about 0.2-0.4 ms.
 */
export const MAX_STEPS_PER_FRAME = 5;
/** Run-clock drift larger than this is snapped; smaller drift is slewed. */
const CLOCK_SNAP_SECONDS = 0.25;
/** Smallest slew allowed per syncRunTime call (about 0.12 s per second at 60 calls a second). */
const CLOCK_SLEW_SECONDS = 0.002;
/**
 * Slew per call as a share of the run time stepped since the previous call: traffic then runs at most
 * 10% fast or slow while the clock catches up, whatever the frame rate.
 */
const CLOCK_SLEW_SHARE = 0.1;
/**
 * A ghost only turns solid again once no traffic body's box, grown by these margins (metres; along its
 * length, and sideways), overlaps the car's box. Boxes, not a distance between centres: a bus is 11.5 m
 * long, and a car one lane over (3.6 m) is no obstacle.
 */
const GHOST_MARGIN_LONG = 1.5;
const GHOST_MARGIN_LAT = 0.5;
/** After a jump of the clock it is one until the traffic has its bodies again. */
const SNAP_GHOST_STEPS = 2;
/** Physics steps a resumed car stays a ghost (RESUME_GHOST_MS). Counted in steps, so clock snaps can't shorten it. */
const RESUME_GHOST_STEPS = Math.round(RESUME_GHOST_MS / 1000 / PHYSICS_DT);
/**
 * After that it stays a ghost while a faster car would reach it within CLOSING_SECONDS: traffic never brakes, and whoever comes
 * back stands or rolls, often in the fast lane. Not for ever: at most GHOST_HOLD_STEPS more.
 */
const CLOSING_SECONDS = 2.5;
/** Whoever comes back after a crash does not get solid right behind a slower car either (in Co-pilot they do not even see it). */
const AHEAD_SECONDS = 1;
const GHOST_HOLD_STEPS = Math.round((RESUME_GHOST_MOST_MS - RESUME_GHOST_MS) / 1000 / PHYSICS_DT);
/** Braking applied on resume for paused time that was never simulated (hidden tab: no steps run). */
const MISSED_PAUSE_DECEL = 8;
/** The weather's effect on the road is worked out every so many steps (it changes over many seconds). */
const WEATHER_STEPS = 12;
/** Less than this is a frame or two of rounding (the connection dropped, the steps ran on), not a hidden tab, s. */
const MISSED_PAUSE_MIN = 0.1;
/** Pass the Bomb, the bang: it throws the car up at so many m/s, turns it on the spot and tips it, rad/s. (More than 25 and 15 the room and the friends' pages would not believe.) */
const BLAST = { up: BLAST_UP, turn: 2.2, tip: 0.35 } as const;

export interface SimInput {
  throttle: number;
  brake: number;
  /** Steering target -1..1 (positive = left). Keyboard targets are smoothed; analog input is used as is. */
  steer: number;
  handbrake: boolean;
  analog?: boolean;
  /** With `analog`: a player's gamepad stick, so finer around the middle the faster the car is (stickSteer). */
  stick?: boolean;
  /** Manual gearbox: +1 or -1 for one press; the step that takes it up sets it back to 0 (P6). */
  shift?: number;
}

export class Simulation {
  readonly physics = new PhysicsWorld();
  readonly road: Road;
  readonly car: PlayerCar;
  readonly traffic: TrafficPhysics;
  readonly ragdolls: RagdollPool;
  readonly snapshot: SimSnapshot;
  /** Friends' cars as something solid; null: one drives through them (setBumps). */
  bumps: BumpCars | null = null;
  private readonly colliders: ColliderStreamer;
  private readonly detector = new CrashDetector();
  private readonly crashState: CrashState = { ...newBodyState(), dx: 0, dy: 0, dz: 1, runMs: 0, after: { vx: 0, vy: 0, vz: 0, wy: 0 } };
  private crashed = false;
  /** Viewer mode: the own car is disabled and road collision follows hostZ (hostRagdolls). */
  private hosting = false;
  private hostZ = 0;
  /** The floating origin the bodies are actually placed at (physics.originZ may have been moved since). */
  private bodiesOriginZ = 0;
  private readonly ejectIds: number[] = [];
  /** Kept while the switch is off again. */
  private madeBumps: BumpCars | null = null;
  private readonly sd = { x: 0, y: 0, z: 0 };
  /** Chassis contact-force events feed the crash detector (ragdoll contacts never count). */
  private readonly onChassisContact = (ev: RAPIER.TempContactForceEvent, other: number): void => {
    if (this.ragdolls.isRagdollCollider(other)) return;
    this.detector.contact(ev.maxForceDirection(this.sd).y);
  };
  /** Seconds since the run started (the clock shared traffic is evaluated on). */
  runTime = 0;
  trafficSeed: number;
  /** Floating-origin shift applied during the most recent step (0 if none). */
  lastShift = 0;
  /** Duration of the most recent physics step in ms (collision streaming excluded). */
  lastStepMs = 0;
  private runCount = 0;
  /** Solo: makes the runs of one visit differ from those of the next (main.ts draws it; tests leave it alone). */
  soloSeed = 0;
  private chosenCar: CarId = DEFAULT_CAR;
  private chosenSky: Readonly<SkyChoice> = FINE_DAY;
  /** P7: weather and time of day chosen for this run; with trafficSeed and the run time it gives the sky (world/conditions.ts). */
  sky: Readonly<SkyChoice> = FINE_DAY;
  /** The sky of the last physics step that looked (every WEATHER_STEPS): the road's grip follows it. */
  private readonly conditions = newConditions();
  private tick = 0;
  /** Clock snaps (drift over CLOCK_SNAP_SECONDS) since the simulation was created. */
  clockSnaps = 0;
  private clockFrozen = false;
  private paused = false;
  private ghost = false;
  /** Police chase: a runner's boost; the strip of spikes on the road, our tyres, and how often they went over one. */
  readonly boost = new Boost();
  readonly tyres = new Tyres();
  spikes: Readonly<Spikes> | undefined = undefined;
  spiked = 0;
  /** Physics steps the car stays a ghost after resuming. */
  private ghostSteps = 0;
  /** Physics steps it may stay one after those, while somebody faster is close behind. */
  private ghostHold = 0;
  /** A ghost since a comeback after a crash. */
  private newLife = false;
  /** A ghost only because the clock jumped: solid as soon as nobody is in us, with no room to spare. */
  private ghostJumped = false;
  /** The finish is on the picture (coast). */
  private coasting = false;
  /** Physics steps run since the car was paused (paused time that was actually simulated). */
  private pausedSteps = 0;
  /** Run time right after the previous syncRunTime call (NaN: none since the run started). */
  private lastSyncRunTime = Number.NaN;
  /** The run time of the car's step, for others (snapshot.poseShiftMs). */
  private readonly stepTime = new StepTime();
  private readonly controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  // Scratch objects for Rapier getters, so the 60 Hz step does not allocate.
  private readonly sp = { x: 0, y: 0, z: 0 };
  private readonly sv = { x: 0, y: 0, z: 0 };

  constructor(readonly seed: number) {
    this.road = new Road(seed);
    this.colliders = new ColliderStreamer(this.road, this.physics);
    const { pos, rot } = this.startPose(0);
    this.colliders.update(START_Z);
    this.car = new PlayerCar(this.physics, pos, rot);
    this.traffic = new TrafficPhysics(this.physics, this.road);
    // (How low a body can lie: beside a high bridge that is the floor of the valley.)
    this.ragdolls = new RagdollPool(this.physics, { elevation: (z) => this.road.elevation(z) - fallAt(this.road.seed, z) });
    this.trafficSeed = hashInts(seed, 0);
    this.snapshot = createSnapshot(this.traffic.removedIds);
    this.fillSnapshot();
  }

  /** Car's world z (physics z plus the floating origin its body is placed at). */
  /** Traffic car `id` that was hit, or (-1) our own car, in world coordinates; false: it is not here. */
  wreckPose(id: number, out: BodyState): boolean {
    const e = id < 0 ? null : this.traffic.entries.get(id), p = id < 0 ? this.snapshot.carCurr : e && e.mode === 'hit' ? e.curr : null;
    if (!p) return false;
    out.px = p.x; out.py = p.y; out.pz = p.z + this.physics.originZ;
    out.qx = p.qx; out.qy = p.qy; out.qz = p.qz; out.qw = p.qw;
    return true;
  }

  wreckMotion(id: number, out: BodyState): void {
    const body = id < 0 ? this.car.body : this.traffic.entries.get(id)?.body;
    if (!body) return;
    const v = body.linvel(), w = body.angvel();
    out.vx = v.x; out.vy = v.y; out.vz = v.z;
    out.wx = w.x; out.wy = w.y; out.wz = w.z;
  }

  worldZ(): number {
    return this.car.currPos.z + this.bodiesOriginZ;
  }

  /**
   * Keep road collision around the car (around the hosted point while hosting ragdolls). Builds at most
   * one chunk per call so the cost is spread across frames; step() also calls it, so a caller that only
   * steps stays covered.
   */
  maintain(): void {
    this.syncBodiesToOrigin();
    this.colliders.update(this.hosting ? this.hostZ : this.worldZ(), 1);
  }

  /** The car to drive from the next run on (P6): changing it under way would jolt the one being driven. */
  chooseCar(id: CarId): void {
    this.chosenCar = id;
  }

  /** The car the player picked: the one on show, and the one of the next run. */
  get nextCar(): CarId { return this.chosenCar; }

  /** Solo: weather and time of day from the next run on, or `now` (nobody is driving). In a room the run has its own. */
  chooseSky(sky: Readonly<SkyChoice>, now = false): void {
    this.chosenSky = sky;
    if (now) this.sky = sky;
  }

  /** Countdown: while frozen, steps do not advance the run clock and the car is held. */
  setClockFrozen(frozen: boolean): void {
    this.clockFrozen = frozen;
    this.snapshot.frozen = frozen;
    if (frozen) { this.stepTime.reset(); this.snapshot.poseShiftMs = 0; }
  }

  /**
   * Keep the run clock on the shared session clock (seconds since the run's t0). Drift under
   * CLOCK_SNAP_SECONDS is slewed each call by up to CLOCK_SLEW_SHARE of the run time stepped since
   * the previous call (at least CLOCK_SLEW_SECONDS); larger drift snaps, and scheduled traffic bodies
   * are re-created at their new poses (moving kinematic bodies across a jump would fling them).
   * Ignored while the clock is frozen.
   */
  syncRunTime(targetSeconds: number): void {
    if (this.clockFrozen || !Number.isFinite(targetSeconds)) return;
    const diff = targetSeconds - this.runTime;
    if (Math.abs(diff) > CLOCK_SNAP_SECONDS) {
      this.runTime = targetSeconds;
      this.traffic.resetBubble();
      this.clockSnaps++;
      // The traffic is put somewhere else. If that is where we are, we let it out of us before we are solid again; else nothing changes.
      const p = this.car.currPos, q = this.car.currRot, z = p.z + this.bodiesOriginZ, l = halfLength(this.car.id), w = halfWidth(this.car.id);
      // (Askew it is wider across the road and shorter along it. `s`, `c`: which way it points against the road.)
      const turn = 2 * Math.atan2(q.y, q.w) - Math.atan(this.road.lateralSlope(z)), s = Math.abs(Math.sin(turn)), c = Math.abs(Math.cos(turn));
      if (!this.crashed && !this.ghost && this.traffic.taken(this.trafficSeed, this.runTime, this.road.alongAt(p.x, z), this.road.offsetAt(p.x, z), l * c + w * s, l * s + w * c)) {
        this.ghostSteps = SNAP_GHOST_STEPS;
        this.ghostJumped = true;
        this.updateGhost();
      }
    } else {
      const stepped = this.runTime - this.lastSyncRunTime; // NaN on the first call of a run
      const limit = stepped > 0 ? Math.max(CLOCK_SLEW_SECONDS, Math.min(CLOCK_SNAP_SECONDS, stepped) * CLOCK_SLEW_SHARE) : CLOCK_SLEW_SECONDS;
      this.runTime += Math.max(-limit, Math.min(limit, diff));
    }
    this.lastSyncRunTime = this.runTime;
    // Car state is stamped from the snapshot: it must not keep the pre-sync time until the next step.
    this.snapshot.runTime = this.runTime;
    this.snapshot.poseShiftMs = this.stepTime.shift(this.runTime * 1000, this.tick);
  }

  /**
   * Friends' cars can be bumped into, or not (off from the start: then nothing of it exists). The caller tells
   * `bumps.friends` who drives where, takes `bumps.notes` after each step and gives in what comes back (`bumps.hear`).
   * Turning it on makes the bodies, once: do it between runs.
   */
  setBumps(on: boolean, tuning?: Readonly<BumpTuning>): void {
    if (!on) this.bumps?.clear();
    this.bumps = on ? this.madeBumps ??= new BumpCars(this.physics, tuning, this.road) : null;
    this.car.setBumps(on);
  }

  /**
   * Paused (tab hidden or connection lost): the car brakes to a stop whatever the input and is a ghost
   * to traffic. After resuming it stays a ghost for RESUME_GHOST_MS of physics steps, until no
   * traffic is near and (up to RESUME_GHOST_MOST_MS) no faster car is close behind.
   *
   * `pausedForSeconds` (on resume): how long the pause lasted in real time. A hidden tab runs no steps,
   * so the braking it missed is applied now: the speed drops by MISSED_PAUSE_DECEL x the paused time
   * that was not simulated (to zero after a long hide), angular velocity in proportion. Without it
   * (bots, which keep stepping) nothing extra is braked.
   */
  setPaused(paused: boolean, pausedForSeconds = 0): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      this.pausedSteps = 0;
    } else {
      this.ghostSteps = RESUME_GHOST_STEPS;
      this.ghostHold = GHOST_HOLD_STEPS;
      const missed = pausedForSeconds - this.pausedSteps * PHYSICS_DT;
      if (missed > MISSED_PAUSE_MIN) this.brakeInstantly(MISSED_PAUSE_DECEL * this.car.roadGrip * missed);
      this.detector.reset(); // the braking above is not an impact
    }
    this.updateGhost();
    this.snapshot.paused = paused;
  }

  /**
   * Advance one fixed 1/60 s step. If the car has gone far from the floating origin, the origin is
   * shifted inside the step: after the wheel raycasts (which see a consistent world) and before
   * world.step() (which refreshes Rapier's query tree). Shifting between steps instead would leave the
   * next raycasts looking at stale collider positions, and the wheels would miss the road for a step.
   */
  step(input: SimInput): void {
    this.leaveHosting();
    this.maintain();
    const t0 = performance.now();
    const c = this.controls;
    this.snapshot.hardHit = 0;
    if (this.tick % WEATHER_STEPS === 0) this.feelWeather();
    else if (this.conditions.wet > 0) this.feelRoad(); // (at a tunnel's mouth it changes within a few steps)
    if (this.crashed) {
      // Wreck: controls ignored, brakes locked (PlayerCar.locked), still dynamic.
      c.throttle = 0;
      c.brake = 1;
      c.handbrake = false;
      c.steer = smoothSteer(c.steer, 0, PHYSICS_DT, this.car.speed);
    } else if (this.clockFrozen || this.paused) {
      // Held: brake while moving; below 1 m/s use the handbrake instead, because pressing brake that
      // slowly means reverse in this car. The car's own hold-still brake does the rest.
      c.throttle = 0;
      const moving = this.car.speed > 1;
      c.brake = moving ? 1 : 0;
      c.handbrake = !moving;
      c.steer = smoothSteer(c.steer, 0, PHYSICS_DT, this.car.speed);
    } else {
      c.throttle = input.throttle;
      c.brake = input.brake;
      c.handbrake = input.handbrake;
      if (input.analog && input.stick) c.steer = approach(c.steer, stickSteer(input.steer, this.car.speed), STICK_RATE * PHYSICS_DT);
      else c.steer = input.analog ? input.steer : smoothSteer(c.steer, input.steer, PHYSICS_DT, this.car.speed);
      // The player's own car answers as they like it; whatever steers by numbers knows the car as it is built.
      const answer = input.analog && !input.stick ? AS_BUILT : carAnswer();
      this.car.turnIn = answer.turnIn;
      this.car.bite = answer.bite;
      if (input.shift) this.car.drivetrain.shift(input.shift);
    }
    if (input.shift) input.shift = 0;
    const tNext = this.clockFrozen ? this.runTime : this.runTime + PHYSICS_DT;

    const p = this.car.body.translation(this.sp);
    const v = this.car.body.linvel(this.sv);
    // The time of this step, as evenly spaced as the steps (stepTime.ts). By the run clock itself the traffic's bodies went back and forth against
    // us and were up to 40 cm from their picture; friends' states carry it, too, so their cars do not shake beside us.
    const steady = tNext * 1000 + this.snapshot.poseShiftMs;
    this.traffic.preStep(this.trafficSeed, steady / 1000, PHYSICS_DT, this.worldZ(), p, v, halfLength(this.car.id), !this.ghost);
    this.feelChase(tNext * 1000);
    this.car.prePhysics(c, PHYSICS_DT);
    this.lastShift = 0;
    if (Math.abs(this.car.currPos.z) >= REBASE_DISTANCE) {
      const shift = Math.trunc(this.car.currPos.z / REBASE_DISTANCE) * REBASE_DISTANCE;
      this.physics.originZ += shift;
      this.car.shiftZ(-shift);
      this.traffic.shiftZ(-shift);
      this.ragdolls.shiftZ(-shift);
      this.bumps?.shiftZ(-shift);
      this.colliders.rebase();
      this.bodiesOriginZ = this.physics.originZ;
      this.lastShift = shift;
      this.snapshot.pendingShift += shift;
    }
    this.ragdolls.preStep();
    // Not a ghost, not a wreck, not held: then friends drive through us on their page, too.
    this.bumps?.preStep(this.car, steady, PHYSICS_DT, !this.ghost && !this.paused && !this.crashed && !this.clockFrozen);
    this.physics.step();
    this.car.postPhysics();
    this.bumps?.postStep(steady);
    this.traffic.postStep(this.car.chassis, this.onChassisContact);
    this.ragdolls.postStep();
    this.runTime = tNext;
    this.tick = (this.tick + 1) & 0xffff;
    if (this.paused) this.pausedSteps++;
    else if (this.ghostSteps > 0) this.ghostSteps--;
    this.updateGhost();
    if (this.spikes !== undefined) this.overSpikes(this.spikes);
    this.detect();
    this.lastStepMs = performance.now() - t0;
    this.fillSnapshot();
  }

  /**
   * Spawn one ragdoll per seat (`seats[i]` = occupant i's seat, 0 = driver..3) posed in the seats of the
   * car as it was at `crash` (world coordinates, e.g. snapshot.crash or a crash event's state), every
   * part launched with ejectLaunch(seed, seat, crash). Works for the own car and for remote ones,
   * wherever road collision exists: if there is none at crash.pz, nothing spawns. Over the cap, the oldest
   * unfollowed ragdoll is recycled; occupants that still don't fit are skipped. Returns the ids for a
   * prefix of `seats` (ids[i] is seats[i]'s ragdoll), in `out` if given, else in an array reused by the
   * next call (copy it to keep it). Allocates nothing in the physics world.
   * `own`: true only for this client's own car's crash; those ragdolls touch cars (the wreck) after
   * EJECT_IGNORE_CAR_MS. `car`: which car it was (ours, if left out). A remote crash's ragdolls (own = false, the default) never touch a car.
   */
  ejectOccupants(crash: CrashReport, seed: number, seats: readonly number[], own = false, out: number[] = this.ejectIds, car: CarId = this.car.id): number[] {
    this.syncBodiesToOrigin();
    out.length = 0;
    if (this.colliders.covers(crash.pz)) this.ragdolls.eject(crash, seed, seats, out, own, car);
    this.snapshot.ragdollCount = this.ragdolls.fill(this.snapshot.ragdolls);
    return out;
  }

  /** Remove a ragdoll now (no-op for an unknown or already recycled id). */
  releaseRagdoll(id: number): void {
    if (this.ragdolls.release(id)) this.snapshot.ragdollCount = this.ragdolls.fill(this.snapshot.ragdolls);
  }

  /** At most n ragdolls (Low tier 4, others 8); extra ones are released at once, oldest unfollowed first. */
  setRagdollCap(n: number): void {
    this.ragdolls.setCap(n);
    this.snapshot.ragdollCount = this.ragdolls.fill(this.snapshot.ragdolls);
  }

  /** The ragdoll a camera follows (-1: none): it is never recycled to make room. */
  setFollowedRagdoll(id: number): void {
    this.ragdolls.followed = id;
  }

  /**
   * Someone else claimed traffic car `id` (P4): it leaves this client's schedule for the rest of the run
   * (snapshot.removedIds) and its body, if it has one (even a local wreck), is released.
   */
  applyClaim(id: number): void {
    this.traffic.claim(id);
    this.fillSnapshot();
  }

  /**
   * Viewers (riders and spectators run no car physics): keep ragdolls simulated around world z
   * `worldZ` (the watched car). Disables the own car and releases traffic bodies (viewers draw traffic
   * from the schedule), moves the floating origin when worldZ is REBASE_DISTANCE or more from it (then
   * snapshot.pendingShift grows, like a rebase in step(): follow it with takeShift), and builds road
   * collision around worldZ (the whole window on the first call or after a jump, then one chunk a
   * call). Call it every frame while viewing, after any change the game makes to the view origin, and
   * stepRagdolls() for each physics step.
   * step(), restartRun() and restoreCar() end hosting (the car comes back where it was).
   */
  hostRagdolls(worldZ: number): void {
    if (!Number.isFinite(worldZ)) return;
    this.syncBodiesToOrigin();
    // First call, or the watched point jumped: build the whole window now, so a crash a few metres
    // behind the watched car (its pre-impact pose) already has road under it. Otherwise one chunk a call.
    const jump = !this.hosting || Math.abs(worldZ - this.hostZ) > CHUNK.length;
    this.enterHosting();
    this.hostZ = worldZ;
    if (Math.abs(worldZ - this.physics.originZ) >= REBASE_DISTANCE) {
      const origin = Math.trunc(worldZ / REBASE_DISTANCE) * REBASE_DISTANCE;
      const shift = origin - this.physics.originZ;
      this.physics.originZ = origin;
      this.shiftBodies(-shift);
      this.snapshot.pendingShift += shift;
    }
    this.colliders.update(worldZ, jump ? Infinity : 1);
    // (Also for a frame without a physics step: the drawn bodies move with the origin.)
    if (this.snapshot.originZ !== this.physics.originZ) this.snapshot.ragdollCount = this.ragdolls.fill(this.snapshot.ragdolls);
    this.snapshot.originZ = this.physics.originZ;
  }

  /** One physics step for ragdolls only (viewers; the own car is disabled, see hostRagdolls). */
  stepRagdolls(): void {
    this.syncBodiesToOrigin();
    this.enterHosting();
    const t0 = performance.now();
    this.ragdolls.preStep();
    this.physics.step();
    this.ragdolls.postStep();
    this.lastStepMs = performance.now() - t0;
    this.snapshot.originZ = this.physics.originZ;
    this.snapshot.ragdollCount = this.ragdolls.fill(this.snapshot.ragdolls);
  }

  /** The renderer calls this once per frame to follow origin shifts; returns and clears the total. */
  takeShift(): number {
    const s = this.snapshot.pendingShift;
    this.snapshot.pendingShift = 0;
    return s;
  }

  /** Solo: start a new run with a fresh traffic seed, from the first spawn slot. `newRoad`: on a road of its own, too; returns whether the road is another one now. `level`: how full the road is. */
  restart(newRoad = false, level: TrafficLevel = DEFAULT_TRAFFIC): boolean {
    this.runCount++;
    const seed = this.soloSeed ? hashInts(this.seed, this.runCount, this.soloSeed) : hashInts(this.seed, this.runCount), changed = newRoad && this.takeRoad(seed);
    this.restartRun(seed, 0, undefined, undefined, undefined, undefined, level);
    return changed;
  }

  /**
   * Lay the road of the run with this seed, right before restartRun puts the car on it. Everybody in a room does so with the
   * room's seed: game, riders, spectators and bots. Returns whether it is another road than before (the renderer clears its own chunks then).
   */
  takeRoad(runSeed: number): boolean {
    const seed = roadSeedOf(runSeed);
    if (seed === this.road.seed) return false;
    this.road.reseed(seed);
    this.colliders.clear();
    return true;
  }

  /**
   * Put the car at a world pose with a velocity, keeping the run clock and traffic seed: used when a
   * driver rejoins mid-run and the room sends back their last car state. Moves the floating origin to
   * the car, shifts every traffic body with it, and lets scheduled traffic be re-created around the new
   * position. The renderer must rebuild its view afterwards (Game's afterRestart).
   */
  restoreCar(s: {
    px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number;
    vx: number; vy: number; vz: number; wx: number; wy: number; wz: number;
  }): void {
    if (![s.px, s.py, s.pz, s.qx, s.qy, s.qz, s.qw].every(Number.isFinite)) return;
    this.syncBodiesToOrigin();
    this.leaveHosting();
    const origin = Math.trunc(s.pz / REBASE_DISTANCE) * REBASE_DISTANCE;
    const delta = origin - this.physics.originZ;
    if (delta !== 0) {
      this.traffic.shiftZ(-delta);
      this.ragdolls.shiftZ(-delta);
    }
    this.bumps?.clear();
    this.traffic.resetBubble();
    this.physics.originZ = origin;
    this.bodiesOriginZ = origin;
    this.colliders.rebase();
    this.colliders.update(s.pz);
    const n = Math.hypot(s.qx, s.qy, s.qz, s.qw) || 1;
    this.car.resetTo({ x: s.px, y: s.py, z: s.pz - origin }, { x: s.qx / n, y: s.qy / n, z: s.qz / n, w: s.qw / n });
    const fin = (v: number) => (Number.isFinite(v) ? v : 0);
    this.car.body.setLinvel({ x: fin(s.vx), y: fin(s.vy), z: fin(s.vz) }, true);
    this.car.body.setAngvel({ x: fin(s.wx), y: fin(s.wy), z: fin(s.wz) }, true);
    this.car.syncWheels();
    this.detector.reset();
    this.snapshot.pendingShift = 0;
    this.fillSnapshot();
  }

  /**
   * The race is over for us and the picture shows the finish (game/finishShow.ts): nobody sees the road, so the car is a ghost. After
   * it, it is solid once nobody is in its way and nobody faster close behind, as after a pause.
   */
  coast(on: boolean): void {
    if (on === this.coasting) return;
    this.coasting = on;
    this.ghostHold = on ? 0 : GHOST_HOLD_STEPS;
    this.updateGhost();
  }

  /** Our car has another engine from now on. Police chase: and it drives through everybody for a moment (as after a pause); Pass the Bomb (`ghost` false): it stays as solid as it is. */
  retune(tune: Tune, ghost = true): void {
    this.car.retune(tune);
    if (this.crashed || !ghost) return;
    this.ghostSteps = Math.max(this.ghostSteps, RESUME_GHOST_STEPS);
    this.ghostHold = GHOST_HOLD_STEPS;
    this.updateGhost();
  }

  /**
   * Our car is on the road again after a crash, in the middle of a run: whole, rolling at `speed` (m/s) along the line
   * `offset` metres beside the middle of the road, and a ghost at first, as after a pause. The run's clock and the other wrecks stay as
   * they are; the traffic we hit is gone (on everybody's page: GhostWrecks.clearOf), or we would run into our own accident again.
   * `ghostMs`: a ghost for so long only, and then until nobody is in us (Pass the Bomb, after a leap: its clock runs, and it can hit nobody before).
   */
  comeBack(worldZ: number, offset: number, speed: number, ghostMs?: number): void {
    this.crashed = false;
    this.car.locked = this.car.thrown = false;
    this.boost.clear();
    this.tyres.fresh();
    this.traffic.clearHits();
    this.snapshot.crash = null;
    this.snapshot.hardHit = 0;
    this.controls.steer = 0;
    this.putOnRoad(worldZ, offset, speed);
    this.paused = true;
    this.pausedSteps = 0;
    this.setPaused(false);
    this.newLife = true;
    if (ghostMs !== undefined) { this.ghostSteps = Math.round(ghostMs / 1000 / PHYSICS_DT); this.ghostHold = 0; }
    this.fillSnapshot();
  }

  /**
   * Pass the Bomb: it goes off on our roof. The car is thrown up and is a wreck from now on, told as any crash is (snapshot.crash): everybody is thrown
   * out of it. False: it lies there after a crash already, and stays as it is.
   */
  blowUp(): boolean {
    if (this.crashed) return false;
    const { car, crashState: out, sv } = this, p = car.currPos, q = car.currRot, side = (this.tick & 1) === 0 ? 1 : -1;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), n = Math.hypot(fx, fz);
    out.px = p.x; out.py = p.y; out.pz = this.worldZ();
    out.qx = q.x; out.qy = q.y; out.qz = q.z; out.qw = q.w;
    car.body.linvel(sv);
    out.vx = sv.x; out.vy = sv.y; out.vz = sv.z;
    sv.y += BLAST.up;
    car.body.setLinvel(sv, true);
    const after = out.after;
    after.vx = sv.x; after.vy = sv.y; after.vz = sv.z;
    car.body.angvel(sv);
    out.wx = sv.x; out.wy = sv.y; out.wz = sv.z;
    // (Tipped over its nose or its tail, across the way it points: level, so that it comes down on its wheels or nearly.)
    if (n > 0.1) { sv.x += (side * BLAST.tip * fz) / n; sv.z -= (side * BLAST.tip * fx) / n; }
    sv.y += side * BLAST.turn;
    car.body.setAngvel(sv, true);
    after.wy = sv.y;
    // The people fly the way it points.
    out.dx = n > 0.1 ? fx / n : 0; out.dy = 0; out.dz = n > 0.1 ? fz / n : 1;
    out.runMs = Math.round(this.runTime * 1000);
    this.wreck(out);
    car.thrown = true;
    return true;
  }

  /** Our car points along the road, `offset` metres beside its middle, and rolls at `speed`. All else about it stays. */
  putOnRoad(worldZ: number, offset: number, speed: number): void {
    const p = this.road.levelAt(worldZ, offset), t = this.road.tangent(worldZ), yaw = Math.atan2(t.x, t.z), climb = (this.road.elevation(worldZ + 1) - this.road.elevation(worldZ - 1)) / 2;
    this.restoreCar({
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT + 0.02, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: speed * t.x, vy: speed * t.z * climb, vz: speed * t.z, wx: 0, wy: 0, wz: 0,
    });
  }

  /**
   * Stand the car on the hard shoulder at the start: the idle car behind the start menu, with traffic
   * flowing past. Call right after a restart (the run clock and traffic go on as they are).
   */
  parkOnShoulder(): void {
    const p = this.road.levelAt(START_Z, -(ROAD.outerEdge - ROAD.outerShoulder / 2));
    const t = this.road.tangent(START_Z);
    const yaw = Math.atan2(t.x, t.z);
    this.restoreCar({
      px: p.x, py: p.y + BODY_ORIGIN_HEIGHT + 0.02, pz: p.z, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
      vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    });
  }

  /**
   * Start a run with a given traffic seed from spawn slot 0..7 (multiplayer: from the server's run), in the chosen
   * car and weather, or in the ones the room wrote into the run.
   */
  restartRun(trafficSeed: number, slot: number, car: CarId = this.chosenCar, sky: Readonly<SkyChoice> = this.chosenSky, amount: TrafficAmount = 'normal', tune: Tune = 'own', level: TrafficLevel = DEFAULT_TRAFFIC): void {
    this.leaveHosting();
    setTrafficAmount(amount, level);
    this.traffic.clear();
    this.bumps?.clear();
    this.ragdolls.releaseAll();
    this.ragdolls.followed = -1;
    this.physics.originZ = 0;
    this.bodiesOriginZ = 0;
    this.colliders.rebase();
    this.colliders.update(START_Z);
    const { pos, rot } = this.startPose(slot);
    if (this.car.id !== car || this.car.spec !== specOf(car, tune)) this.car.setCar(car, tune);
    this.car.resetTo(pos, rot);
    this.controls.steer = 0;
    this.runTime = 0;
    this.lastSyncRunTime = Number.NaN;
    this.stepTime.reset();
    this.snapshot.poseShiftMs = 0;
    this.trafficSeed = trafficSeed >>> 0;
    this.sky = sky;
    this.paused = false;
    this.ghostSteps = 0;
    this.coasting = false;
    this.ghostHold = 0;
    this.pausedSteps = 0;
    this.crashed = false;
    this.spikes = undefined;
    this.boost.clear();
    this.tyres.clear();
    this.car.locked = this.car.thrown = false;
    this.feelWeather();
    this.detector.reset();
    this.updateGhost();
    this.snapshot.paused = false;
    this.snapshot.pendingShift = 0;
    this.snapshot.crash = null;
    this.snapshot.hardHit = 0;
    this.fillSnapshot();
  }

  dispose(): void {
    this.physics.dispose();
  }

  /**
   * P7: rain takes grip from the tyres. Not from a wreck: the other players' screens work out where it slides with a
   * formula made for a dry road (render/ghostWreck.ts), and both should come to rest in the same place. In a tunnel it is dry.
   */
  private feelWeather(): void {
    conditionsAt(this.trafficSeed, this.sky, this.runTime, this.conditions);
    this.feelRoad();
  }

  /** Police chase: what boost and flat tyres do to the car in this step. */
  private feelChase(t: number): void {
    const { car, boost } = this, on = boost.on, flat = this.tyres.flat(t);
    if (!this.paused) boost.step(PHYSICS_DT);
    car.power = on ? BOOST.power : 1;
    car.faster = on ? BOOST.top : 1;
    car.tyreGrip = flat && !this.crashed ? SPIKES.grip : 1; // (a wreck slides as on everybody's page: see feelWeather)
    car.limp = flat ? SPIKES.top : Number.POSITIVE_INFINITY;
  }

  private overSpikes(s: Readonly<Spikes>): void {
    const p = this.car.currPos, z = this.worldZ();
    if (this.tyres.step(s, this.runTime * 1000, z, Math.abs(z - s.z) < 20 ? this.road.offsetAt(p.x, z) : 0, halfWidth(this.car.id), this.ghost || this.paused || this.crashed)) this.spiked++;
  }

  private feelRoad(): void {
    this.car.roadGrip = this.crashed ? 1 : wetGrip(this.conditions, this.car.speed, coverAt(this.road.seed, this.car.currPos.z + this.physics.originZ));
  }

  /** Crash detection after a step: feed the detector the car's state and act on its verdict. */
  private detect(): void {
    const car = this.car;
    const t = car.currPos, q = car.currRot;
    const v = car.body.linvel(this.sv);
    const vx = v.x, vy = v.y, vz = v.z;
    const w = car.body.angvel(this.sv);
    const wy = w.y;
    this.detector.push(t.x, t.y, t.z + this.physics.originZ, q.x, q.y, q.z, q.w, vx, vy, vz, w.x, w.y, w.z);
    const enabled = !this.crashed && !this.paused && !this.ghost && !this.clockFrozen
      && this.runTime * 1000 >= CRASH_DETECT_GRACE_MS;
    const upDot = 1 - 2 * (q.x * q.x + q.z * q.z);
    const verdict = this.detector.evaluate(enabled, upDot, car.airborneSeconds);
    if (verdict === 'crash') {
      const r = this.detector.report, out = this.crashState;
      out.px = r.px; out.py = r.py; out.pz = r.pz;
      out.qx = r.qx; out.qy = r.qy; out.qz = r.qz; out.qw = r.qw;
      out.vx = r.vx; out.vy = r.vy; out.vz = r.vz;
      out.wx = r.wx; out.wy = r.wy; out.wz = r.wz;
      out.dx = r.dx; out.dy = r.dy; out.dz = r.dz;
      const after = out.after; // the impact is over within this step or two: how the wreck moves on
      after.vx = vx; after.vy = vy; after.vz = vz; after.wy = wy;
      out.runMs = Math.round(this.runTime * 1000);
      this.wreck(out);
    } else if (verdict === 'hit') {
      this.snapshot.hardHit = this.detector.dv;
    }
  }

  /** From now on our car is a wreck. */
  private wreck(crash: CrashState): void {
    const { car } = this;
    this.crashed = this.traffic.sliding = true;
    this.boost.clear();
    this.tyres.fresh();
    car.tyreGrip = 1;
    car.roadGrip = 1; // see feelWeather, which only looks now and then
    car.locked = true;
    this.snapshot.crash = crash;
  }

  /** Move every body (car, traffic, ragdolls) and the road colliders by dz after an origin change. */
  private shiftBodies(dz: number): void {
    this.car.shiftZ(dz);
    this.traffic.shiftZ(dz);
    this.ragdolls.shiftZ(dz);
    this.bumps?.shiftZ(dz);
    this.colliders.rebase();
    this.bodiesOriginZ = this.physics.originZ;
  }

  /** If physics.originZ was moved without the bodies (the game's view origin), move them to match. */
  private syncBodiesToOrigin(): void {
    const d = this.physics.originZ - this.bodiesOriginZ;
    if (d !== 0) this.shiftBodies(-d);
  }

  private enterHosting(): void {
    if (this.hosting) return;
    this.hosting = true;
    this.hostZ = this.worldZ();
    this.car.body.setEnabled(false);
    this.traffic.releaseBodies();
    this.bumps?.clear();
  }

  private leaveHosting(): void {
    if (!this.hosting) return;
    this.hosting = false;
    this.car.body.setEnabled(true);
    this.car.syncWheels();
  }

  /** Take `dv` m/s off the car's speed at once (linear and angular velocity scaled alike). */
  private brakeInstantly(dv: number): void {
    const body = this.car.body;
    const v = body.linvel(this.sv);
    const speed = Math.hypot(v.x, v.y, v.z);
    const k = speed > dv ? (speed - dv) / speed : 0;
    v.x *= k; v.y *= k; v.z *= k;
    body.setLinvel(v, true);
    const w = body.angvel(this.sv);
    w.x *= k; w.y *= k; w.z *= k;
    body.setAngvel(w, true);
    this.car.syncWheels();
    this.fillSnapshot();
  }

  private updateGhost(): void {
    let ghost = this.paused || this.coasting || this.ghostSteps > 0;
    if (!ghost && this.ghost) {
      // Turning solid inside a traffic car would fling both apart: wait until the way is clear.
      const t = this.car.currPos, q = this.car.currRot;
      const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      ghost = this.traffic.overlapsBox(t.x, t.z, fx, fz, halfLength(this.car.id), halfWidth(this.car.id),
        this.ghostJumped ? 0 : GHOST_MARGIN_LONG, this.ghostJumped ? 0 : GHOST_MARGIN_LAT);
      if (!ghost && this.ghostHold > 0) {
        this.ghostHold--;
        const z = t.z + this.bodiesOriginZ;
        ghost = this.traffic.closingIn(this.trafficSeed, this.runTime, this.road.alongAt(t.x, z), this.road.offsetAt(t.x, z), this.car.body.linvel(this.sv).z, halfLength(this.car.id), halfWidth(this.car.id), CLOSING_SECONDS, this.newLife ? AHEAD_SECONDS : 0);
      }
    }
    if (this.paused || !ghost) this.ghostJumped = this.newLife = false;
    if (ghost !== this.ghost) {
      this.ghost = ghost;
      this.car.setGhost(ghost);
    }
    this.snapshot.ghost = ghost;
  }

  private fillSnapshot(): void {
    const s = this.snapshot;
    const car = this.car;
    s.runTime = this.runTime;
    s.originZ = this.physics.originZ;
    s.tick = this.tick;
    s.throttle = this.controls.throttle;
    s.brake = this.controls.brake;
    s.handbrake = this.controls.handbrake;
    s.airborne = car.airborneSeconds > 0;
    const pp = car.prevPos, pr = car.prevRot, cp = car.currPos, cr = car.currRot;
    s.carPrev.x = pp.x; s.carPrev.y = pp.y; s.carPrev.z = pp.z;
    s.carPrev.qx = pr.x; s.carPrev.qy = pr.y; s.carPrev.qz = pr.z; s.carPrev.qw = pr.w;
    s.carCurr.x = cp.x; s.carCurr.y = cp.y; s.carCurr.z = cp.z;
    s.carCurr.qx = cr.x; s.carCurr.qy = cr.y; s.carCurr.qz = cr.z; s.carCurr.qw = cr.w;
    const v = car.body.linvel(this.sv);
    s.velocity.x = v.x; s.velocity.y = v.y; s.velocity.z = v.z;
    const w = car.body.angvel(this.sv);
    s.angularVelocity.x = w.x; s.angularVelocity.y = w.y; s.angularVelocity.z = w.z;
    s.speed = car.speed;
    s.steer = this.controls.steer;
    s.gear = car.drivetrain.gear;
    s.rpm = car.drivetrain.rpm;
    s.redline = car.spec.engine.redline;
    s.helps = car.helps;
    const vc = car.vehicle;
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i];
      const conn = vc.wheelChassisConnectionPointCs(i);
      const len = vc.wheelSuspensionLength(i) ?? 0.3;
      if (conn) {
        w.x = conn.x; w.y = conn.y - len; w.z = conn.z;
      }
      w.spin = car.wheels[i].spin;
      w.slide = car.wheels[i].slide;
      w.scrub = car.wheels[i].scrub;
      w.steer = i < 2 ? car.steerAngle : 0;
    }
    let n = 0, d = 0;
    for (const e of this.traffic.entries.values()) {
      if (e.mode === 'kinematic') continue; // (that one is where the schedule has it)
      const list = e.mode === 'hit' ? s.wrecks : s.driven, k = e.mode === 'hit' ? n++ : d++;
      const out = list[k] ?? (list[k] = { id: 0, model: 0, colorIndex: 0, prev: newPose(), curr: newPose() });
      out.id = e.id;
      out.model = e.model;
      out.colorIndex = e.colorIndex;
      copyPose(e.prev, out.prev);
      copyPose(e.curr, out.curr);
    }
    s.wreckCount = n; s.drivenCount = d;
    const hits = this.traffic.newHits;
    const nh = this.traffic.newHitCount;
    for (let i = 0; i < nh; i++) {
      const out = s.newHits[i] ?? (s.newHits[i] = { id: 0, state: newBodyState() });
      out.id = hits[i].id;
      Object.assign(out.state, hits[i].state);
    }
    s.newHitCount = nh;
    s.touchCount = this.traffic.newTouchCount;
    for (let i = 0; i < s.touchCount; i++) s.touches[i] = this.traffic.newTouches[i];
    s.ragdollCount = this.ragdolls.fill(s.ragdolls);
  }

  private startPose(slot: number): { pos: { x: number; y: number; z: number }; rot: { x: number; y: number; z: number; w: number } } {
    const { lane, zOffset } = slot === 0 ? { lane: START_LANE, zOffset: 0 } : spawnSlot(slot);
    const z = START_Z + zOffset;
    const p = this.road.levelAt(z, ROAD.laneOffset(lane, -1));
    const t = this.road.tangent(z);
    const yaw = Math.atan2(t.x, t.z);
    return {
      // Just above the resting height, so the wheel rays reach the road on the first step.
      pos: { x: p.x, y: p.y + BODY_ORIGIN_HEIGHT + 0.02, z: this.physics.localZ(p.z) },
      rot: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    };
  }
}
