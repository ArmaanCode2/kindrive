// One multiplayer session: the room connection, the lobby state (the pure reducer in
// ui/lobbyState.ts), remote car trackers, and what a shared run does to the simulation each frame:
//   beforeSteps: start a new run on our spawn slot (restartRun), hold the clock during the countdown,
//                hold the car (pause) whenever we are not driving or the connection is down, and put a
//                rejoining driver's car back where the room last saw it;
//   afterSteps:  keep the run clock on the session clock, send our car state at CAR_STATE_HZ and our head
//                direction at HEAD_STATE_HZ, sample every other car, and play due events (the horn).
//
// Two timelines (plan 5.9). A driver sees the other cars extrapolated to the present (RemoteCarTracker).
// Riders and spectators have no car of their own: they watch the whole world on the playback timeline
// (PlaybackClock, 80-1000 ms in the past, adapting to the link) with every car interpolated between real samples
// (InterpolatedCarTracker); the game draws traffic and plays events at that same time. The playback
// pieces are created the first time this client watches, never for a driver.
//
// P4: crash and claim events go into timeline queues (runEvents.ts) that the game's crash code drains at
// this client's timeline; a viewer keeps drawing a crashed car until its playback reaches the crash. The
// session sends our own crash (re-sent after a reconnect until the room has us out) and our claims. When a
// run ends, viewers keep watching it for RESULTS_DELAY_MS plus their playback delay (the epilogue: same timeline, same camera target,
// trackers kept) before the lobby and the results; `localCrashView` (set by the game while you watch your
// own ragdoll) keeps the present-time view of a driver who just crashed.
//
// No DOM and no three.js: the game passes visibility in and reads `remotes`, `heads` and the view.
// Per-frame paths do not allocate (reused records, preallocated poses, indexed loops).
//
// P5: the connection also talks to the other players' pages directly (net/meshConnection.ts); positions and heads
// arrive here as one clean stream, whichever way they came. A crash also comes straight from the crashing player's
// page, a second or so before the room has judged it: it plays at once, with the seed and the occupants worked out
// here by the room's own rules. The room's copy then changes nothing if it says the same; if it differs, what played
// is taken back (`undone`) and the room's version plays; if it never comes although the room still shows that car
// driving, it is taken back too.
import { DEFAULT_CAR, type CarId, type Tune } from '../vehicle/cars';
import { DEFAULT_LOOK, type LookId } from './characters';
import { PHYSICS_DT } from '../physics/physics';
import { RANDOM_SKY, type SkyChoice } from '../world/conditions';
import { DEFAULT_TRAFFIC, type TrafficLevel } from '../traffic/conveyor';
import type {
  CarStateRecord, DirectCrash, InterpolatedCarTracker, LinkInfo, PlaybackClock, RemoteCarTracker, RemotePose, RoomConnection, RoomConnectionOptions,
} from '../net/contracts';
import type { PedalFrame } from '../net/pedalFrames';
import {
  createInterpolatedCarTracker, createMeshConnection, createPlaybackClock, createRemoteCarTracker, newCarStateRecord,
  newHeadStateRecord,
} from '../net/index';
import { EXTRAPOLATE_LIMIT_MS, MAX_HERMITE_GAP_MS } from '../net/interpolatedCars';
import { MAX_PLAYBACK_DELAY_MS } from '../net/playbackClock';
import {
  BUILD_ID, CAR_FLAG, CAR_STATE_HZ, HEAD_STATE_HZ, isBodyMotion, isBodyState, isCrashReport, MAX_CLAIMS_PER_RUN, MAX_PLAYERS, PASSENGER_SEATS, pickBodyMotion, pickBodyState,
  pickCrashReport, pickDid, PROTOCOL_VERSION, RESULTS_DELAY_MS, START_DELAY_MS, type BodyMotion, type BodyState, type ComeBack, type CrashReport, type Did, type Play, type PlayerInfo, type PlayerRole, type RoomSnapshot,
  type RunInfo, type SeatRef, type ServerMessage,
} from '../net/protocol';
import {
  findPlayer, hasCar, initialLobbyState, lobbyReducer, runToStart, viewModeOf, type LobbyAction, type LobbyState, type ViewMode,
} from '../ui/lobbyState';
import { acceptSample, fillCarState, poseRunMs, SendSchedule } from './carState';
import type { BumpCars } from './bumpCars';
import { carGap } from './bumpCars';
import { holdAt, holdNow, leapBehind, LEAP_BEHIND_M, noHitBack, type BombState } from './bomb';
import { BombPart, bangOf, isDue, waitsForBang } from './bombPart';
import { ejectSeed } from './eject';
import { ChaseSight } from './chaseSight';
import { everPolice, HEAD_START_MS, isPolice, reachOf, waits, WITH_M, type ChaseState } from './chase';
import { spikesIn } from './spikes';
import { CRUISE, hasTeams, levelOf, modeOf, sameRace, startZ, type RaceChoice } from './race';
import { allGuided, blindCar, counts, GUIDE_SEAT, guideOf, HEARTS, isBlind, TAPS_A_SECOND, teamCars, type BlindCar, type Tap, type TeamCar } from './copilot';
import { DidLog, PEDALS_HOLD_MS, PEDALS_HOLD_ROOM_MS, PedalsIn, type Pedals } from './pedals';
import { COME_BACK_M, COME_BACK_SLOWEST, Lives, speedBack } from './lives';
import { shownSteer, steerFromWire } from '../vehicle/handling';
import { smoothAngle, type HeadAngles } from './look';
import type { SimInput } from './simulation';
import { CARS_KNOWN, copyClaimEvent, copyCrashEvent, newClaimEvent, newCrashEvent, remember, TimelineQueue, WRECK_EVENTS, type CrashEventRecord } from './runEvents';
import type { SimSnapshot } from './snapshot';
import { driverIds, SpectatorTarget } from './spectate';
import { StandInView } from './standInView';
import { EventQueue, eventRunMs } from './timeline';
import { halfLength, halfWidth } from '../vehicle/shapes';

/** What the session drives: the game's simulation plus the game-level resets of a new run. */
export interface RunHost {
  readonly snapshot: SimSnapshot;
  /**
   * sim.restartRun plus the renderer's resets (chunks, stepper, cameras). Car, weather, time of day and traffic are what the
   * room wrote into the run, not what is chosen here now: a reload in the middle of a run brings the same ones back. A host
   * that does not hand on `traffic` has other cars on the road than everybody else.
   */
  startRun(seed: number, slot: number, car: CarId, sky: SkyChoice, race: RaceChoice, tune: Tune, traffic: TrafficLevel): void;
  /** Our car is another one under the bonnet from now on (Simulation.retune). Police chase: and a ghost for a moment; Pass the Bomb (`ghost` false): as solid as it was. */
  retune?(tune: Tune, ghost?: boolean): void;
  /**
   * Whether friends' cars can be bumped into in the run that is about to start (Simulation.setBumps): called right before
   * startRun. What it returns is told who drives where, every frame. Optional: without it one drives through everybody.
   */
  setBumps?(on: boolean): BumpCars | null;
  setClockFrozen(frozen: boolean): void;
  syncRunTime(seconds: number): void;
  /** On resume, `pausedForSeconds` is how long the pause lasted in real time (see Simulation.setPaused). */
  setPaused(paused: boolean, pausedForSeconds?: number): void;
  /**
   * P3 rejoin: put the car at the room's last known state of it (Simulation.restoreCar plus the
   * renderer's resets). Optional: without it a rejoining driver starts from the spawn slot.
   */
  restoreCar?(state: CarStateRecord): void;
  /** Our car is on the road again after a crash, in the middle of the run (Simulation.comeBack plus the end of the crash scene): near world z `z`, rolling at `speed`, m/s; `beside`: right behind the car of this player, who comes back too; `ghostMs`: a ghost for so long only. */
  comeBack?(z: number, speed: number, beside?: number, ghostMs?: number): void;
  /** Pass the Bomb: it goes off in our car (Simulation.blowUp). What follows is a crash like any other. */
  blowUp?(): void;
}

export interface SessionOptions {
  code: string;
  /** Full WebSocket URL of the room. */
  url: string;
  nickname: string;
  clientId: string;
  host: RunHost;
  /** Monotonic local clock, ms (performance.now by default). */
  localNow?: () => number;
  createConnection?: (opts: RoomConnectionOptions) => RoomConnection;
  createTracker?: () => RemoteCarTracker;
  /** Riders and spectators (P3): one per watched car. Created only once this client watches. */
  createInterpolatedTracker?: () => InterpolatedCarTracker;
  /** Riders and spectators (P3): the delayed playback timeline. Created only once this client watches. */
  createPlaybackClock?: () => PlaybackClock;
  onChange?: (state: LobbyState) => void;
  /** P4: this tab's storage (sessionStorage): our crash in the current run survives a reload. */
  store?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  /** For a room this page just made: the weather and time it starts with, and how full the road is. */
  sky?: Readonly<SkyChoice>;
  traffic?: TrafficLevel;
}

/** Another player's car as it should be drawn this frame. */
export interface RemoteCar {
  visible: boolean;
  /** Stale ("connection lost") or a ghost (paused, or just resumed). */
  faded: boolean;
  readonly pose: RemotePose;
}

/** Don't repeat the same pause message more often than this while the room catches up. */
const PAUSE_RESEND_MS = 1000;
/**
 * Ready, restart, hazards and role presses together: at most this many a second after a first burst. The
 * room allows 2 a second with a burst of 4 (STATE_CHANGES_PER_SECOND) and throws out who keeps going over it;
 * the one left over is for a tab being hidden. A press beyond that does nothing.
 */
const TAPS_PER_SECOND = 2;
const TAP_BURST = 3;
/** Signs of life while out of the run (the room marks us away after AWAY_AFTER_MS without one): one per this long. */
const ACTIVITY_GAP_MS = 25_000;
/** The same once marked away: the first one brings us back; again only if the room has not said so yet. */
const ACTIVITY_AWAY_GAP_MS = 1000;
const FADE_FLAGS = CAR_FLAG.GHOST | CAR_FLAG.PAUSED;
/**
 * A remote car is drawn faded ("connection lost") only once its tracker has reported stale this long
 * without a break: under ordinary latency `stale` flips on and off, and the car would flicker.
 */
const STALE_FADE_MS = 300;
/** The room drops honks closer together than this; so do we, so a local honk is always one others hear. */
const HORN_GAP_MS = 300;
/**
 * A rejoining driver's stored car state is applied up to this long after the run was put on the
 * simulation; later, the car has been driven from the spawn slot and a jump back would be worse.
 */
const RESTORE_WINDOW_MS = 1500;
/** Head direction: at most HEAD_STATE_HZ (1 ms slack for frame timestamps), and re-sent this often unchanged. */
const HEAD_MIN_GAP_MS = 1000 / HEAD_STATE_HZ - 1;
const HEAD_KEEPALIVE_MS = 2000;
/** A joining viewer waits this long for a live car sample before drawing cars at their stored states. */
export const VIEW_WAIT_LIVE_MS = 1000;
/** Steps of the HEAD_STATE frame's i8 angles (protocol.ts): a change smaller than one step isn't sent. */
const HEAD_YAW_STEPS = 127 / Math.PI;
const HEAD_PITCH_STEPS = 127 / (Math.PI / 2);

/** Crash events waiting at once (one per driver per run; stale ones from an earlier run are dropped). */
const CRASH_QUEUE = MAX_PLAYERS * 2;
/** Our crash goes out again this often while the room still shows us with a car. */
export const CRASH_RESEND_MS = 1000;
/** The room hears of a closer pass no more often than this. */
/**
 * A crash heard directly is taken back when the room has not told of it this long after, while it shows the driver
 * driving. The crashing page repeats its report every second; the way through the room can take 3 s.
 */
export const CRASH_CONFIRM_MS = 8000;
/** And in any case this long after, whatever that driver's connection does (longer than the room waits for a lost driver). */
export const CRASH_CONFIRM_MAX_MS = 25_000;
/** sessionStorage key prefix (plus the room code) of our crash in the current run. */
export const CRASH_STORE_PREFIX = 'kindrive.crash.';
/** The room is asked for our car again after this long without it. */
const CAR_ASK_MS = 2000;
/** So long the leader's wish for teams is said again, ms. */
const TEAMS_ASK_FOR_MS = 7000;
/** Car and look: this long between two messages, whoever clicks through them quickly. (The room takes two a second and throws out who sends many more.) */
const CHOICE_GAP_MS = 600;

/** Police who come back to the others from far behind roll as fast as the last runner, but no faster than this, m/s. */
const CATCH_UP_FASTEST = 45;
/** Two cars that come back within so long and so near to each other would stand in the same place. (Later than that the others see the first one, and make room.) */
const SAME_MOMENT_MS = 1200;
const SAME_PLACE_M = 120;
/** Police chase, near a catch: our place goes to the room this often, ms. */
const PLACE_EVERY_MS = 200;
/** After R brought us back to the chase, the key does nothing for so long. */
const CATCH_UP_KEY_MS = 4000;
/** Police who want to come back with a runner who crashed ask again so often, and wait so long for the first place of that car. */
const ASK_BACK_MS = 500;
const WITH_WAIT_MS = 1500;
/** Pass the Bomb, R: the car is a ghost for so long after the leap (its clock runs, and it can hit nobody before); it is asked for again for so long. */
const LEAP_GHOST_MS = 500;
const ASK_LEAP_FOR_MS = 3000;
/** This near to the bomb car, m, places go to the room every PLACE_EVERY_MS, from both sides. */
const BOMB_CLOSE_M = 60;
/** Further apart than this two cars cannot be on top of each other, m between their middles. */
const NO_TOUCH_M = 12;
/** Our page shows the bang of our own car if its simulation is no further behind than this; and it waits so long for the crash to be seen, ms. */
const BLOW_LATE_MS = 1000;
const BLOW_SEEN_MS = 500;

/** Our own crash in a run. */
interface OwnCrash {
  runId: number;
  /** Which life of our car it ended. */
  life: number;
  runMs: number;
  state: CrashReport;
  after?: BodyMotion;
  /** Two Drivers: what the car was told to do shortly before. */
  did?: Did;
}

/** Two Drivers: who we are in our car. `back`: we ride, and nothing we press moves it. */
export type DuoPart = 'steers' | 'pedals' | 'back';

/**
 * Two Drivers: the pedals (0..1) and the wheel (-1..1, left is positive) of the car we are in, as far as this page knows them right now.
 * The wheel goes by the front wheels, on every page: a key is all or nothing, and a short tap hardly turns them.
 */
export interface TeamInputs extends Pedals { wheel: number }

/** `after` for a message: only the known fields, or nothing when it is absent or malformed. */
function motion(after: unknown): { after?: BodyMotion } {
  return isBodyMotion(after) ? { after: pickBodyMotion(after) } : {};
}

type CrashMessage = Extract<ServerMessage, { t: 'event'; kind: 'crash' }>;

const BODY_KEYS = ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz', 'dx', 'dy', 'dz'] as const;
const MOTION_KEYS = ['vx', 'vy', 'vz', 'wy'] as const;

/** Whether two tellings of a crash play the same: everything but the time the room stamped it. */
function sameCrash(a: CrashMessage, b: CrashMessage): boolean {
  if (a.runMs !== b.runMs || a.seed !== b.seed || a.occupants.length !== b.occupants.length) return false;
  for (let i = 0; i < a.occupants.length; i++) if (a.occupants[i] !== b.occupants[i] || a.seats[i] !== b.seats[i]) return false;
  for (const k of BODY_KEYS) if (a.state[k] !== b.state[k]) return false;
  if (!a.after || !b.after) return a.after === b.after;
  for (const k of MOTION_KEYS) if (a.after[k] !== b.after[k]) return false;
  return true;
}

/** The run that just ended, kept on screen for RESULTS_DELAY_MS. */
interface Epilogue {
  run: RunInfo;
  /** Local time it ends, ms. */
  until: number;
  mode: ViewMode;
  watched: number;
  seat: number;
  /** Police chase: who was police in the end, a bit per slot. */
  police: number;
  /** Pass the Bomb: how it stood in the end. */
  bomb: BombState | null;
}

const newPose = (): RemotePose => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false,
});

export class MultiplayerSession {
  state: LobbyState;
  /** Called after every state change (not every frame). */
  onChange: (state: LobbyState) => void;
  /** A car honked (player id of its driver): play the horn now. Own honks are played on the press. */
  onHorn: (car: number) => void = () => {};
  /** Co-pilot: our guide taps our shoulder. */
  onTap: (way: Tap) => void = () => {};
  /** Indexed by slot. Own slot and empty slots stay invisible. */
  readonly remotes: RemoteCar[];
  /** Every player's head direction as drawn (smoothed toward what they send), by slot. */
  readonly heads: HeadAngles[] = [];
  /** Own head direction, set by the game every frame; sent at HEAD_STATE_HZ while driving or riding. */
  readonly ownHead: HeadAngles = { yaw: 0, pitch: 0 };
  /** Run currently applied to the simulation (-1: none). */
  appliedRunId = -1;
  /** Playback run time of this frame (riders and spectators), ms; NaN otherwise. */
  playbackMs = Number.NaN;
  private conn: RoomConnection | null = null;
  private readonly trackers: (RemoteCarTracker | null)[] = [];
  private hidden = false;
  private readonly localNow: () => number;
  private readonly schedule = new SendSchedule(CAR_STATE_HZ);
  private readonly record: CarStateRecord = newCarStateRecord();
  private lastPauseSent: boolean | null = null;
  private activityAt = Number.NEGATIVE_INFINITY;
  private taps = TAP_BURST;
  private tapsAt = Number.NEGATIVE_INFINITY;
  private lastPauseAt = -Infinity;
  /** Paused state last given to the simulation, and since when (local ms). */
  private simPaused = false;
  private simPausedSince = 0;
  /** Per slot: local time the remote car turned stale (-1: not stale). */
  private readonly staleSince: number[] = [];
  // ---- P3
  private mode: ViewMode = 'none';
  private readonly target = new SpectatorTarget();
  private readonly drivers: number[] = [];
  private driverCount = 0;
  /** Playback pieces, created the first time this client watches. */
  private playback: PlaybackClock | null = null;
  /** The playback clock has observed a live sample this run (its time is meaningful). */
  private liveSeen = false;
  /** How far the last drawn frame was behind the present, ms (0 on the present-time views). */
  private viewLagMs = 0;
  /** Per car: its newest state carries the PAUSED flag (a hidden tab sends no more after it). */
  private readonly lastPaused: boolean[] = new Array<boolean>(MAX_PLAYERS).fill(false);
  /** Local time the viewer started waiting for a live sample (NaN: not waiting). */
  private viewWaitSince = Number.NaN;
  private readonly interps: InterpolatedCarTracker[] = [];
  /** The playback pieces could not be created: viewers fall back to the present-time trackers. */
  private playbackFailed = false;
  private lastFrameAt = Number.NaN;
  private readonly events = new EventQueue();
  private readonly playHorn = (car: number): void => this.onHorn(car);
  private hornAt = -Infinity;
  /** Co-pilot: when we tapped our driver's shoulder last, and the run in which we have wiped the glass. */
  private shoulderAt = -Infinity;
  private peekedRun = -1;
  private readonly headTargets: HeadAngles[] = [];
  private readonly headRecord = newHeadStateRecord();
  /** Head direction last sent, in the frame's i8 steps (NaN: send at the next chance), and when. */
  private headSentYaw = Number.NaN;
  private headSentPitch = Number.NaN;
  private headSentAt = -Infinity;
  /**
   * Other cars' states that arrived before the clock synced (the room replays every car's last state
   * right after a welcome; a paused or disconnected driver sends nothing newer): the newest per slot,
   * with the run it belongs to (-1: none kept). Pushed to the trackers once the clock is known.
   */
  private readonly keptRecords: CarStateRecord[] = [];
  private readonly keptRunIds: number[] = [];
  private keptCount = 0;
  // Rejoin: the room's last state of our own car, waiting to be applied.
  private restoreRunId = -1;
  private restoreDeadline = Number.NaN;
  private restorePending = false;
  private readonly restoreRecord: CarStateRecord = newCarStateRecord();
  // ---- P4
  /** Crash events of this run waiting for this client's timeline (the game drains them). */
  readonly crashes = new TimelineQueue(CRASH_QUEUE, newCrashEvent);
  /** Other players' claims of this run waiting for this client's timeline (the game drains them). */
  readonly claims = new TimelineQueue(MAX_CLAIMS_PER_RUN, newClaimEvent);
  /** How wrecks of this run really move on, waiting the same way. */
  readonly wrecks = new TimelineQueue(WRECK_EVENTS, newClaimEvent);
  /**
   * Set by the game while you watch your own ragdoll right after your crash: the room already has you out
   * (spectating), but you keep seeing the present like a driver until you pick a seat or close the menu.
   */
  localCrashView = false;
  /** The run whose end this session saw (running -> lobby): the room's `results` are its results. -1: none. */
  endedRunId = -1;
  /** The ended run whose results the player closed (-1: none). */
  private dismissedRunId = -1;
  /** P7: the car this player chose, and what the room was last told. */
  private wantedCar: CarId | null = null;
  private wantedLook: LookId | null = null;
  private lookAskedAt = Number.NEGATIVE_INFINITY;
  /** When the last choice of a car or a look went out. */
  private choseAt = Number.NEGATIVE_INFINITY;
  private carAsked: CarId | null = null;
  private carAskedAt = Number.NEGATIVE_INFINITY;
  /** The leader's pick until the room has it. */
  private wantedSky: SkyChoice | null = null;
  private skyAskedAt = Number.NEGATIVE_INFINITY;
  private wantedRace: RaceChoice | null = null;
  private raceAskedAt = Number.NEGATIVE_INFINITY;
  private wantedBumping: boolean | null = null;
  private bumpingAskedAt = Number.NEGATIVE_INFINITY;
  private wantedTraffic: TrafficLevel | null = null;
  private trafficAskedAt = Number.NEGATIVE_INFINITY;
  private wantedEndless: boolean | null = null;
  private endlessAskedAt = Number.NEGATIVE_INFINITY;
  /** Friends' cars we can bump into in the run applied last (null: the room has it off), and where each is drawn then. */
  private bumps: BumpCars | null = null;
  private readonly standIns = Array.from({ length: MAX_PLAYERS }, () => new StandInView());
  /** Our time at the gate, told again until the room has it. */
  private pendingFinish: { runId: number; runMs: number } | null = null;
  private finishSentAt = Number.NEGATIVE_INFINITY;
  /** The run we touched the traffic in (strict), told again until the room has us out. */
  private touchedRunId = -1;
  private touchSentAt = Number.NEGATIVE_INFINITY;
  /** Last one out: the cut (its room time) our place was sent for. */
  private cutTold = Number.NaN;
  /** "Drive next run" went out during this run: said again after a reconnect (the room may have missed it). */
  private driveNextSent = false;
  /** When the cars crashed and came back in this run. Viewers draw a car until its crash. */
  private readonly lives = new Lives();
  /** Per slot: run time of the newest position taken in (-1: none in this run). */
  private readonly newestMs = new Float64Array(MAX_PLAYERS).fill(-1);
  /** Crashes heard directly and not yet from the room, per car: the event we made of it, and since when. */
  private readonly provisional: ({ msg: CrashMessage; at: number; since: number } | null)[] = new Array<null>(MAX_PLAYERS).fill(null);
  /** Cars whose crash, as far as it has played, is to be taken back (the game's crash code empties this). */
  readonly undone: number[] = [];
  /** Traffic cars that had left the schedule for good before we came into this run, wrecks and all (the game's crash code follows this). */
  readonly gone: number[] = [];
  /** Traffic cars claimed in this run, as far as we know. */
  private readonly claimSeen = new Set<number>();
  /** Room time of the welcome that brought us into a running run: crashes up to it are over (see CrashEventRecord.past). */
  private pastUntil = Number.NEGATIVE_INFINITY;
  /** Our own crash report, re-sent until the room has us out of the run. */
  private pendingCrash: OwnCrash | null = null;
  /** The last crash of our car, kept until the car is back: it says where, and how fast. */
  private ownCrash: OwnCrash | null = null;
  private crashSentAt = Number.NEGATIVE_INFINITY;
  /** The run our car crashed in (here, or before a reload of this tab), and which life that ended: never driven again in that one. -1: none. */
  private crashedRunId = -1;
  private crashedLife = -1;
  /** The life of our car the simulation has. */
  private livedLife = 0;
  /** Police chase: the clocks of the runners as this page sees them, and what our car has under the bonnet. */
  readonly sight = new ChaseSight();
  private tune: Tune = 'own';
  private placeToldAt = Number.NEGATIVE_INFINITY;
  private caughtUpAt = Number.NEGATIVE_INFINITY;
  private epilogue: Epilogue | null = null;
  // ---- Two Drivers
  /** What both do right now, for everybody in the car; new in every picture (afterSteps). The pedal player's own press is in it at once. */
  readonly inputs: TeamInputs = { throttle: 0, brake: 0, handbrake: false, wheel: 0 };
  /** The pedals of the one beside us (we steer), and whose they are: another player, page or run begins with none. */
  private readonly pedalsIn = new PedalsIn();
  private pedalsRun = -1;
  private pedalsOf = -1;
  private pedalsLink: number | undefined = undefined;
  /** Our own foot (we have the pedals), and the last run we had them in. */
  private readonly foot: Pedals = { throttle: 0, brake: 0, handbrake: false };
  private footRun = -1;
  /** What our car was told lately, for the lines after a crash. */
  private readonly didLog = new DidLog();
  /** Per slot: the pedals and front wheels of the newest place that came; and what was done before its last crash. */
  private readonly told: TeamInputs[] = Array.from({ length: MAX_PLAYERS }, () => ({ throttle: 0, brake: 0, handbrake: false, wheel: 0 }));
  private readonly dids: ({ runMs: number; did: Did } | null)[] = new Array<null>(MAX_PLAYERS).fill(null);

  constructor(private readonly opts: SessionOptions) {
    this.state = initialLobbyState(opts.code);
    this.onChange = opts.onChange ?? (() => {});
    // (Random is what a new room has anyway.)
    if (opts.sky && (opts.sky.weather !== RANDOM_SKY.weather || opts.sky.time !== RANDOM_SKY.time)) this.wantedSky = { ...opts.sky };
    if (opts.traffic && opts.traffic !== DEFAULT_TRAFFIC) this.wantedTraffic = opts.traffic;
    this.localNow = opts.localNow ?? (() => performance.now());
    this.remotes = [];
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.remotes.push({ visible: false, faded: false, pose: newPose() });
      this.trackers.push(null);
      this.staleSince.push(-1);
      this.heads.push({ yaw: 0, pitch: 0 });
      this.headTargets.push({ yaw: 0, pitch: 0 });
      this.drivers.push(-1);
      this.keptRecords.push(newCarStateRecord());
      this.keptRunIds.push(-1);
    }
  }

  get code(): string { return this.opts.code; }
  get you(): number { return this.state.you; }

  /** True while the local car is in the current run (input goes to the car). */
  get driving(): boolean {
    const s = this.state;
    const run = s.room?.run;
    return !s.failure && s.room?.phase === 'running' && !!run && run.runId === this.appliedRunId && hasCar(findPlayer(s.room, s.you));
  }

  /** How this client takes part in the run: drive, ride, spectate, or none (lobby). */
  get viewMode(): ViewMode { return this.mode; }

  /**
   * Riding or spectating: no car of our own; the world is drawn on the playback timeline. Not while the
   * game holds the present-time view on your own ragdoll after a crash (localCrashView).
   */
  get viewing(): boolean { return (this.mode === 'ride' || this.mode === 'spectate') && !this.localCrashView && !this.blowing; }

  /** The run that ended is still on screen (RESULTS_DELAY_MS after the room went back to the lobby). */
  get inEpilogue(): boolean { return this.epilogue !== null; }

  /** The run end this session saw is over on screen: show its results (the room's `results`). */
  get resultsReady(): boolean {
    return this.endedRunId >= 0 && this.endedRunId !== this.dismissedRunId && this.epilogue === null
      && this.state.room?.phase === 'lobby' && !this.state.failure;
  }

  /** The player closed the results of the run that just ended (per session: another room starts fresh). */
  dismissResults(): void {
    this.dismissedRunId = this.endedRunId;
  }

  /** Run id of the run on this client's timeline (the room's, or the one in its epilogue); -1 none. */
  get timelineRunId(): number {
    return this.timelineRun()?.runId ?? -1;
  }

  /** Weather and time of day of the run on this client's timeline; in the lobby, of the next one. */
  get timelineSky(): Readonly<SkyChoice> {
    return this.timelineRun()?.sky ?? this.state.room?.sky ?? RANDOM_SKY;
  }

  /** Race or cruise of the run on this client's timeline; in the lobby, of the next one. */
  get timelineRace(): Readonly<RaceChoice> {
    return this.timelineRun()?.race ?? this.state.room?.race ?? CRUISE;
  }

  /** How full the road is in the run on this client's timeline; in the lobby, as usual. */
  get timelineTraffic(): TrafficLevel {
    const run = this.timelineRun();
    return run ? levelOf(run.race, run.traffic) : DEFAULT_TRAFFIC;
  }

  /** Last one out: until the next cut, ms (NaN: there is none). */
  cutInMs(): number {
    const at = this.play?.cut?.at ?? null, conn = this.conn;
    return at === null || !conn || !conn.clock.synced ? Number.NaN : Math.max(0, at - conn.clock.now());
  }

  /** How the run under way stands, in a mode with rules of its own; null otherwise. */
  get play(): Readonly<Play> | null {
    const room = this.state.room;
    return room?.phase === 'running' ? room.play ?? null : null;
  }

  /** The moment of a cut has passed in our simulation: the room hears at once where our car is, not when its turn comes. */
  private tellCut(): void {
    const at = this.play?.cut?.at ?? null, run = this.state.room?.run;
    if (at === null || !run || at === this.cutTold || !this.driving || this.appliedRunId !== run.runId) return;
    if (poseRunMs(this.opts.host.snapshot) < at - run.t0) return; // (the time its place is sent with: a moment before the cut it would not count)
    this.cutTold = at;
    this.sendOwnState();
    this.conn?.flush?.();
  }

  /** A race with somebody through the gate: ms until it ends at the latest; NaN otherwise. */
  raceEndsInMs(): number {
    const ends = this.state.room?.phase === 'running' ? this.state.room.raceEnds : undefined, conn = this.conn;
    return ends === undefined || !conn || !conn.clock.synced ? Number.NaN : Math.max(0, ends - conn.clock.now());
  }

  /** The car player `slot` drives in the run on this client's timeline; in the lobby, the one they chose. */
  carOf(slot: number): CarId {
    return this.timelineRun()?.cars[slot] ?? findPlayer(this.state.room, slot)?.car ?? DEFAULT_CAR;
  }

  /** Who player `slot` is to look at. */
  lookOf(slot: number): LookId {
    return findPlayer(this.state.room, slot)?.look ?? DEFAULT_LOOK;
  }

  /** Traffic seed of the run on this client's timeline (the epilogue keeps the ended run's); 0 none. */
  get timelineSeed(): number {
    return this.timelineRun()?.seed ?? 0;
  }

  /** The car the camera follows: our own (drive), the host car (ride), the target (spectate); -1 none. */
  get watchedCar(): number {
    if (this.epilogue) return this.epilogue.watched;
    switch (this.mode) {
      case 'drive': return this.state.you;
      case 'ride': return findPlayer(this.state.room, this.state.you)?.seat?.car ?? -1;
      case 'spectate': return this.target.target;
      default: return -1;
    }
  }

  /** Seat the camera sits in when in cockpit view: ours when riding, the driver's otherwise. */
  get watchedSeat(): number {
    if (this.epilogue) return this.epilogue.seat;
    return this.mode === 'ride' ? findPlayer(this.state.room, this.state.you)?.seat?.seat ?? 0 : 0;
  }

  /** Spectator: the camera holds on a car whose driver just went out. */
  get holdingTarget(): boolean { return this.mode === 'spectate' && this.target.holding; }

  /** The car we are in (driver id): our own while driving, the host car while riding; -1 otherwise. */
  myCar(): number {
    const me = findPlayer(this.state.room, this.state.you);
    if (!me || this.state.room?.phase !== 'running') return -1;
    if (hasCar(me)) return me.id;
    if (me.status === 'riding' && me.seat && hasCar(findPlayer(this.state.room, me.seat.car))) return me.seat.car;
    return -1;
  }

  /** How the player in `slot` is reached (P5): directly or through the room, and the delay. Null: yourself, or nobody. */
  linkInfo(slot: number): LinkInfo | null {
    return this.conn?.linkInfo?.(slot) ?? null;
  }

  /** Hazard lights of driver `car`'s car, from the room. */
  carHazards(car: number): boolean {
    return findPlayer(this.state.room, car)?.hazards ?? false;
  }

  connect(): void {
    if (this.conn) return;
    const o = this.opts;
    try {
      this.conn = (o.createConnection ?? createMeshConnection)({
        url: o.url,
        hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: o.nickname, clientId: o.clientId, build: BUILD_ID },
        localNow: this.localNow,
        events: {
          onMessage: (msg) => {
            if (msg.t === 'event') this.onEvent(msg);
            else this.dispatch({ type: 'message', msg });
          },
          onCarState: (rec) => this.onCarState(rec),
          onHeadState: (rec) => {
            const id = rec.playerId;
            if (id === this.state.you || id < 0 || id >= MAX_PLAYERS) return;
            const h = this.headTargets[id];
            h.yaw = Number.isFinite(rec.yaw) ? rec.yaw : 0;
            h.pitch = Number.isFinite(rec.pitch) ? rec.pitch : 0;
          },
          onStateChange: (state) => {
            this.dispatch({ type: 'connection', state });
            if (state === 'open') {
              // The room forgets a hidden tab with the old socket, and may have marked our car paused while
              // the link was down. Nothing else: a reconnect alone is no sign that anybody is here.
              if (this.hidden || this.hasCarNow()) this.syncPause(true);
              this.forgetHeadSent(); // others get our head direction again at once
              this.resendCrash(); // a crash reported while the link was down never arrived
              // "Drive next run" may have been lost with the link: the room takes a repeat for free.
              if (this.driveNextSent && this.state.standingRole === 'driver') this.conn?.sendControl({ t: 'role', role: 'driver' });
            }
          },
          onFatal: (code, message) => this.dispatch({ type: 'fatal', code, message }),
          onDirectCrash: (crash) => this.onDirectCrash(crash),
          onTap: (from, way) => this.tapped(from, way),
          onPedals: (p, direct) => this.onPedals(p, direct),
          onBump: (from, bump) => {
            if (this.driving && this.runMs() >= 0) this.bumps?.hear(from, bump);
          },
          correctionM: (slot) => this.trackers[slot]?.largestCorrectionM ?? Number.NaN,
        },
      });
      this.conn.connect();
    } catch (err) {
      const conn = this.conn;
      this.conn = null;
      try { conn?.close(); } catch { /* already broken */ }
      this.dispatch({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  close(): void {
    const conn = this.conn;
    this.conn = null;
    conn?.close();
    for (const r of this.remotes) r.visible = false;
  }

  /** Run time now on the session clock, ms (negative during the countdown); NaN without an applied run. */
  runMs(): number {
    const run = this.timelineRun();
    if (!run || run.runId !== this.appliedRunId) return Number.NaN;
    return this.presentRunMs();
  }

  /**
   * Present run time of the room's current run on the session clock (any role), ms; NaN without one. In the
   * epilogue, of the run that just ended.
   */
  presentRunMs(): number {
    const run = this.timelineRun();
    const conn = this.conn;
    if (!run || !conn || !conn.clock.synced) return Number.NaN;
    return conn.clock.now() - run.t0;
  }

  /** The room's running run, or the ended one during its epilogue. */
  private timelineRun(): RunInfo | null {
    const room = this.state.room;
    if (room?.phase === 'running' && room.run) return room.run;
    return this.epilogue ? this.epilogue.run : null;
  }

  /** Run time for the countdown label: drivers on their applied run, riders and spectators on the room's. */
  countdownRunMs(): number {
    if (this.driving) return this.runMs();
    return this.viewing ? this.presentRunMs() : Number.NaN;
  }

  /** The run time the world is drawn at: playback for riders and spectators, the present for drivers. */
  timelineMs(): number {
    return this.viewing ? this.playbackMs : this.runMs();
  }

  /** Tab hidden or shown. Acts at once: a hidden tab gets no more animation frames. */
  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    // (Pass the Bomb: how near the bomb car was as we went counts. So where we are comes before the news that we are gone.)
    if (hidden && this.bomb !== null && this.driving && this.conn?.state === 'open') { this.sendOwnState(); this.conn.flush?.(); }
    this.hidden = hidden;
    this.applyPaused();
    this.syncPause(true); // every change goes out, even if the room hasn't confirmed the previous one
    const conn = this.conn;
    if (hidden && this.duoPart === 'pedals') {
      // Nobody has their foot on them any more, and no picture comes that would say so.
      this.foot.throttle = this.foot.brake = 0;
      this.foot.handbrake = false;
      conn?.sendPedals?.(this.myCar(), this.foot, true);
    }
    if (hidden && conn && conn.state === 'open' && this.driving) {
      // One last frame with the PAUSED flag, so the others stop extrapolating our car.
      this.sendOwnState();
    }
  }

  /**
   * The player touched the controls (keys, mouse, gamepad). While they are out and watching, keep a ready
   * lobby waiting, or are marked away, the room hears of it now and then; otherwise nothing is sent. Cheap enough for every input event.
   */
  noteActivity(): void {
    this.touchedAt = this.localNow();
    const me = findPlayer(this.state.room, this.state.you);
    if (!me || this.hidden || !(me.away || me.status === 'out' || this.keepsWaiting(me))) return;
    const now = this.localNow();
    if (now - this.activityAt < (me.away ? ACTIVITY_AWAY_GAP_MS : ACTIVITY_GAP_MS)) return;
    this.activityAt = now;
    this.syncPause(true);
  }

  /** When the player last touched anything, by our clock. */
  touchedAt = 0;

  /** Somebody else is in the room. (Also one who has touched nothing for a while: they may be watching, and wait for the end of the run.) */
  get othersHere(): boolean {
    const { room, you } = this.state;
    if (room) for (const p of room.players) if (p.id !== you && p.connected) return true;
    return false;
  }

  /** The line to the room stands. */
  get online(): boolean { return this.conn?.state === 'open'; }

  /** We are not ready in the lobby while somebody else is (a leader who does nothing then loses the lead). */
  private keepsWaiting(me: PlayerInfo): boolean {
    const room = this.state.room;
    if (room?.phase !== 'lobby' || me.ready) return false;
    for (const p of room.players) if (p.ready) return true;
    return false;
  }

  /** Room for one more press right now (see TAPS_PER_SECOND)? */
  private takeTap(): boolean {
    const now = this.localNow();
    this.taps = Math.min(TAP_BURST, this.taps + ((now - this.tapsAt) / 1000) * TAPS_PER_SECOND);
    this.tapsAt = now;
    if (this.taps < 1) return false;
    this.taps--;
    return true;
  }

  toggleReady(): void {
    const s = this.state;
    const me = findPlayer(s.room, s.you);
    if (!me || !this.conn || s.failure || s.room?.phase !== 'lobby' || !this.takeTap()) return;
    this.conn.sendControl({ t: 'ready', ready: !me.ready });
  }

  /**
   * R in multiplayer: press restart, or take the press back. The room decides; we only ask. Not during
   * the countdown (the room ignores presses then).
   */
  /** Our car, or the one we ride in, comes back by itself after a crash. */
  get comesBack(): boolean {
    const car = this.myCar(), p = findPlayer(this.state.room, car);
    if (!p || p.finish !== undefined || (this.bomb !== null && bangOf(this.bomb, car) !== null)) return false;
    const team = this.team;
    // (With the last heart it does not. As soon as the room has taken that heart, it says when the car is back.)
    // (A guide who goes while it is down does not keep it there.)
    const endless = this.state.room?.run?.endless === true;
    // (Two Drivers: whoever has to do both alone drives on with the hearts that are left.)
    if (team) return ((!team.alone || this.duo !== null) && (endless || team.hits < HEARTS - 1)) || ((endless || team.hits < HEARTS) && (p.back?.ms ?? 0) > this.timelineMs());
    return endless || this.police(car);
  }

  // ---------------------------------------------------------------- Co-pilot

  /** The teams of the run under way (null: it is no such run). */
  get blind(): readonly BlindCar[] | null { return this.state.room?.phase === 'running' ? this.play?.blind ?? null : null; }

  /** The same of Two Drivers. */
  get duo(): readonly TeamCar[] | null { return this.state.room?.phase === 'running' ? this.play?.duo ?? null : null; }

  /** The teams of either mode: hearts, seats and the gate are the same in both. */
  get teams(): readonly BlindCar[] | null { return this.state.room?.phase === 'running' ? teamCars(this.play) : null; }

  /** The team we drive, guide or ride in, in either mode. */
  get team(): Readonly<BlindCar> | null { return blindCar(this.teams, this.myCar()); }

  /** We drive, and our windows are fogged up. */
  get blindfold(): boolean { return this.driving && isBlind(this.state.room, this.state.you); }

  /**
   * The driver sees from their seat alone, and so does whoever sits in the back; only the guide may look from anywhere. Until the gate.
   * Two Drivers: everybody in the car, also when whoever steers has the pedals, too.
   */
  get seatOnly(): boolean {
    if (this.mode === 'spectate') return false;
    if (this.duo !== null) return this.team !== null && findPlayer(this.state.room, this.myCar())?.finish === undefined;
    return counts(this.state.room, this.myCar()) && !this.guiding;
  }

  /** Co-pilot: we sit in the front seat and say where to go. */
  get guiding(): boolean { return blindCar(this.blind, this.myCar()) !== null && guideOf(this.state.room?.players ?? [], this.myCar())?.id === this.state.you; }

  /** How long ago what we see was, ms; 0 where nothing has shown yet how late places come (the start: until then the view waits as far back as it can). */
  get pictureLateMs(): number { return this.liveSeen && this.presentRunMs() > MAX_PLAYBACK_DELAY_MS ? this.viewLagMs : 0; }

  /** Ask for teams for everybody (in the lobby). */
  makeTeams(): void {
    const now = this.localNow();
    if (this.state.room?.phase !== 'lobby') return;
    if (!(now < this.teamsUntil)) this.teamsAskedAt = Number.NEGATIVE_INFINITY;
    this.teamsUntil = now + TEAMS_ASK_FOR_MS;
    this.syncTeams();
  }

  /** The leader wants teams: asked again until every driver has a guide. The room may not know yet that the mode is Co-pilot, or have heard too much at once. */
  private syncTeams(): void {
    const room = this.state.room, now = this.localNow();
    if (!(now < this.teamsUntil)) return;
    if (this.state.failure || room?.phase !== 'lobby' || !hasTeams(modeOf(this.race)) || (Number.isFinite(this.teamsAskedAt) && allGuided(room.players.filter((p) => p.connected && !p.away)))) { this.teamsUntil = Number.NEGATIVE_INFINITY; return; }
    if (!hasTeams(modeOf(room.race)) || now - this.teamsAskedAt < CAR_ASK_MS || this.conn?.state !== 'open') return;
    this.teamsAskedAt = now;
    this.conn.sendControl({ t: 'teams' });
  }
  private teamsUntil = Number.NEGATIVE_INFINITY;
  private teamsAskedAt = Number.NEGATIVE_INFINITY;

  /** Wipe the glass: false if it was done already, or cannot be. */
  peek(): boolean {
    const team = this.team, ms = this.runMs();
    if (!this.blindfold || !team || team.peek !== undefined || this.peekedRun === this.appliedRunId || !(ms >= 0) || this.conn?.state !== 'open') return false;
    if (this.crashedIn(this.appliedRunId, this.livedLife) || ms < this.newestOwnBack()) return false; // (a wreck lies there: nothing to be seen)
    this.peekedRun = this.appliedRunId;
    this.peekedMs = Math.round(ms);
    this.peekSentAt = Number.NEGATIVE_INFINITY;
    this.syncPeek(this.localNow());
    return true;
  }

  /** The room is told until it knows: the peek has its price, also when the connection goes just then. */
  private syncPeek(now: number): void {
    if (this.peekedRun < 0 || this.peekedRun !== this.appliedRunId || now - this.peekSentAt < CRASH_RESEND_MS || this.conn?.state !== 'open' || !this.driving) return;
    const team = this.team;
    if (!team || team.peek !== undefined || findPlayer(this.state.room, this.state.you)?.finish !== undefined) return;
    this.conn.sendControl({ t: 'peek', runMs: this.peekedMs });
    this.peekSentAt = now;
  }
  private peekedMs = 0;
  private peekSentAt = Number.NEGATIVE_INFINITY;

  /** Tap the driver's shoulder: straight to their page, or through the room. False: too soon, or not our part. */
  tap(way: Tap): boolean {
    const now = this.localNow(), conn = this.conn, car = this.myCar();
    if (!conn || !this.guiding || this.state.room?.run?.race.taps === false || now - this.shoulderAt < 1000 / TAPS_A_SECOND) return false;
    this.shoulderAt = now;
    if (!conn.sendTap?.(car, way)) conn.sendControl({ t: 'tap', way });
    return true;
  }

  /** From a page (`from`) or from the room (-1, which has looked who it is). */
  private tapped(from: number, way: Tap): void {
    const room = this.state.room;
    if (!this.driving || !room || blindCar(this.blind, this.myCar()) === null || room.run?.race.taps === false || (from >= 0 && guideOf(room.players, this.state.you)?.id !== from)) return;
    this.onTap(way);
  }

  // ---------------------------------------------------------------- Two Drivers

  /** Our part in the car (null: it is no such run, or we are in no team). Whoever is `team.alone` steers and has the pedals, too. */
  get duoPart(): DuoPart | null {
    const team = this.duo === null ? null : this.team;
    if (team === null) return null;
    if (team.slot === this.state.you) return 'steers';
    return !team.alone && findPlayer(this.state.room, this.state.you)?.seat?.seat === GUIDE_SEAT ? 'pedals' : 'back';
  }

  /**
   * We only ride, though we had the pedals in this run or sit where they are: we were away for too long, and somebody else has them now
   * (`team.alone`: whoever steers). Also after the page was opened again, for whoever began with them.
   */
  get lostPedals(): boolean {
    if (this.duoPart !== 'back') return false;
    const team = this.team!, you = this.state.you;
    return this.footRun === this.state.room?.run?.runId || team.crew[1] === you || findPlayer(this.state.room, you)?.seat?.seat === GUIDE_SEAT;
  }

  /** We steer, and the pedals of the one beside us arrive. (False: the car rolls out and brakes gently.) */
  get pedalsHeard(): boolean { return this.duoPart === 'steers' && !this.team!.alone && this.pedalsIn.live(this.localNow()); }

  /**
   * Once a picture, with what the player presses (`input`: straight from the keys or the gamepad), before the physics steps; `drives`: it is on
   * its way into our car. Whoever has the pedals sends theirs to the car. Whoever steers gets them in `input`, in place of their own, unless
   * nobody is left to press them. In every other mode nothing happens. True: a foot is on the pedals of our car.
   */
  shareControls(input: SimInput, drives: boolean): boolean {
    const part = this.duoPart;
    if (part === 'pedals') {
      const f = this.foot;
      f.throttle = input.throttle;
      f.brake = input.brake;
      f.handbrake = input.handbrake;
      this.footRun = this.state.room!.run!.runId;
      this.conn?.sendPedals?.(this.myCar(), f);
      return false;
    }
    if (part !== 'steers') return false;
    const o = this.inputs;
    if (!drives) { // (a wreck: nothing reaches it)
      o.throttle = o.brake = o.wheel = 0;
      o.handbrake = false;
      return false;
    }
    let pressed = input.throttle > 0 || input.brake > 0 || input.handbrake, live = true;
    if (!this.team!.alone) {
      const now = this.localNow(), v = this.opts.host.snapshot.speed;
      this.newFoot();
      this.pedalsIn.read(now, v, input);
      live = this.pedalsIn.live(now);
      pressed = this.pedalsIn.pressed(now);
    }
    const s = this.opts.host.snapshot, wheel = shownSteer(s.wheels[0].steer, Math.sqrt(s.velocity.x * s.velocity.x + s.velocity.z * s.velocity.z)); // (as `ingest` has it of a friend's car)
    this.didLog.note(s.runTime * 1000, live ? input.throttle : 0, live ? input.brake : 0, wheel); // (a car that brakes by itself: nobody is told that they did)
    o.throttle = input.throttle;
    o.brake = input.brake;
    o.handbrake = input.handbrake;
    o.wheel = wheel;
    return pressed;
  }

  /** Somebody else sits beside us now, or on a page that has been opened again, or it is another run: what was pressed before is over. */
  private newFoot(): void {
    const room = this.state.room, front = room ? guideOf(room.players, this.state.you) : null, run = room?.run?.runId ?? -1;
    if (run === this.pedalsRun && (front?.id ?? -1) === this.pedalsOf && front?.link === this.pedalsLink) return;
    this.pedalsRun = run;
    this.pedalsOf = front?.id ?? -1;
    this.pedalsLink = front?.link;
    this.pedalsIn.clear();
  }

  /** The pedals of the one beside us. (The connection has looked whose they are, and that the team still has two.) */
  private onPedals(p: Readonly<PedalFrame>, direct: boolean): void {
    if (this.duoPart !== 'steers' || this.team!.alone) return;
    this.newFoot();
    const now = this.localNow(), was = this.pedalsIn.pressed(now);
    if (!this.pedalsIn.hear(p.seq, p.throttle, p.brake, p.handbrake, now, direct ? PEDALS_HOLD_MS : PEDALS_HOLD_ROOM_MS)) return;
    if (was || this.pedalsIn.pressed(now)) this.touchedAt = now; // ("Still there?" asks both of them)
  }

  /** What both do, for whoever does not steer: their own foot as it is, the rest as the car last said. */
  private showInputs(): void {
    const part = this.duoPart, o = this.inputs;
    if (part === null) {
      if (o.throttle > 0 || o.brake > 0 || o.handbrake || o.wheel !== 0) { o.throttle = o.brake = o.wheel = 0; o.handbrake = false; }
      return;
    }
    if (part === 'steers') return;
    // (Nothing reaches a wreck; our own foot is where it is.)
    const slot = this.myCar(), car = this.told[slot], lies = this.lives.gone(slot, this.timelineMs()), own = part === 'pedals', feet = own ? this.foot : car, on = own || !lies;
    o.throttle = on ? feet.throttle : 0;
    o.brake = on ? feet.brake : 0;
    o.handbrake = on && feet.handbrake;
    o.wheel = lies ? 0 : car.wheel;
  }

  /**
   * What was done in the car of `slot` shortly before its last crash, once that has happened on our timeline (`runMs`: when it was); else
   * null. The same object until the next crash.
   */
  didIn(slot: number): Readonly<{ runMs: number; did: Did }> | null {
    const d = this.dids[slot] ?? null;
    return d !== null && this.timelineMs() >= d.runMs ? d : null;
  }

  /** (Told again, by the room after the page itself: it stays the same one.) */
  private keepDid(car: number, runMs: number, did: Did): void {
    if (this.dids[car]?.runMs !== runMs) this.dids[car] = { runMs, did };
  }

  toggleRestart(): void {
    const s = this.state;
    const me = findPlayer(s.room, s.you);
    if (!me || !this.conn || s.failure || s.room?.phase !== 'running') return;
    if (this.presentRunMs() < 0 || this.keyRests || !this.takeTap()) return;
    // Police chase, left behind: the same key brings the car back to the others. (Pressed again on the way there, it is no vote.)
    const now = this.localNow(), leaps = this.nobodyAhead;
    if (leaps) this.leapAskedAt = now;
    this.asksBack = this.lostRunner >= 0 || leaps;
    if (this.farBehind || this.asksBack) { this.caughtUpAt = now; this.conn.sendControl({ t: 'catchUp' }); }
    else if (now - this.caughtUpAt > CATCH_UP_KEY_MS) this.conn.sendControl({ t: 'restart', press: !me.restart });
  }

  /** Said again until the room has it: the clock it goes by can be a second behind ours, and there is no time to press twice. */
  private syncBack(now: number): void {
    if (!this.asksBack || now - this.caughtUpAt < ASK_BACK_MS) return;
    this.asksBack = this.lostRunner >= 0 || (now - this.leapAskedAt < ASK_LEAP_FOR_MS && this.nobodyAhead);
    if (!this.asksBack || this.conn?.state !== 'open') return;
    this.caughtUpAt = now;
    this.conn.sendControl({ t: 'catchUp' });
  }
  private asksBack = false;
  private leapAskedAt = Number.NEGATIVE_INFINITY;

  /** What R does now: a vote for another run, or one as soon as the countdown is over, or nothing of the kind (police far behind the others come back with it). */
  get voting(): 'now' | 'soon' | 'none' {
    if (this.state.failure || this.state.room?.phase !== 'running' || this.farBehind || this.lostRunner >= 0 || this.nobodyAhead || this.keyRests || this.localNow() - this.caughtUpAt <= CATCH_UP_KEY_MS) return 'none';
    return this.presentRunMs() < 0 ? 'soon' : 'now';
  }

  /** The car this player wants from the next run on. The room is told until it has it (see syncCar). */
  chooseCar(car: CarId): void {
    this.wantedCar = car;
    this.syncCar();
  }

  /** Who this player is to look at. The room is told until it has it, as with the car. */
  chooseLook(look: LookId): void {
    if (look !== this.wantedLook) this.lookAskedAt = Number.NEGATIVE_INFINITY;
    this.wantedLook = look;
    this.syncCar();
  }

  /** The leader chooses weather and time of day from the next run on. */
  chooseSky(sky: Readonly<SkyChoice>): void {
    if (!findPlayer(this.state.room, this.state.you)?.leader) return;
    this.wantedSky = { weather: sky.weather, time: sky.time };
    this.skyAskedAt = Number.NEGATIVE_INFINITY;
    this.syncSky();
  }

  /** The choice for the next run: the room's, or our own pick on its way there. */
  get sky(): Readonly<SkyChoice> {
    return this.wantedSky ?? this.state.room?.sky ?? RANDOM_SKY;
  }

  /**
   * Tell the room the leader's pick until it has it: a message can be lost with the connection, or be one too many.
   * What the room says right after a pick may still be the answer to the one before, so it counts only after a while.
   */
  private syncSky(): void {
    const want = this.wantedSky, room = this.state.room;
    if (!want || !room) return;
    if (this.state.failure || !findPlayer(room, this.state.you)?.leader) { this.wantedSky = null; return; }
    const now = this.localNow();
    if (now - this.skyAskedAt < CAR_ASK_MS) return;
    if (Number.isFinite(this.skyAskedAt) && room.sky.weather === want.weather && room.sky.time === want.time) { this.wantedSky = null; return; }
    if (!this.conn || this.conn.state !== 'open') return;
    this.skyAskedAt = now;
    this.conn.sendControl({ t: 'sky', sky: want });
  }

  /** The leader chooses race or cruise from the next run on. */
  chooseRace(race: Readonly<RaceChoice>): void {
    if (!findPlayer(this.state.room, this.state.you)?.leader) return;
    // (Into a chase and out of it the room sets both switches itself: a wish from before that is not said again.)
    if ((modeOf(race) === 'chase') !== (modeOf(this.race) === 'chase')) this.wantedBumping = this.wantedEndless = null;
    this.wantedRace = { ...race };
    this.raceAskedAt = Number.NEGATIVE_INFINITY;
    this.syncRace();
  }

  /** Race or cruise for the next run: the room's, or our own pick on its way there. */
  get race(): Readonly<RaceChoice> {
    return this.wantedRace ?? this.state.room?.race ?? CRUISE;
  }

  /** As syncSky. */
  private syncRace(): void {
    const want = this.wantedRace, room = this.state.room;
    if (!want || !room) return;
    if (this.state.failure || !findPlayer(room, this.state.you)?.leader) { this.wantedRace = null; return; }
    const now = this.localNow();
    if (now - this.raceAskedAt < CAR_ASK_MS) return;
    if (Number.isFinite(this.raceAskedAt) && sameRace(room.race, want)) { this.wantedRace = null; return; }
    if (!this.conn || this.conn.state !== 'open') return;
    this.raceAskedAt = now;
    this.conn.sendControl({ t: 'race', race: want });
  }

  /** The room's leader picks whether the cars can bump into each other: from the next run on. */
  chooseBumping(on: boolean): void {
    if (!findPlayer(this.state.room, this.state.you)?.leader) return;
    this.wantedBumping = on;
    this.bumpingAskedAt = Number.NEGATIVE_INFINITY;
    this.syncBumping();
  }

  /** Whether the cars can bump into each other in the next run: the room's choice, or our own on its way there. */
  get bumping(): boolean {
    return this.wantedBumping ?? this.state.room?.bumping ?? false;
  }

  /** As syncSky. */
  private syncBumping(): void {
    const want = this.wantedBumping, room = this.state.room;
    if (want === null || !room) return;
    if (this.state.failure || !findPlayer(room, this.state.you)?.leader) { this.wantedBumping = null; return; }
    const now = this.localNow();
    if (now - this.bumpingAskedAt < CAR_ASK_MS) return;
    if (Number.isFinite(this.bumpingAskedAt) && (room.bumping ?? false) === want) { this.wantedBumping = null; return; }
    if (!this.conn || this.conn.state !== 'open') return;
    this.bumpingAskedAt = now;
    this.conn.sendControl({ t: 'bumping', bumping: want });
  }

  /** The room's leader picks how full the road is: from the next run on. */
  chooseTraffic(traffic: TrafficLevel): void {
    if (!findPlayer(this.state.room, this.state.you)?.leader) return;
    this.wantedTraffic = traffic;
    this.trafficAskedAt = Number.NEGATIVE_INFINITY;
    this.syncTraffic();
  }

  /** How full the road is from the next run on: the room's choice, or our own on its way there. */
  get traffic(): TrafficLevel {
    return this.wantedTraffic ?? this.state.room?.traffic ?? DEFAULT_TRAFFIC;
  }

  /** As syncSky. */
  private syncTraffic(): void {
    const want = this.wantedTraffic, room = this.state.room;
    if (want === null || !room) return;
    if (this.state.failure || !findPlayer(room, this.state.you)?.leader) { this.wantedTraffic = null; return; }
    const now = this.localNow();
    if (now - this.trafficAskedAt < CAR_ASK_MS) return;
    if (Number.isFinite(this.trafficAskedAt) && (room.traffic ?? DEFAULT_TRAFFIC) === want) { this.wantedTraffic = null; return; }
    if (!this.conn || this.conn.state !== 'open') return;
    this.trafficAskedAt = now;
    this.conn.sendControl({ t: 'traffic', traffic: want });
  }

  /** The room's leader picks endless respawns: from the next run on. */
  chooseEndless(on: boolean): void {
    if (!findPlayer(this.state.room, this.state.you)?.leader) return;
    this.wantedEndless = on;
    this.endlessAskedAt = Number.NEGATIVE_INFINITY;
    this.syncEndless();
  }

  /** Endless respawns in the next run: the room's choice, or our own on its way there. */
  get endless(): boolean {
    return this.wantedEndless ?? this.state.room?.endless ?? false;
  }

  /** As syncSky. */
  private syncEndless(): void {
    const want = this.wantedEndless, room = this.state.room;
    if (want === null || !room) return;
    if (this.state.failure || !findPlayer(room, this.state.you)?.leader) { this.wantedEndless = null; return; }
    const now = this.localNow();
    if (now - this.endlessAskedAt < CAR_ASK_MS) return;
    if (Number.isFinite(this.endlessAskedAt) && (room.endless ?? false) === want) { this.wantedEndless = null; return; }
    if (!this.conn || this.conn.state !== 'open') return;
    this.endlessAskedAt = now;
    this.conn.sendControl({ t: 'endless', endless: want });
  }

  /** Our car went through the gate at run time `runMs`. The room is told until it has our time (or the run is over). */
  reportFinish(runMs: number): void {
    const run = this.state.room?.phase === 'running' ? this.state.room.run : null;
    if (!run || run.race.km === 0 || !this.driving || !Number.isFinite(runMs) || this.pendingFinish?.runId === run.runId) return;
    this.pendingFinish = { runId: run.runId, runMs: Math.max(0, Math.round(runMs)) };
    this.finishSentAt = Number.NEGATIVE_INFINITY;
    this.syncFinish(this.localNow());
  }

  /** Strict race: our car touched the traffic, and that was no crash. */
  reportTouch(): void {
    const run = this.state.room?.phase === 'running' ? this.state.room.run : null;
    if (!run || !run.race.strict || !this.driving) return;
    this.touchedRunId = run.runId;
    this.touchSentAt = Number.NEGATIVE_INFINITY;
    this.syncTouch(this.localNow());
  }

  private syncFinish(now: number): void {
    const f = this.pendingFinish, conn = this.conn, room = this.state.room;
    if (!f || !conn || conn.state !== 'open' || !room || now - this.finishSentAt < CRASH_RESEND_MS) return;
    const me = findPlayer(room, this.state.you), chase = this.chase;
    if (room.run?.runId !== f.runId || !hasCar(me) || me?.finish !== undefined) return; // (kept: it says that this run is done)
    if (chase && everPolice(chase, this.state.you)) return; // (caught before the gate: the room takes none any more)
    this.sendOwnState(); // the room checks the finish against our newest position
    conn.sendControl({ t: 'finish', runMs: f.runMs });
    this.finishSentAt = now;
  }

  private syncTouch(now: number): void {
    const conn = this.conn, room = this.state.room;
    if (this.touchedRunId < 0 || !conn || conn.state !== 'open' || !room || now - this.touchSentAt < CRASH_RESEND_MS) return;
    const me = findPlayer(room, this.state.you);
    if (room.run?.runId !== this.touchedRunId || !hasCar(me) || me?.finish !== undefined) { this.touchedRunId = -1; return; }
    this.sendOwnState();
    conn.sendControl({ t: 'touch' });
    this.touchSentAt = now;
  }

  private sendOwnState(): void {
    if (this.leftRunId === this.appliedRunId) return; // (we have left the car: places of it would keep it in the run)
    // The wreck still lies there, at a time that belongs to the next life: everybody would take its place for the first one of that, and
    // see the car glide from there to where it comes back.
    const back = findPlayer(this.state.room, this.state.you)?.back;
    if (back && back.life > this.livedLife && poseRunMs(this.opts.host.snapshot) >= back.ms) return;
    fillCarState(this.opts.host.snapshot, this.state.you, this.record);
    this.conn?.sendCarState(this.record);
  }

  /** Tell the room our car, and who we look like, if it has another one: after joining, a change, or a message lost with the connection. */
  private syncCar(): void {
    const me = findPlayer(this.state.room, this.state.you), now = this.localNow();
    if (!me || !this.conn || this.conn.state !== 'open' || this.state.failure) return;
    if (this.wantedCar && me.car === this.wantedCar) this.carAskedAt = Number.NEGATIVE_INFINITY;
    if (this.wantedLook && (me.look ?? DEFAULT_LOOK) === this.wantedLook) this.lookAskedAt = Number.NEGATIVE_INFINITY;
    if (now - this.choseAt < CHOICE_GAP_MS) return; // (asked again in every picture: the last pick always gets there)
    if (this.wantedCar && me.car !== this.wantedCar && !(now - this.carAskedAt < CAR_ASK_MS && this.carAsked === this.wantedCar)) {
      this.carAsked = this.wantedCar;
      this.carAskedAt = this.choseAt = now;
      this.conn.sendControl({ t: 'car', car: this.wantedCar });
    } else if (this.wantedLook && (me.look ?? DEFAULT_LOOK) !== this.wantedLook && now - this.lookAskedAt >= CAR_ASK_MS) {
      this.lookAskedAt = this.choseAt = now;
      this.conn.sendControl({ t: 'look', look: this.wantedLook });
    }
  }

  /** Ask for a role (P3): driver (lobby only), a seat in a driver's car, or spectator. The room may refuse. */
  chooseRole(role: PlayerRole, seat?: SeatRef): void {
    const conn = this.conn;
    if (!conn || this.state.failure || !this.takeTap()) return;
    // Only a request that goes out counts ("drive next run" is shown as chosen at once): nothing goes out
    // while the link is down. Clear the old refusal first: a refusal may arrive before sendControl returns.
    const open = conn.state === 'open';
    this.dispatch({ type: 'roleRequested', role: open ? role : undefined });
    if (!open) return;
    if (role === 'driver' && this.state.room?.phase === 'running') this.driveNextSent = true;
    conn.sendControl(role === 'passenger' && seat ? { t: 'role', role, seat: { car: seat.car, seat: seat.seat } } : { t: 'role', role });
  }

  /**
   * P4: our car crashed (the simulation's crash report, world coordinates; `after`: how it moved on). Kept, and re-sent every
   * CRASH_RESEND_MS while the room still shows us with a car (a lost message, a reconnect). Also saved for
   * this tab (sessionStorage), so a reload during this run neither gives the car back (no rejoin restore,
   * no fresh start) nor forgets to tell the room. Only while we have a car in the run.
   */
  reportCrash(runMs: number, state: CrashReport, after?: BodyMotion): void {
    const run = this.state.room?.phase === 'running' ? this.state.room.run : null;
    if (!run || !hasCar(findPlayer(this.state.room, this.state.you)) || this.crashedIn(run.runId, this.livedLife)) return;
    if (!Number.isFinite(runMs) || !isCrashReport(state)) return;
    // Whole milliseconds, as the room stamps it (ejectSeed rounds the same way, so the seeds match).
    this.pendingCrash = this.ownCrash = { runId: run.runId, life: this.livedLife, runMs: Math.max(0, Math.round(runMs)), state: pickCrashReport(state), ...motion(after) };
    const did = this.duo === null ? null : this.didLog.before(runMs);
    if (did !== null) {
      this.pendingCrash.did = did;
      this.keepDid(this.state.you, this.pendingCrash.runMs, did);
    }
    this.crashedRunId = run.runId;
    this.crashedLife = this.livedLife;
    this.saveCrash(this.pendingCrash);
    this.resendCrash();
  }

  /**
   * P4: claim traffic car `id` that our car hit (the caller paces and deduplicates). False while the
   * connection is down (the caller keeps it pending); true once sent, or when it can never be sent (no car
   * in the run any more, an invalid state).
   */
  sendClaim(id: number, runMs: number, state: BodyState): boolean {
    const conn = this.conn;
    if (!conn || conn.state !== 'open') return false;
    if (this.state.failure || !hasCar(findPlayer(this.state.room, this.state.you)) || !isBodyState(state)) return true;
    conn.sendControl({ t: 'claim', id, runMs: Math.max(0, Math.round(runMs)), state: pickBodyState(state) });
    return true;
  }

  /** How a wreck we simulate moves on (-1: our own car), also after the run has ended with it. False while the connection is down. */
  sendWreck(id: number, runMs: number, state: BodyState): boolean {
    const conn = this.conn;
    if (!conn || conn.state !== 'open') return false;
    if (this.state.failure || !isBodyState(state)) return true;
    conn.sendControl({ t: 'wreck', id, runMs: Math.max(0, Math.round(runMs)), state: pickBodyState(state) });
    return true;
  }

  /**
   * Our crash out again, while the room shows us with a car in its run. Without the room too: the connection tells the
   * friends it still reaches directly, and the room as soon as it is back.
   */
  private resendCrash(): void {
    const c = this.pendingCrash;
    const conn = this.conn;
    const room = this.state.room;
    if (!c || !conn || !room) return; // (no room yet right after a reload: wait for it)
    if (this.crashTaken(room, c)) {
      this.pendingCrash = null; // the room has us out, or in the next life (or the run is over): nothing left to tell
      return;
    }
    // Through the gate and then crashed, with the connection away in between: the room takes no finish from a car that is out.
    if (this.pendingFinish?.runId === c.runId) { this.finishSentAt = Number.NEGATIVE_INFINITY; this.syncFinish(this.localNow()); }
    conn.sendControl({ t: 'crash', runMs: c.runMs, state: c.state, ...motion(c.after), ...(c.life > 0 ? { life: c.life } : {}), ...(c.did ? { did: c.did } : {}) });
    this.crashSentAt = this.localNow();
  }

  /** The room knows of this crash of ours. */
  private crashTaken(room: RoomSnapshot | null, c: Readonly<OwnCrash>): boolean {
    const me = findPlayer(room, this.state.you);
    return room?.run?.runId !== c.runId || !hasCar(me) || (me?.back?.life ?? 0) > c.life;
  }

  /** Our car crashed in this run in life `life` or a later one. */
  private crashedIn(runId: number, life: number): boolean { return this.crashedRunId === runId && this.crashedLife >= life; }

  /** The life the room has our car in. */
  private get roomLife(): number { return findPlayer(this.state.room, this.state.you)?.back?.life ?? 0; }

  private crashKey(): string {
    return `${CRASH_STORE_PREFIX}${this.opts.code}`;
  }

  private saveCrash(c: OwnCrash): void {
    try {
      this.opts.store?.setItem(this.crashKey(), JSON.stringify(c));
    } catch { /* storage blocked: the crash still goes out from this page */ }
  }

  /** Our crash saved in this tab for run `runId` (a reload during the run), or null. */
  private loadCrash(runId: number): OwnCrash | null {
    let raw: string | null = null;
    try {
      raw = this.opts.store?.getItem(this.crashKey()) ?? null;
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as { runId?: unknown; life?: unknown; runMs?: unknown; state?: unknown; after?: unknown; did?: unknown };
      if (v.runId !== runId || typeof v.runMs !== 'number' || !Number.isFinite(v.runMs) || !isCrashReport(v.state)) return null;
      const did = pickDid(v.did);
      return { runId, ...(did === null ? {} : { did }), life: typeof v.life === 'number' && v.life > 0 ? Math.floor(v.life) : 0, runMs: Math.max(0, Math.round(v.runMs)), state: pickCrashReport(v.state), ...motion(v.after) };
    } catch {
      return null;
    }
  }

  /** The leader removes player `id` from the lobby. */
  removePlayer(id: number): void {
    const s = this.state;
    if (!this.conn || s.failure || s.room?.phase !== 'lobby' || id === s.you || !findPlayer(s.room, s.you)?.leader) return;
    if (this.takeTap()) this.conn.sendControl({ t: 'remove', id });
  }

  /** Give up the car for this run (P3): out until the next run; passengers become spectators. `nobody`: the page does it, since nobody answers. */
  leaveCar(nobody = false): void {
    const me = findPlayer(this.state.room, this.state.you);
    if (!this.conn || this.state.failure || this.state.room?.phase !== 'running' || !hasCar(me) || this.presentRunMs() < 0) return;
    this.leftRunId = this.state.room.run!.runId;
    this.leftAlone = nobody;
    this.leaveSentAt = Number.NEGATIVE_INFINITY;
    this.syncLeave(this.localNow());
  }

  /** Said until the room has us out: once can get lost, and nobody may be there to say it again. */
  private syncLeave(now: number): void {
    const { room, you } = this.state;
    if (this.leftRunId < 0 || now - this.leaveSentAt < CRASH_RESEND_MS || this.conn?.state !== 'open') return;
    if (room?.run?.runId !== this.leftRunId || !hasCar(findPlayer(room, you))) { this.leftRunId = -1; return; }
    this.conn.sendControl(this.leftAlone ? { t: 'leaveCar', away: true } : { t: 'leaveCar' });
    this.leaveSentAt = now;
  }
  private leftRunId = -1;
  private leftAlone = false;
  private leaveSentAt = Number.NEGATIVE_INFINITY;

  /** H: honk the car we drive or ride in. Plays at once locally; false if there is no car or too soon. */
  horn(): boolean {
    const conn = this.conn;
    const car = this.myCar();
    if (car < 0 || !conn || conn.state !== 'open') return false;
    const now = this.localNow();
    if (now - this.hornAt < HORN_GAP_MS) return false;
    this.hornAt = now;
    conn.sendControl({ t: 'horn' });
    this.onHorn(car);
    return true;
  }

  /** G: hazard lights of the car we drive or ride in, on <-> off. */
  toggleHazards(): void {
    const car = this.myCar();
    if (car < 0 || !this.conn || !this.takeTap()) return;
    this.conn.sendControl({ t: 'hazards', on: !this.carHazards(car) });
  }

  /** Spectators: `]` (1) or `[` (-1) to the next or previous driver. */
  cycleTarget(dir: 1 | -1): void {
    if (this.mode === 'spectate') this.target.cycle(this.drivers, this.driverCount, dir);
  }

  /** Spectators: watch driver `id` (a click on their name). Ignored for players without a car. */
  watchTarget(id: number): void {
    if (this.mode !== 'spectate') return;
    for (let i = 0; i < this.driverCount; i++) {
      if (this.drivers[i] === id) {
        this.target.set(id);
        return;
      }
    }
  }

  /**
   * Before the frame's physics steps. `canStart` is false while the game can't take a run yet
   * (the start-up benchmark); the run is applied on the first frame it can be.
   */
  beforeSteps(canStart: boolean): void {
    const host = this.opts.host;
    const conn = this.conn;
    const run = runToStart(this.state, this.appliedRunId);
    // Not a run our car already crashed in (a reload before the room heard of it), nor before it is back: until then it would stand at the start.
    if (run && canStart && conn && conn.clock.synced && !this.crashedIn(run.runId, this.roomLife) && !(this.presentRunMs() < (findPlayer(this.state.room, this.state.you)?.back?.ms ?? Number.NEGATIVE_INFINITY))) {
      this.bumps = host.setBumps?.(run.bumping === true) ?? null;
      this.tune = this.tuneOf(this.state.you, 0);
      host.startRun(run.seed, this.state.you, run.cars[this.state.you] ?? DEFAULT_CAR, run.sky, run.race, this.tune, levelOf(run.race, run.traffic));
      this.appliedRunId = run.runId;
      this.livedLife = 0;
      this.didLog.clear();
      this.schedule.reset();
      this.simPaused = false; // restartRun cleared the simulation's pause
      if (run.runId === this.restoreRunId) this.restoreDeadline = this.localNow() + RESTORE_WINDOW_MS;
      const ms = this.runMs();
      if (ms > 0) {
        // A run already under way (reload, or applied late): jump to the shared time first, then
        // pause and resume, so the car comes in as a ghost (RESUME_GHOST_MS, and until no traffic is
        // near) instead of solid among traffic re-created at the new time.
        host.setClockFrozen(false);
        host.syncRunTime(ms / 1000);
        host.setPaused(true);
        host.setPaused(false);
      }
    }
    this.applyRestore();
    if (this.bomb !== null || this.blowing) this.blow();
    this.comeBack();
    this.retune();
    const driving = this.driving;
    host.setClockFrozen(driving && this.runMs() < 0);
    this.applyPaused();
    this.tellBumps();
  }

  /** Our car crashed and the room has given it another life: from its first moment on the simulation has it back on the road. */
  private comeBack(): void {
    const back = findPlayer(this.state.room, this.state.you)?.back;
    if (!back || back.life <= this.livedLife || !this.driving || !(this.runMs() >= back.ms) || poseRunMs(this.opts.host.snapshot) < back.ms) return; // (the time its first place is sent with: earlier than that the room does not take it)
    const bomb = this.bomb;
    if (bomb !== null) {
      if (bangOf(bomb, this.state.you) !== null) return; // (the wreck stays there, or the leap ends here)
      if (waitsForBang(bomb, this.state.you, back.ms)) return;
      this.retune(); // (whoever was given the bomb while they lay there comes back with its engine)
      if (back.far) return this.land(back);
    }
    // Police from far behind: near the last runner, as fast as they are. After a crash: a little behind it, at half the speed before it.
    // (Nobody but this page knows that speed exactly. If it is lost, too, the place the room has heard of last will do.)
    const beside = back.with ?? -1, seen = beside >= 0 && this.remotes[beside].visible;
    if (beside >= 0 && !seen && this.runMs() < back.ms + WITH_WAIT_MS) return; // (asked again in the next picture: on a slow line their first place takes its time)
    this.livedLife = back.life;
    const last = beside >= 0 ? (seen ? beside : -1) : back.far ? this.lastRunner() : -1, c = this.ownCrash, hit = c !== null && c.runId === this.appliedRunId && c.life === back.life - 1 ? c.state : null;
    const z = last >= 0 ? this.remotes[last].pose.pz - (beside >= 0 ? WITH_M : reachOf(this.timelineTraffic).near) : back.far ? back.z : (hit?.pz ?? back.z) - COME_BACK_M;
    const speed = last >= 0 ? Math.min(CATCH_UP_FASTEST, Math.max(COME_BACK_SLOWEST, this.remotes[last].pose.vz)) : speedBack(hit === null ? 0 : Math.hypot(hit.vx, hit.vz));
    this.ownCrash = null;
    this.schedule.reset(); // (the first place of this life goes out at once)
    this.opts.host.comeBack?.(Math.max(z, startZ(0)), speed, beside >= 0 && last >= 0 ? beside : undefined);
  }

  /** Pass the Bomb: R has brought us back behind the one it was meant for, as fast as they are. If they are not there any more, behind the nearest. */
  private land(back: Readonly<ComeBack>): void {
    const { remotes } = this, s = this.opts.host.snapshot, z = s.carCurr.z + s.originZ;
    let to = back.with !== undefined && remotes[back.with].visible ? back.with : -1;
    if (to < 0 && this.seeOthers()) for (let i = 0; i < MAX_PLAYERS; i++) if (this.zs[i] === this.zs[i] && (to < 0 || Math.abs(this.zs[i] - z) < Math.abs(this.zs[to] - z))) to = i;
    if (to < 0 && this.runMs() < back.ms + WITH_WAIT_MS) return; // (all of them lie there: one may be back in a moment)
    this.livedLife = back.life;
    this.ownCrash = null;
    this.schedule.reset();
    this.opts.host.comeBack?.(Math.max(to < 0 ? z : remotes[to].pose.pz - LEAP_BEHIND_M, startZ(0)), Math.max(COME_BACK_SLOWEST, to < 0 ? s.velocity.z : remotes[to].pose.vz), undefined, LEAP_GHOST_MS);
  }

  /** How many others come back at about the same moment and place as we do, and before us: each is put behind the one before (roomiest.ts). Every page counts the same. In a chase the runners are in front. */
  turnBack(): number {
    const { room, you } = this.state, players = room?.players, mine = findPlayer(room, you)?.back, c = this.chase;
    const after = (id: number, t: number): number => id + (c !== null && isPolice(c, id, t) ? MAX_PLAYERS : 0);
    let n = 0;
    if (players && mine) for (const p of players) {
      if (!p.back || p.id === you || Math.abs(p.back.ms - mine.ms) >= SAME_MOMENT_MS) continue;
      // (With a runner: whoever asked first is there already.)
      if (mine.with !== undefined) { if (p.back.with === mine.with && (p.back.ms - mine.ms || p.id - you) < 0) n++; }
      else if (after(p.id, mine.ms) < after(you, mine.ms) && (mine.far ? p.back.far : Math.abs(p.back.z - mine.z) < SAME_PLACE_M)) n++;
    }
    return n;
  }

  /** Police chase: how it stands (null: no chase under way). */
  get chase(): Readonly<ChaseState> | null { return this.state.room?.phase === 'running' ? this.play?.chase ?? null : null; }

  /** Whether the driver of `slot` is police on our timeline. */
  police(slot: number): boolean {
    const c = this.chase;
    return c !== null && isPolice(c, slot, this.timelineMs());
  }

  /** The same as bits, for whoever draws the cars; also in the seconds after the run. */
  get policeMask(): number {
    const c = this.chase;
    if (!c) return this.epilogue?.police ?? 0;
    let mask = 0;
    for (let i = 0; i < MAX_PLAYERS; i++) if (isPolice(c, i, this.timelineMs())) mask |= 1 << i;
    return mask;
  }

  /** Police from the start (or in place of them) stand still at first: until then, ms (0: we drive). */
  heldMs(): number {
    const c = this.chase;
    return c !== null && this.driving && waits(c, this.state.you) ? Math.max(0, HEAD_START_MS - this.runMs()) : 0;
  }

  /** The runner furthest back that we see on the road, us excluded; -1: none. */
  lastRunner(): number {
    const c = this.chase, players = this.state.room?.players, t = this.timelineMs();
    let at = -1;
    if (c && players) {
      for (const p of players) {
        if (p.id === this.state.you || !hasCar(p) || p.finish !== undefined || isPolice(c, p.id, t) || !this.remotes[p.id].visible) continue;
        if (at < 0 || this.remotes[p.id].pose.pz < this.remotes[at].pose.pz) at = p.id;
      }
    }
    return at;
  }

  /** Police chase, for the police: the next runner ahead of us, or, when all are behind, the first of them; -1: none. */
  prey(): number {
    const c = this.chase, players = this.state.room?.players, t = this.timelineMs(), s = this.opts.host.snapshot, z = s.carCurr.z + s.originZ;
    let at = -1, least = Infinity;
    if (c && players) for (const p of players) {
      if (p.id === this.state.you || !hasCar(p) || p.finish !== undefined || isPolice(c, p.id, t) || !this.remotes[p.id].visible) continue;
      const d = this.remotes[p.id].pose.pz - z, far = d > -10 ? d : 1e6 - d;
      if (far < least) { least = far; at = p.id; }
    }
    return at;
  }

  /** Police chase: we are police, and so far behind that we may ask for another go. */
  get farBehind(): boolean {
    if (!this.driving || !this.police(this.state.you) || this.heldMs() > 0 || !(this.newestOwnBack() <= this.runMs())) return false;
    const last = this.lastRunner(), s = this.opts.host.snapshot;
    return last >= 0 && s.carCurr.z + s.originZ < this.remotes[last].pose.pz - reachOf(this.timelineTraffic).far;
  }

  /** Police chase: we are police and were right behind this runner as they crashed: we may come back with them. -1: there is none. */
  get lostRunner(): number {
    const you = this.state.you;
    return !this.driving || !this.police(you) || this.heldMs() > 0 || this.crashedIn(this.appliedRunId, this.livedLife) || !(this.newestOwnBack() <= this.runMs()) ? -1 : this.sight.lost(you);
  }

  /** Police chase: the runner in front, or the last one that is left, as we see them; -1: none. `last`: only if there is no other. */
  frontRunner(last = false): number {
    const c = this.chase, room = this.state.room, t = this.timelineMs();
    const s = this.opts.host.snapshot;
    let at = -1, most = Number.NEGATIVE_INFINITY, n = 0;
    if (c && room) for (const p of room.players) {
      if (p.role !== 'driver' || !hasCar(p) || p.finish !== undefined || isPolice(c, p.id, t)) continue;
      n++;
      const own = p.id === this.state.you && this.driving, r = this.remotes[p.id];
      if (!own && !r.visible) continue;
      const z = own ? s.carCurr.z + s.originZ : r.pose.pz;
      if (z > most) { most = z; at = p.id; }
    }
    return last && n !== 1 ? -1 : at;
  }

  /** So long until we may lay spikes, ms (0: now); NaN: that is not our part. */
  spikesInMs(): number {
    const c = this.chase, t = this.runMs();
    return !c || !this.driving || !isPolice(c, this.state.you, t) ? Number.NaN : spikesIn(c.spikes, t);
  }

  /** Our closest pass in this run, m: the room is told when it gets better, for the awards. */
  closestPass(metres: number): void {
    if (this.appliedRunId !== this.passRun) { this.passRun = this.appliedRunId; this.passTold = 101; }
    this.passBest = Math.round(metres * 100);
    this.syncPass(); // (at once, or as soon as there is a connection: after a crash it may be too late, and each one is closer than the last, so there are few)
  }

  private syncPass(): void {
    if (this.passRun < 0 || this.passRun !== this.appliedRunId || this.passBest >= this.passTold || this.conn?.state !== 'open') return;
    this.passTold = this.passBest;
    this.conn.sendControl({ t: 'pass', cm: this.passBest });
  }
  private passRun = -1;
  private passBest = 101;
  private passTold = 101;

  /** Ask for a strip on `lane`. The room lays it, or not. */
  laySpikes(lane: number): boolean {
    if (this.spikesInMs() !== 0 || !this.takeTap()) return false;
    this.conn?.sendControl({ t: 'spikes', lane });
    return true;
  }

  private newestOwnBack(): number { return findPlayer(this.state.room, this.state.you)?.back?.ms ?? 0; }

  // ---------------------------------------------------------------- Pass the Bomb

  /** How the bomb stands (null: no such run), also in the seconds after the run. With timelineMs() it is all that BombShow asks for. */
  get bomb(): Readonly<BombState> | null { return this.state.room?.phase === 'running' ? this.play?.bomb ?? null : this.epilogue?.bomb ?? null; }

  /** Who has it on our timeline; -1: nobody. */
  get holder(): number {
    const b = this.bomb, t = this.timelineMs();
    return b !== null && t === t ? holdAt(b, t)?.slot ?? -1 : -1;
  }

  /** A bomb went off in the car of `slot` in this run. */
  blewUp(slot: number): boolean { return slot >= 0 && this.bomb !== null && (((this.blown >> slot) & 1) === 1 || bangOf(this.bomb, slot) !== null); }
  /** By slot: a bomb went off there in this run. (The room names only the last few that had one.) */
  private blown = 0;

  /** We drive the bomb car. */
  get holding(): boolean { return this.driving && this.holder === this.state.you; }

  /** How far the bomb car is from the one we drive, ride in or watch, m along the road: ahead is more than 0, behind less. NaN: it is this one, nobody has the bomb, or nobody knows. */
  get holderAway(): number {
    const at = this.holder, me = this.viewing ? this.watchedCar : this.state.you;
    return at < 0 || me < 0 || at === me ? Number.NaN : this.zOf(at) - this.zOf(me);
  }

  /** Where the car of `slot` is on our picture, along the road; of one that lies there after a crash, where it was last. NaN: not known. */
  private zOf(slot: number): number {
    const s = this.opts.host.snapshot;
    if (slot === this.state.you) return this.viewing ? Number.NaN : s.carCurr.z + s.originZ;
    return this.remotes[slot].visible || (this.newestMs[slot] >= 0 && this.lives.gone(slot, this.timelineMs())) ? this.remotes[slot].pose.pz : Number.NaN;
  }

  /** R brings us back to the others: we have the bomb, its time is not up, and nobody is within reach ahead. */
  get nobodyAhead(): boolean {
    const b = this.bomb, you = this.state.you, t = this.runMs();
    if (b === null || !this.driving || !(t >= 0) || this.crashedIn(this.appliedRunId, this.livedLife) || !(this.newestOwnBack() <= t)) return false;
    const h = holdAt(b, t);
    return h !== null && h.slot === you && t < h.zero && this.seeOthers() && leapBehind(this.zOf(you), this.zs, you) >= 0;
  }

  /** Where the others are on our picture, into `zs` (NaN: not on the road); false: nobody is. As the room looks at it: whoever's page is hidden or gone counts only if there is nobody else. */
  private seeOthers(): boolean {
    const players = this.state.room?.players;
    this.zs.fill(Number.NaN);
    if (!players) return false;
    for (let away = 0; away < 2; away++) {
      let any = false;
      for (let i = 0; i < players.length; i++) {
        const q = players[i];
        if (q.id === this.state.you || !this.remotes[q.id].visible || (q.status === 'driving' && q.connected ? 0 : 1) !== away) continue;
        this.zs[q.id] = this.remotes[q.id].pose.pz;
        any = true;
      }
      if (any) return true;
    }
    return false;
  }

  /** R does nothing now, and is no vote either: the time of our bomb is up, or we are on our way back to the others, or have the bomb and all of them lie there after a crash. */
  private get keyRests(): boolean {
    const b = this.bomb, t = this.runMs();
    if (b === null || !this.driving) return false;
    const back = findPlayer(this.state.room, this.state.you)?.back;
    return isDue(b, this.state.you, t) || bangOf(b, this.state.you) !== null || (back?.far === true && t < back.ms) || (this.holding && !this.crashedIn(this.appliedRunId, this.livedLife) && !this.seeOthers());
  }

  /**
   * It went off in our car: our own simulation shows that, and tells it as a crash. Also if the room has put us out in the same moment (a leap was
   * under way): then the picture still goes on from our car (`blowing`, until the crash is seen), not from somebody else's.
   */
  private blow(): void {
    const b = this.bomb, now = this.localNow();
    if (this.blowing && (this.localCrashView || now > this.blowUntil)) this.blowing = false;
    if (b === null || this.blownRun === this.appliedRunId || !this.opts.host.blowUp) return;
    const t = this.runMs();
    if (!(t >= (bangOf(b, this.state.you)?.end ?? this.blownMs))) return;
    this.blownRun = this.appliedRunId;
    // (A wreck stays as it lies. And whose page was hidden sees what the room has made of it.)
    if (this.crashedIn(this.appliedRunId, this.livedLife) || t - poseRunMs(this.opts.host.snapshot) > BLOW_LATE_MS) return;
    this.blowing = !this.driving;
    this.blowUntil = now + BLOW_SEEN_MS;
    this.opts.host.blowUp();
  }
  /** Our car has just blown up although we have none any more: its simulation goes on until the crash is seen. */
  blowing = false;
  private blowUntil = 0;
  private blownRun = -1;
  /** The room says itself how our car blew up, and that came before the news of the bang: when it was (NaN: no such thing). */
  private blownMs = Number.NaN;
  private readonly part = new BombPart();
  private readonly zs = new Float64Array(MAX_PLAYERS);

  /** After a physics step: the hits it brought, and where we are at the moments the room waits for. */
  private tellBomb(b: Readonly<BombState>): void {
    if (!this.driving || this.appliedRunId !== this.state.room?.run?.runId) return;
    if (this.part.placeDue(b, poseRunMs(this.opts.host.snapshot))) { this.sendOwnState(); this.conn?.flush?.(); }
    const bumps = this.bumps;
    if (bumps) for (let i = 0; i < bumps.hitCount; i++) { const h = bumps.hits[i]; this.tellHit(b, h.car, h.ms, h.push, false); }
  }

  /** The room decides what a hit does: it may know more of who has the bomb than we do. So it hears of all of them, from the first bomb on. */
  private tellHit(b: Readonly<BombState>, car: number, ms: number, push: number, near: boolean): void {
    const h = holdNow(b), from = h === null ? b.next : h.ms, conn = this.conn;
    if (from === null || ms < from || conn?.state !== 'open' || !this.part.mayTell(this.localNow(), h !== null && (h.slot === car || h.slot === this.state.you))) return;
    if (this.opts.host.snapshot.crash === null) this.sendOwnState(); // (it looks where the two were; a wreck says nothing of that)
    const runMs = Math.round(ms);
    conn.sendControl(near ? { t: 'hit', car, runMs, push, near } : { t: 'hit', car, runMs, push });
  }

  /** Once a picture, with the others where they are drawn at run time `t`: near the bomb car our place goes out faster, and whoever we have no direct link with is hit by being on top of them. */
  private watchBomb(b: Readonly<BombState>, now: number, t: number, alpha: number): void {
    const you = this.state.you, conn = this.conn, h = this.driving && t >= 0 ? holdAt(b, t) : null, cars = this.state.room?.run?.cars;
    if (h === null || !conn || !cars || this.crashedIn(this.appliedRunId, this.livedLife)) return this.part.apart();
    const s = this.opts.host.snapshot, p = s.carPrev, q = s.carCurr, x = p.x + (q.x - p.x) * alpha, z = p.z + (q.z - p.z) * alpha + s.originZ, solid = !s.ghost && !s.paused;
    const fx = 2 * (q.qx * q.qz + q.qw * q.qy), fz = 1 - 2 * (q.qx * q.qx + q.qy * q.qy), n = Math.sqrt(fx * fx + fz * fz) || 1;
    let close = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const r = this.remotes[i], o = r.pose, dx = o.px - x, dz = o.pz - z, d = Math.sqrt(dx * dx + dz * dz);
      let gap = Number.NaN;
      if (i !== you && r.visible && (h.slot === you || h.slot === i)) {
        if (d < BOMB_CLOSE_M) close = true;
        // (Whoever cannot be touched over a link cannot be hit like this either. The time counts from the end of their three seconds.)
        if (d < NO_TOUCH_M && solid && (o.flags & FADE_FLAGS) === 0 && !(conn.bothDirect?.(i) ?? false) && !noHitBack(b, you, i, t)) {
          const gx = 2 * (o.qx * o.qz + o.qw * o.qy), gz = 1 - 2 * (o.qx * o.qx + o.qy * o.qy), m = Math.sqrt(gx * gx + gz * gz) || 1, own = cars[you] ?? DEFAULT_CAR, other = cars[i] ?? DEFAULT_CAR;
          gap = carGap(dx, dz, fx / n, fz / n, gx / m, gz / m, halfLength(own), halfWidth(own), halfLength(other), halfWidth(other));
        }
      }
      if (this.part.near(i, gap, t)) this.tellHit(b, i, t, 0, true);
    }
    if (!close || now - this.placeToldAt < PLACE_EVERY_MS) return;
    this.placeToldAt = now;
    this.sendOwnState();
    conn.flush?.();
  }

  /** What the car of `slot` has under the bonnet now, for its sound and its displays. */
  tuneNow(slot: number): Tune { return this.tuneOf(slot, this.timelineMs()); }
  /** And at run time `t`. */
  private tuneOf(slot: number, t: number): Tune {
    const c = this.chase, b = this.bomb;
    if (b !== null) return holdAt(b, t)?.slot === slot ? 'police' : 'runner';
    return c === null ? (this.teams ? 'blind' : 'own') : isPolice(c, slot, t) ? 'police' : 'runner';
  }

  private retune(): void {
    if (!this.driving) return;
    const tune = this.tuneOf(this.state.you, this.runMs());
    if (tune === this.tune || tune === 'own') return;
    this.tune = tune;
    if (this.bomb !== null) this.opts.host.retune?.(tune, false);
    else this.opts.host.retune?.(tune);
  }

  /** Police chase: our clocks, and near a catch our place goes out faster, so that the room knows it in time. */
  private watchChase(now: number): void {
    const c = this.chase, room = this.state.room;
    if (!c || !room) {
      if (!this.epilogue?.police) this.sight.clear(); // (lamps and sirens go on until the results are there)
      return;
    }
    // (Not our own car while it lies there as a wreck.)
    const lies = this.crashedIn(this.appliedRunId, this.livedLife), own = this.viewing || lies ? -1 : this.state.you, t = this.timelineMs();
    let down = lies && !this.viewing ? 1 << this.state.you : 0;
    for (let i = 0; i < MAX_PLAYERS; i++) if (this.lives.gone(i, t)) down |= 1 << i;
    this.sight.look(c, room.players, this.remotes, own, this.opts.host.snapshot, t, reachOf(this.timelineTraffic), down);
    if (this.driving && this.sight.near(this.state.you) && now - this.placeToldAt >= PLACE_EVERY_MS) {
      this.placeToldAt = now;
      this.sendOwnState();
      this.conn?.flush?.();
    }
  }

  /** Bumping: which friends are on the road in our run and linked directly. All of them anew every frame; no allocation. */
  private tellBumps(): void {
    const bumps = this.bumps;
    if (!bumps) return;
    const bomb = this.bomb;
    bumps.tellsHits = bomb !== null;
    for (let i = 0; i < bumps.friends.length; i++) {
      const f = bumps.friends[i].friend;
      f.inRun = f.direct = f.through = false;
      f.tracker = null;
    }
    const room = this.state.room, conn = this.conn, run = room?.run;
    if (!room || !run || !conn || !this.driving) return;
    const runMs = this.runMs();
    for (let i = 0; i < room.players.length; i++) {
      const p = room.players[i];
      // (A crash we heard of may be taken back, so it is looked at every time.)
      if (p.id === this.state.you || p.id < 0 || p.id >= MAX_PLAYERS || !hasCar(p) || !this.there(p.id, runMs)) continue;
      const f = bumps.friends[p.id].friend;
      f.inRun = true;
      f.direct = conn.bothDirect?.(p.id) ?? false;
      f.car = run.cars[p.id] ?? DEFAULT_CAR;
      f.tune = this.tuneOf(p.id, runMs);
      f.tracker = this.trackers[p.id] ?? null;
      f.through = bomb !== null && noHitBack(bomb, this.state.you, p.id, runMs);
    }
  }

  /** After every single physics step: friends are told of a touch their page may have missed (the notes last one step). */
  afterStep(): void {
    this.tellCut();
    if (this.bomb !== null) this.tellBomb(this.bomb);
    const bumps = this.bumps;
    if (!bumps) return;
    for (let i = 0; i < bumps.noteCount; i++) this.conn?.sendBump?.(bumps.notes[i]);
  }

  /**
   * After the physics steps. `renderRunSeconds` is the run time the frame is drawn at (drivers), `pictureMs` how long after
   * the last picture this one is shown, by the display's clock (left out: as long as since the last call).
   */
  afterSteps(renderRunSeconds: number, pictureMs = Number.NaN): void {
    const conn = this.conn;
    const now = this.localNow();
    const frameMs = Number.isFinite(this.lastFrameAt) ? Math.max(0, now - this.lastFrameAt) : 0;
    this.lastFrameAt = now;
    // How far this picture is between the last two physics steps (before the run time moves on with the shared clock).
    const alpha = Math.min(1, Math.max(0, 1 + (renderRunSeconds - this.opts.host.snapshot.runTime) / PHYSICS_DT));
    const shift = this.opts.host.snapshot.poseShiftMs;
    if (this.pendingCrash && now - this.crashSentAt >= CRASH_RESEND_MS) this.resendCrash();
    this.syncCar();
    this.syncSky();
    this.syncRace();
    this.syncBumping();
    this.syncTraffic();
    this.syncEndless();
    this.syncTeams();
    this.syncFinish(now);
    this.syncPeek(now);
    this.syncPass();
    this.syncTouch(now);
    this.syncLeave(now);
    this.syncBack(now);
    if (conn && this.driving) {
      const host = this.opts.host;
      const runMs = this.runMs();
      if (runMs >= 0) host.syncRunTime(runMs / 1000);
      // Also while the room is away: the links to the others may stand (the connection knows), and they see us brake.
      if (this.schedule.due(now)) this.sendOwnState();
    }
    this.checkProvisional(now);
    this.updateEpilogue(now);
    if (this.mode === 'spectate' && !this.epilogue) this.target.update(this.drivers, this.driverCount, now, this.viewLagMs);
    // Built as soon as this client has no car, so a crashed driver's interpolators are warm when they switch.
    if (this.mode === 'ride' || this.mode === 'spectate') this.ensurePlayback();
    this.flushKept();
    // By the display's clock: this one is read when the page gets to it, a little later or sooner every time, and the car would be drawn too far ahead or behind by as much.
    if (this.viewing) this.sampleForViewer(pictureMs >= 0 ? pictureMs : frameMs);
    else {
      this.playbackMs = Number.NaN;
      this.viewLagMs = 0;
      // (At the time of our own car's pose: against the run clock itself they would shake beside us.)
      this.sampleRemotes(renderRunSeconds * 1000 + shift, alpha);
    }
    this.showInputs();
    this.sendHead(now);
    this.smoothHeads(frameMs / 1000);
    this.endCrashes(this.timelineMs());
    this.watchChase(now);
    if (this.bomb !== null) this.watchBomb(this.bomb, now, renderRunSeconds * 1000 + shift, alpha);
    this.events.drain(this.timelineMs(), this.playHorn);
  }

  /** Car `id`, whose driver is in the run, is on the road at run time `t`, and we know where in its present life. (Before a leap it drives on where it was until its first place after it is here.) */
  private there(id: number, t: number): boolean {
    const since = this.lives.newestSince(id);
    return !this.lives.gone(id, t) && (!(this.newestMs[id] < since && t >= since) || this.lives.leapt(id));
  }

  /** Since when the car of `slot` is on the road again, as far as our time has got (-Infinity: it has not been away). */
  backSince(slot: number): number {
    const since = this.lives.newestSince(slot);
    return this.timelineMs() >= since ? since : Number.NEGATIVE_INFINITY;
  }

  /** Cars that are back at our time: what is left of the crash (wreck, people, a rider's fall) goes. */
  private endCrashes(t: number): void {
    const bomb = this.bomb;
    for (let car = 0; car < MAX_PLAYERS; car++) {
      if (bomb !== null && waitsForBang(bomb, car, this.lives.newestSince(car))) continue; // (whether it comes back is not known: its bomb may have gone off as it lay there)
      const back = this.lives.ended(car, t);
      if (!(back > Number.NEGATIVE_INFINITY) || car === this.state.you) continue;
      // (Not played at all, when our time leapt over both.)
      // (Whose tab was hidden for a while has several waiting, and may have seen the one before them.)
      while (this.crashes.remove((r) => r.car === car && r.runMs < back));
      this.undone.push(car);
    }
  }

  private wantPaused(): boolean {
    return this.hidden || !this.driving || !this.conn || this.conn.state !== 'open';
  }

  /**
   * Pause or resume the simulation's car. A resume carries how long the pause lasted (local clock),
   * so the simulation can brake the part it never stepped through (a hidden tab runs no frames).
   */
  private applyPaused(): void {
    const want = this.wantPaused();
    const host = this.opts.host;
    if (want === this.simPaused) {
      host.setPaused(want); // a no-op unless something reset the simulation behind our back
      return;
    }
    const now = this.localNow();
    this.simPaused = want;
    if (want) {
      this.simPausedSince = now;
      host.setPaused(true);
    } else {
      host.setPaused(false, Math.max(0, now - this.simPausedSince) / 1000);
    }
  }

  /**
   * Rejoin: once the run is on the simulation, put the car at the room's last state of it and resume it
   * as a ghost (pause, then resume with no paused time to brake). Only within RESTORE_WINDOW_MS.
   */
  private applyRestore(): void {
    if (this.restoreRunId < 0 || this.appliedRunId !== this.restoreRunId) return;
    const host = this.opts.host;
    if (this.restorePending && host.restoreCar && this.driving) {
      // The run is applied, so the clock is synced: a frame from an earlier, longer run is dropped here.
      const present = this.presentRunMs();
      const back = findPlayer(this.state.room, this.state.you)?.back;
      // (Of a life that is over: comeBack puts the car on the road.)
      if (acceptSample(this.restoreRecord.runMs, present) && this.restoreRecord.runMs >= (back?.ms ?? 0)) {
        this.livedLife = back?.life ?? 0;
        host.restoreCar(this.restoreRecord);
        // Resume as a ghost, braking for the time the car was away (as after a hidden tab).
        host.setPaused(true);
        host.setPaused(false, Math.max(0, (present - this.restoreRecord.runMs) / 1000));
        this.simPaused = false;
      }
      this.endRestore();
    } else if (this.localNow() > this.restoreDeadline) {
      this.endRestore();
    }
  }

  private endRestore(): void {
    this.restoreRunId = -1;
    this.restorePending = false;
    this.restoreDeadline = Number.NaN;
  }

  private dispatch(action: LobbyAction): void {
    const prev = this.state;
    if (action.type === 'message' && action.msg.t === 'welcome') this.onWelcome(action.msg);
    const next = lobbyReducer(prev, action);
    if (next === prev) return;
    this.state = next;
    const nextRunId = runIdOf(next.room);
    // A new run resets the trackers and events. The end of one does not: the epilogue keeps watching it.
    if (nextRunId !== runIdOf(prev.room) && nextRunId >= 0) this.resetTrackers();
    if (next.room !== prev.room && next.room?.play?.bomb) for (const h of next.room.play.bomb.holds) if (h.bang) this.blown |= 1 << h.slot;
    if (next.room !== prev.room && next.room?.phase === 'running') for (const p of next.room.players) if (p.back) {
      // (Pass the Bomb: its time was up before the car was back, or before its leap, and it went off. So it never is, and its wreck stays.)
      const bomb = next.room.play?.bomb, bang = bomb ? bangOf(bomb, p.id) : null;
      if (bang !== null && p.back.ms >= bang.zero) { this.lives.stays(p.id, p.back.life); continue; }
      // (A link can be ahead of the room: from its first place in the new life on, nothing leads there from the old one.)
      if (p.back.ms > this.lives.newestSince(p.id) && this.newestMs[p.id] >= p.back.ms) { this.trackers[p.id]?.reset(); this.interps[p.id]?.newLife(p.back.ms); }
      this.lives.returns(p.id, p.back.life, p.back.ms, p.back.far);
    }
    if (next.failure && !prev.failure) this.conn?.close();
    if (next.room !== prev.room) this.newHeads(prev.room, next.room);
    if (next.room !== prev.room) this.driverCount = next.room ? driverIds(next.room.players, this.drivers) : 0;
    const prevMode = this.mode;
    this.trackRunEnd(prev, next, prevMode);
    if (next.room && next.room.phase !== 'running') this.driveNextSent = false; // the lobby shows the real role
    this.mode = this.epilogue ? this.epilogue.mode : viewModeOf(next);
    if (this.pendingCrash && this.crashTaken(next.room, this.pendingCrash)) this.pendingCrash = null;
    if (this.mode !== prevMode) this.forgetHeadSent();
    if (prevMode === 'ride' && this.mode === 'spectate') {
      // The host car went out: keep watching it (the 3 s hold), then the next driver.
      const seat = findPlayer(prev.room, prev.you)?.seat;
      if (seat) this.target.set(seat.car);
    }
    this.syncPause(false);
    this.syncCar();
    this.syncRace();
    this.syncBumping();
    this.syncTraffic();
    this.syncEndless();
    this.syncTeams();
    this.syncSky();
    this.onChange(next);
  }

  /**
   * The room went from a run back to the lobby: everyone keeps watching that run for RESULTS_DELAY_MS
   * (same timeline, camera target and trackers) and the results come after. That includes the last driver,
   * whose crash (or leaving) and the run's end arrive in one snapshot: they still see their own car. A new
   * run or a failure ends it.
   */
  private trackRunEnd(prev: LobbyState, next: LobbyState, prevMode: ViewMode): void {
    const run = prev.room?.phase === 'running' ? prev.room.run : null;
    if (run && next.room?.phase === 'lobby') {
      this.endedRunId = run.runId;
      if (!next.failure && prevMode !== 'none') {
        // What was on screen in the last running snapshot (the lobby one no longer says).
        const seat = prevMode === 'ride' ? findPlayer(prev.room, prev.you)?.seat ?? null : null;
        const watched = seat ? seat.car : prevMode === 'drive' ? prev.you : this.target.target;
        // Viewers see the run's end later than it happened, by their playback delay.
        this.epilogue = { run, until: this.localNow() + RESULTS_DELAY_MS + this.viewLagMs, mode: prevMode, watched, seat: seat ? seat.seat : 0, police: 0, bomb: prev.room?.play?.bomb ?? null };
        const chase = prev.room?.play?.chase;
        if (chase) for (let i = 0; i < MAX_PLAYERS; i++) if (everPolice(chase, i)) this.epilogue.police |= 1 << i;
      }
    }
    if (next.failure || next.room?.phase === 'running') this.epilogue = null;
  }

  /** The epilogue's time is up: on to the lobby (and the results). */
  private updateEpilogue(now: number): void {
    const e = this.epilogue;
    if (!e || now < e.until) return;
    this.epilogue = null;
    this.mode = viewModeOf(this.state);
    this.forgetHeadSent();
    this.onChange(this.state);
  }

  /**
   * A welcome into a run this session has not applied yet: the room may send our own car's state next
   * (the rejoin restore). Unless our car crashed in that run before a reload of this tab: then no restore,
   * and the saved crash goes out again (the frame loop sends it once the room shows us).
   */
  private onWelcome(msg: Extract<ServerMessage, { t: 'welcome' }>): void {
    const run = msg.room.run;
    this.endRestore();
    if (msg.room.phase !== 'running' || !run) return;
    // New to this run: the crashes the room tells us now are over. (Back after a lost link: they are news.)
    if (run.runId !== runIdOf(this.state.room)) this.pastUntil = msg.now;
    if (run.runId === this.appliedRunId) {
      // The room was started again and knows less than we do: our car lies there, and it has not heard of that crash.
      const lost = this.ownCrash;
      if (lost?.runId === run.runId && (findPlayer(msg.room, msg.you)?.back?.life ?? 0) <= lost.life) { this.pendingCrash = lost; this.crashSentAt = Number.NEGATIVE_INFINITY; }
      return;
    }
    const life = findPlayer(msg.room, msg.you)?.back?.life ?? 0, saved = this.crashedRunId === run.runId ? this.pendingCrash : this.loadCrash(run.runId);
    if (saved) this.ownCrash = saved; // (its car may be on its way back: comeBack)
    if (saved && saved.life >= life) {
      this.crashedRunId = run.runId;
      this.crashedLife = saved.life;
      this.pendingCrash = saved;
      this.crashSentAt = Number.NEGATIVE_INFINITY;
      return;
    }
    this.restoreRunId = run.runId;
  }

  /** We have a car in the running run. */
  private hasCarNow(): boolean {
    return this.state.room?.phase === 'running' && hasCar(findPlayer(this.state.room, this.state.you));
  }

  /**
   * Tell the room whether our tab is hidden. `force`: always, in any phase and role (it runs the away clock
   * by it). Otherwise only when it shows our car's pause state wrong: it shows nothing for anyone else.
   */
  private syncPause(force: boolean): void {
    const conn = this.conn;
    const s = this.state;
    if (!conn || conn.state !== 'open' || s.failure) return;
    const want = this.hidden;
    if (!force && (!this.hasCarNow() || want === (findPlayer(s.room, s.you)?.status === 'paused'))) return;
    const now = this.localNow();
    if (!force && want === this.lastPauseSent && now - this.lastPauseAt < PAUSE_RESEND_MS) return;
    conn.sendControl({ t: 'pause', paused: want });
    this.lastPauseSent = want;
    this.lastPauseAt = now;
  }

  private onEvent(msg: Extract<ServerMessage, { t: 'event' }>): void {
    // The running run, or the one in its epilogue (an event sent just before the run's end still counts).
    const run = this.timelineRun();
    // Events carry no run id. The room takes horns and claims from the countdown on (START_DELAY_MS before
    // t0); anything stamped earlier belongs to an earlier run.
    if (!run || msg.at < run.t0 - START_DELAY_MS) return;
    switch (msg.kind) {
      case 'horn': {
        if (msg.by === this.state.you || msg.car < 0 || msg.car >= MAX_PLAYERS) return; // own honks played on the press
        const at = eventRunMs(msg.at, run.t0);
        if (at < 0) this.onHorn(msg.car); // the countdown: everyone is at the start, play it now
        else this.events.push(at, msg.car);
        return;
      }
      case 'tap':
        if (msg.car === this.state.you) this.tapped(-1, msg.way);
        return;
      case 'crash': {
        if (msg.car < 0 || msg.car >= MAX_PLAYERS) return;
        const heard = this.provisional[msg.car];
        this.provisional[msg.car] = null;
        // The room's version counts. Often it is what we have already; if not, ours goes.
        const again = heard !== null && !sameCrash(heard.msg, msg) && this.takeBack(heard.msg);
        if (this.lives.knows(msg.car, msg.life ?? 0)) return; // once per life of a car
        if (msg.car === this.state.you && this.bomb !== null && isDue(this.bomb, msg.car, msg.runMs)) this.blownMs = msg.runMs;
        const rec = this.queueCrash(msg);
        if (!rec) return;
        rec.past = msg.at <= this.pastUntil;
        rec.again = again;
        return;
      }
      case 'claim': {
        // Ours too: while we drive we simulate that wreck, but once we watch (the simulation's traffic
        // bodies are gone) we draw it as the ghost everyone else sees. Once per car and run: the room tells
        // them all again after a reconnect.
        if (this.claimSeen.has(msg.id)) return;
        remember(this.claimSeen, msg.id);
        const rec = this.claims.push(msg.runMs);
        if (rec) copyClaimEvent(msg, rec);
        else this.letGo(msg.id); // (a hidden tab takes nothing out: more than it can show anyway, but the car has left the schedule)
        return;
      }
      case 'gone':
        for (const id of msg.ids) {
          remember(this.claimSeen, id);
          this.claims.remove((r) => r.id === id);
          this.letGo(id);
        }
        return;
      case 'wreck': {
        const rec = this.wrecks.pushNewest(msg.runMs);
        if (rec) copyClaimEvent(msg, rec);
        return;
      }
    }
  }

  /** Traffic car `id` is off the schedule, and no wreck of it lies there. (A hidden tab takes nothing out of this list.) */
  private letGo(id: number): void {
    this.gone.push(id);
    if (this.gone.length > CARS_KNOWN) this.gone.shift();
  }

  private queueCrash(msg: CrashMessage): CrashEventRecord | null {
    const rec = this.crashes.pushNewest(msg.runMs);
    if (!rec) return null;
    copyCrashEvent(msg, rec);
    if (msg.did) this.keepDid(msg.car, msg.runMs, msg.did);
    this.lives.crashed(msg.car, msg.life ?? 0, msg.runMs);
    return rec;
  }

  /**
   * P5: a crash straight from the crashing player's page. Played now, as the room will tell it: the same seed, and
   * the occupants from our own list of who rides in that car (never from the sender).
   */
  private onDirectCrash(c: DirectCrash): void {
    const room = this.state.room;
    const run = room?.phase === 'running' ? room.run : null;
    if (!room || !run || c.car === this.state.you || !hasCar(findPlayer(room, c.car)) || this.lives.knows(c.car, c.life ?? 0)) return;
    const occupants = [c.car], seats = [0];
    for (let seat = 1; seat <= PASSENGER_SEATS; seat++) {
      for (const p of room.players) {
        if (p.status !== 'riding' || p.seat?.car !== c.car || p.seat.seat !== seat) continue;
        occupants.push(p.id);
        seats.push(seat);
      }
    }
    const msg: CrashMessage = {
      t: 'event', kind: 'crash', car: c.car, at: run.t0 + c.runMs, runMs: c.runMs, state: pickCrashReport(c.state), ...motion(c.after),
      seed: ejectSeed(run.seed, c.car, c.runMs), occupants, seats, ...(c.life ? { life: c.life } : {}), ...(c.did ? { did: c.did } : {}),
    };
    const now = this.localNow();
    if (this.queueCrash(msg)) this.provisional[c.car] = { msg, at: now, since: now };
  }

  /** Forget this crash as we have it. True if it had played already (then the game takes it back). */
  private takeBack(msg: CrashMessage): boolean {
    const car = msg.car;
    this.lives.undo(car, msg.life ?? 0);
    if (this.dids[car]?.runMs === msg.runMs) this.dids[car] = null;
    if (this.crashes.remove((r) => r.car === car)) return false;
    this.undone.push(car);
    return true;
  }

  /** Crashes the room has not told of yet: those it evidently does not accept are taken back. */
  private checkProvisional(now: number): void {
    for (let car = 0; car < MAX_PLAYERS; car++) {
      const heard = this.provisional[car];
      if (!heard) continue;
      const status = findPlayer(this.state.room, car)?.status;
      if (this.conn?.state !== 'open') {
        heard.at = heard.since = now; // our connection to the room is down: its word is still to come
        continue;
      }
      if (status === 'paused') heard.since = now; // theirs may be
      // (out in the room's eyes too: what we saw stays, unless the room's own version, still on its way, differs)
      else if (status !== 'driving') continue;
      if (now - heard.since >= CRASH_CONFIRM_MS || now - heard.at >= CRASH_CONFIRM_MAX_MS) {
        this.provisional[car] = null;
        this.takeBack(heard.msg);
      }
    }
  }

  private onCarState(rec: CarStateRecord): void {
    const s = this.state;
    const room = s.room;
    const run = room?.run;
    const conn = this.conn;
    if (!room || !run || room.phase !== 'running' || !conn) return;
    const id = rec.playerId;
    if (id < 0 || id >= MAX_PLAYERS) return;
    if (id === s.you) {
      // Sent right after the welcome, before the first pong: kept now, checked against the clock later.
      this.keepForRestore(rec, run.runId);
      return;
    }
    if (!conn.clock.synced) {
      this.keepRecord(rec, run.runId);
      return;
    }
    this.flushKept();
    this.ingest(rec, true);
  }

  /** A car state with the clock known: into the trackers (and, when `live`, the playback clock's lateness). */
  private ingest(rec: CarStateRecord, live: boolean): void {
    const s = this.state;
    const room = s.room;
    const run = room?.run;
    const conn = this.conn;
    if (!room || !run || !conn) return;
    const id = rec.playerId;
    const present = conn.clock.now() - run.t0;
    const me = findPlayer(room, s.you);
    if (!me || me.status === 'lobby') return;
    if (!acceptSample(rec.runMs, present)) return; // a late frame from the previous run
    if (this.lives.gone(id, rec.runMs)) return; // of a car that has crashed and is not back
    const since = this.lives.newestSince(id), first = this.newestMs[id] < since && rec.runMs >= since;
    if (first) {
      // Its first place in a new life: nothing leads there from where it was. (Whoever watches may be behind, and still needs the places before it.)
      this.trackers[id]?.reset();
      if (this.interps.length > 0) this.interps[id].newLife(since);
    }
    if (rec.runMs > this.newestMs[id]) {
      this.newestMs[id] = rec.runMs;
      const told = this.told[id];
      told.throttle = rec.throttle;
      told.brake = rec.brake;
      told.handbrake = (rec.flags & CAR_FLAG.HANDBRAKE) !== 0;
      told.wheel = shownSteer(steerFromWire(rec.steer), Math.sqrt(rec.vx * rec.vx + rec.vz * rec.vz));
    }
    let tracker = this.trackers[id];
    if (!tracker) tracker = this.trackers[id] = (this.opts.createTracker ?? createRemoteCarTracker)();
    tracker.fallbackAgeMs = conn.relayAgeMs?.(id) ?? 0;
    tracker.push(rec);
    const playback = this.playback;
    if (playback) {
      // Data lost for good (a connection was down): waiting, or playing through the gap, would show nothing.
      if (live && !first && id === this.watchedCar && this.interps[id].lastRunMs >= 0 && rec.runMs - this.interps[id].lastRunMs > MAX_HERMITE_GAP_MS) playback.resync();
      this.interps[id].push(rec);
      this.lastPaused[id] = (rec.flags & CAR_FLAG.PAUSED) !== 0;
      // The car whose positions come latest sets the viewing delay for the whole world, also when the watched car
      // is linked directly and another one is not (P5). On purpose: with the watched car leading, the others would
      // run past their newest positions and stand still between them. A viewer steers nothing, so later is fine;
      // late copies of positions we already have never get here (net/arrivals.ts).
      // A replayed state can be seconds old (a paused driver's): it says nothing about the link.
      // Right after a welcome the room repeats every car's last state: that of a driver whose link is down too is
      // old, and would pass for a slow link.
      if (live && findPlayer(room, id)?.status === 'driving') {
        // During the countdown every state carries run time 0, whatever the link does: a slow link would look
        // perfect, and the view start seconds too close to the present.
        if (rec.runMs > 0) playback.observe(rec.runMs, present);
        this.liveSeen = true;
      }
    }
  }

  /**
   * The run time the viewer's playback waits at: a little past the newest state of the watched car, so a
   * stalled link holds the view instead of guessing where the car went. No limit (Infinity) for a car that
   * is not expected to send: paused (hidden tab, lost link), out, or nothing received yet.
   */
  private holdLimit(): number {
    const car = this.watchedCar;
    // Our own link is down: nothing can come, and what is sent meanwhile is lost.
    if (this.conn?.state !== 'open') return Infinity;
    if (!this.liveSeen || car < 0 || car >= MAX_PLAYERS || this.lastPaused[car]) return Infinity;
    if (findPlayer(this.state.room, car)?.status !== 'driving' || this.lives.down(car)) return Infinity;
    const newest = this.interps[car].lastRunMs;
    if (newest < this.lives.newestSince(car) && !this.lives.leapt(car)) return Infinity; // (it is on its way back)
    return newest >= 0 ? newest + EXTRAPOLATE_LIMIT_MS : Infinity;
  }

  /** Before the clock syncs: keep the newest state per car of this run. */
  private keepRecord(rec: CarStateRecord, runId: number): void {
    const i = rec.playerId;
    const kept = this.keptRecords[i];
    if (this.keptRunIds[i] === runId && rec.runMs < kept.runMs) return;
    if (this.keptRunIds[i] < 0) this.keptCount++;
    Object.assign(kept, rec);
    this.keptRunIds[i] = runId;
  }

  /**
   * Once the clock is known: push the kept states of the current run into the trackers. A viewer waits
   * for its first frame, which creates the playback trackers, so they get the kept states too.
   */
  private flushKept(): void {
    if (this.keptCount === 0) return;
    const run = this.state.room?.run;
    if (!run || !this.conn || !this.conn.clock.synced) return;
    if (this.viewing && !this.playback && !this.playbackFailed) return;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (this.keptRunIds[i] === run.runId) this.ingest(this.keptRecords[i], false);
      this.keptRunIds[i] = -1;
    }
    this.keptCount = 0;
  }

  /**
   * The playback clock and one interpolating tracker per slot, created together the first time this
   * client watches. If they cannot be created, viewers keep the present-time view (tried once).
   */
  private ensurePlayback(): PlaybackClock | null {
    if (this.playback || this.playbackFailed) return this.playback;
    try {
      const o = this.opts;
      const interps: InterpolatedCarTracker[] = [];
      for (let i = 0; i < MAX_PLAYERS; i++) interps.push((o.createInterpolatedTracker ?? createInterpolatedCarTracker)());
      const clock = (o.createPlaybackClock ?? createPlaybackClock)();
      this.interps.push(...interps);
      this.playback = clock;
    } catch {
      this.playbackFailed = true;
    }
    return this.playback;
  }

  /**
   * Our own car's state, sent by the room right after a welcome: keep it for the rejoin. The clock is
   * usually not synced yet (the first pong comes a round trip later), so the run-time check waits for
   * applyRestore.
   */
  private keepForRestore(rec: CarStateRecord, runId: number): void {
    if (runId !== this.restoreRunId) return;
    if (!hasCar(findPlayer(this.state.room, this.state.you))) return;
    if (this.appliedRunId === runId && this.localNow() > this.restoreDeadline) return;
    Object.assign(this.restoreRecord, rec);
    this.restorePending = true;
  }

  private resetTrackers(): void {
    for (const t of this.trackers) t?.reset();
    for (const t of this.interps) t.reset();
    this.playback?.reset();
    this.liveSeen = false;
    this.lastPaused.fill(false);
    this.viewWaitSince = Number.NaN;
    this.events.clear();
    this.crashes.clear();
    this.claims.clear();
    this.wrecks.clear();
    this.claimSeen.clear();
    this.gone.length = 0;
    this.provisional.fill(null);
    this.dids.fill(null);
    this.lives.clear();
    this.sight.clear();
    this.part.clear();
    this.blown = 0;
    this.blownMs = Number.NaN;
    this.newestMs.fill(-1);
    this.undone.length = 0;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.standIns[i].forget();
      const told = this.told[i];
      told.throttle = told.brake = told.wheel = 0;
      told.handbrake = false;
    }
    this.target.reset(); // a new run: watch its first driver
  }

  private sampleRemotes(nowRunMs: number, alpha: number): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) remotes[i].visible = false;
    const s = this.state;
    const room = s.room;
    if (room && room.run && room.run.runId === this.appliedRunId && this.conn) {
      const t = Math.max(0, nowRunMs);
      const players = room.players;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.id === s.you || p.id < 0 || p.id >= MAX_PLAYERS || !hasCar(p) || !this.there(p.id, t)) continue;
        const tracker = this.trackers[p.id];
        if (!tracker || !tracker.sample(t, remotes[p.id].pose)) continue;
        this.markVisible(p.id);
        // A car one can touch is drawn where one touches it.
        if (this.bumps) this.standIns[p.id].place(remotes[p.id].pose, this.bumps.friends[p.id], alpha, this.opts.host.snapshot.originZ, this.localNow());
      }
    }
    for (let i = 0; i < remotes.length; i++) if (!remotes[i].visible) this.standIns[i].forget();
    this.clearStale();
  }

  /** Riders and spectators: every car on the playback timeline (and the watched car while held). */
  private sampleForViewer(frameMs: number): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) {
      remotes[i].visible = false;
      this.standIns[i].forget();
    }
    const playback = this.ensurePlayback();
    const present = this.presentRunMs();
    const room = this.state.room;
    if (!room || !Number.isFinite(present)) {
      this.playbackMs = Number.NaN;
      this.clearStale();
      return;
    }
    const t = playback ? playback.advance(present, frameMs, this.holdLimit()) : present;
    this.playbackMs = t;
    this.viewLagMs = Math.max(0, present - t);
    // Until the playback clock has seen one live sample its time is a placeholder (3 s behind), and it
    // jumps to the real delay when the first one arrives: drawing cars before that would show them
    // jumping 10-16 m. So draw none for up to VIEW_WAIT_LIVE_MS; if nothing live comes (every driver
    // paused), draw each car at its stored state, which the hold keeps once live samples start.
    let waiting = false;
    let fallback = false;
    if (playback && !this.liveSeen) {
      const now = this.localNow();
      if (!(this.viewWaitSince >= 0)) this.viewWaitSince = now;
      waiting = true;
      fallback = now - this.viewWaitSince >= VIEW_WAIT_LIVE_MS;
    }
    const watched = this.watchedCar;
    const players = room.players;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.id === this.state.you || p.id < 0 || p.id >= MAX_PLAYERS) continue;
      // A crashed car is drawn until the playback reaches its crash (the room has its driver out already).
      // One that crashed on our timeline is a wreck, also while the room has not heard of it (P5).
      if (p.id !== watched ? !this.there(p.id, t) || !(hasCar(p) || this.lives.crashesAfter(p.id, t)) : p.back !== undefined && hasCar(p) && !this.there(p.id, t)) continue;
      if (waiting && !fallback) continue;
      const pose = remotes[p.id].pose;
      const at = fallback ? this.interps[p.id].lastRunMs : Math.max(0, t);
      const ok = playback ? Number.isFinite(at) && this.interps[p.id].sample(at, pose) : !!this.trackers[p.id]?.sample(Math.max(0, t), pose);
      if (ok) this.markVisible(p.id);
    }
    this.clearStale();
  }

  private markVisible(id: number): void {
    const r = this.remotes[id];
    r.visible = true;
    // Ghosts fade at once; a stale car only once it has stayed stale (no flicker), un-fading at once.
    const now = this.localNow();
    let since = this.staleSince[id];
    if (!r.pose.stale) since = -1;
    else if (since < 0) since = now;
    this.staleSince[id] = since;
    r.faded = (r.pose.flags & FADE_FLAGS) !== 0 || (since >= 0 && now - since >= STALE_FADE_MS);
  }

  private clearStale(): void {
    const remotes = this.remotes;
    for (let i = 0; i < remotes.length; i++) if (!remotes[i].visible) this.staleSince[i] = -1;
  }

  /**
   * Our head direction while we sit in a car (driving or riding): when it changes by at least one step of
   * the frame's i8 encoding, at most HEAD_STATE_HZ, plus a keepalive every HEAD_KEEPALIVE_MS. A head
   * that doesn't move (chase views send straight ahead) costs one small frame every 2 s, not 10 a second.
   */
  private sendHead(now: number): void {
    const conn = this.conn;
    if (!conn || conn.state !== 'open' || (this.mode !== 'drive' && this.mode !== 'ride') || this.epilogue) {
      this.forgetHeadSent();
      return;
    }
    if (now - this.headSentAt < HEAD_MIN_GAP_MS) return;
    const yawStep = Math.round(this.ownHead.yaw * HEAD_YAW_STEPS);
    const pitchStep = Math.round(this.ownHead.pitch * HEAD_PITCH_STEPS);
    const changed = yawStep !== this.headSentYaw || pitchStep !== this.headSentPitch;
    if (!changed && now - this.headSentAt < HEAD_KEEPALIVE_MS) return;
    const h = this.headRecord;
    h.playerId = this.state.you;
    h.yaw = this.ownHead.yaw;
    h.pitch = this.ownHead.pitch;
    conn.sendHeadState(h);
    this.headSentYaw = yawStep;
    this.headSentPitch = pitchStep;
    this.headSentAt = now;
  }

  /** Send the head direction at the next chance (a new role or a new connection). */
  private forgetHeadSent(): void {
    this.headSentYaw = this.headSentPitch = Number.NaN;
    this.headSentAt = -Infinity;
  }

  /** Whoever comes into a slot looks ahead, wherever the one before them looked last. */
  private newHeads(before: RoomSnapshot | null, now: RoomSnapshot | null): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const a = findPlayer(before, i), b = findPlayer(now, i);
      if (a !== null && b !== null && a.link === b.link && a.nickname === b.nickname) continue;
      const h = this.heads[i], t = this.headTargets[i];
      h.yaw = h.pitch = t.yaw = t.pitch = 0;
    }
  }

  private smoothHeads(dt: number): void {
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const h = this.heads[i], t = this.headTargets[i];
      if (this.mode === 'none') t.yaw = t.pitch = 0; // (in the lobby nobody says where they look, and whoever looked back at the end would sit like that)
      h.yaw = smoothAngle(h.yaw, t.yaw, dt);
      h.pitch = smoothAngle(h.pitch, t.pitch, dt);
    }
  }
}

function runIdOf(room: RoomSnapshot | null): number {
  return room?.run ? room.run.runId : -1;
}
