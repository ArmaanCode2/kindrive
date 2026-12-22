// What each bot measures, and the report. For every remote car, each drawn frame: the raw
// frame-to-frame displacement of its pose, and the residual (that displacement minus the car's own
// motion v*dt, dt = the viewer's frame interval), which is what the 1 m limit applies to: a car at its
// 57 m/s top speed moves 0.95 m per 60 Hz frame on its own, and 3.8 m per 15 fps frame, so only the
// residual is a "jump". A jump of the viewer's own run clock (a snap) counts as one too; physics time
// the viewer's own stepper dropped is not (the bot leaves it out of the wall clock it passes: a hitch of
// the whole view, reported as "drop ms").
// Also stale time, clock snaps, resume behaviour, traffic, reconnects and errors. Pure.
//
// Phase 3: riders and spectators draw every car on the playback timeline; the same residual is measured
// there (playback run time as the frame time, limit VIEW_RESIDUAL_LIMIT), and a rider's view of its host
// car is compared with the host driver's own recorded pose at the same run time ("near miss from the
// back seat", NEAR_MISS_P95_LIMIT on the 95th percentile).
//
// Phase 4: what each bot did and saw of crashes (its own, and every crash event with the launches it
// computed from it), traffic claims (its own hits, every claim event, and whether it dropped others'
// claimed cars from its schedule), and the run results the room sent.
import type { LaunchVector } from '../src/game/eject';
import type { BodyState, CrashReport, DeniedReason, RunResult } from '../src/net/protocol';
import { MAX_PLAYERS } from '../src/net/protocol';

/** Who did something the game should do: the game's own code (session or simulation), or the bot's fallback. */
export type Doer = 'game' | 'bot';

/** This bot's own crash in a run. */
export interface OwnCrash {
  runId: number;
  /** Run time and report: as sent (before sending, as detected). */
  runMs: number;
  state: CrashReport;
  /** Peak horizontal Δv over 100 ms the bot measured at the impact, m/s (NaN: not a deliberate crash). */
  dv: number;
  /** Simulation.snapshot.crash (workstream B) or the bot's fallback Δv detector. */
  detectedBy: 'sim' | 'bot';
  /** The game session sent `crash`, or the bot did (the session had not within SESSION_SEND_WAIT_MS); null: not yet. */
  sentBy: Doer | null;
  detectedAt: number;
  /** Session run time when the crash went out, ms, and the z of the last car state sent before it (what the room keeps). */
  sentRunMs: number;
  lastZ: number;
  /** As the crashing client computes them: occupants and seats from its room snapshot, seed from its own run time. */
  occupants: number[];
  seats: number[];
  seed: number;
  launches: LaunchVector[];
  /** The room has said we are out since; then: car states sent, and frames the room said we drive again. */
  outSeen: boolean;
  sentAfterOut: number;
  droveAgain: number;
  /** The bot was not crashing on purpose (an accident: traffic, a ragdoll, a scrape...), and what it hit. */
  accidental: boolean;
  cause: string;
}

/** A traffic car this bot's car hit. */
export interface OwnHit {
  runId: number;
  id: number;
  runMs: number;
  state: BodyState;
  /** snapshot.newHits (workstream B) or the bot's diff of snapshot.removedIds. */
  detectedBy: 'sim' | 'bot';
  /** null: not sent (yet, or never: hit after the crash went out). */
  sentBy: Doer | null;
  detectedAt: number;
}

/** A crash event as one bot received it, and the launches it computed from it. */
export interface CrashEventRecord {
  runId: number;
  runSeed: number;
  car: number;
  at: number;
  runMs: number;
  seed: number;
  occupants: number[];
  seats: number[];
  state: CrashReport;
  launches: LaunchVector[];
  localAt: number;
}

/** A claim event as one bot received it. */
export interface ClaimEventRecord {
  runId: number;
  id: number;
  by: number;
  at: number;
  runMs: number;
  state: BodyState;
  localAt: number;
  /** Someone else's claim: when this bot's schedule had dropped the id (NaN: not yet), and who dropped it. */
  droppedAt: number;
  droppedBy: Doer | null;
}

/** Largest residual a rider or spectator may see on the playback timeline, m per frame. */
export const VIEW_RESIDUAL_LIMIT = 0.5;
/** Largest 95th percentile of a rider's view of the host car against the driver's own pose, m. */
export const NEAR_MISS_P95_LIMIT = 0.3;

/**
 * The viewer's run clock may run up to 10% fast or slow while it slews onto the session clock (at
 * least 2 ms a sync; see Simulation.syncRunTime): designed, smooth, not a jump. A larger difference
 * between the viewer's frame interval and the run time drawn (a snap, physics time thrown away) is.
 */
const SLEW_SHARE = 0.1;
const SLEW_MIN_MS = 2;

/** The part of a RemotePose the meter reads. */
export interface PoseLike {
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  stale: boolean;
}

/** One remote car as seen by one bot. */
export class JumpMeter {
  /** Frames with a pose (measured or excluded). */
  frames = 0;
  /** Largest raw displacement between two consecutive frames, m (reported, not gated). */
  maxJump = 0;
  /** Largest displacement not explained by the car's own velocity, |dp - v dt|, m (gated). */
  maxResidual = 0;
  /** Frames whose residual exceeded the limit. */
  overLimit = 0;
  /** Frames left out by a stated exclusion (see Bot: the first frames after a long hide). */
  excluded = 0;
  /** Time the pose was flagged stale (only while counting was asked for), ms. */
  staleMs = 0;
  /** The first few frames over the limit, described. */
  readonly events: string[] = [];
  /** Run and run time of the largest residual. */
  worstRunId = -1;
  worstRunMs = 0;
  private has = false;
  private px = 0; private py = 0; private pz = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private runMs = 0;
  private wallMs = 0;

  constructor(readonly limit = 1) {}

  /**
   * One drawn frame at run time `runMs`. `countStale` is false while the remote player is not
   * driving (staleness is then expected, not a network fault). `wallMs` is the viewer's clock at the
   * frame: the car's own motion is v times the time the viewer saw pass, so a jump of the viewer's
   * run clock (a snap, or physics time thrown away) shows up as a residual too; only the designed
   * slew (SLEW_SHARE) is allowed for. Without `wallMs`, the run-time difference is used.
   */
  observe(p: PoseLike, runMs: number, runId: number, countStale: boolean, wallMs = runMs): void {
    this.frames++;
    if (this.has) {
      const wallDt = wallMs - this.wallMs, runDt = runMs - this.runMs;
      const slewing = Math.abs(runDt - wallDt) <= Math.max(SLEW_MIN_MS, SLEW_SHARE * Math.min(250, wallDt)) + 0.5;
      const dt = (slewing ? runDt : wallDt) / 1000;
      const dx = p.px - this.px, dy = p.py - this.py, dz = p.pz - this.pz;
      const jump = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const ex = dx - 0.5 * (p.vx + this.vx) * dt;
      const ey = dy - 0.5 * (p.vy + this.vy) * dt;
      const ez = dz - 0.5 * (p.vz + this.vz) * dt;
      const residual = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (jump > this.maxJump) this.maxJump = jump;
      if (residual > this.maxResidual) {
        this.maxResidual = residual;
        this.worstRunId = runId;
        this.worstRunMs = runMs;
      }
      if (residual > this.limit) {
        this.overLimit++;
        if (this.events.length < 5) {
          this.events.push(`run ${runId} at ${(runMs / 1000).toFixed(3)} s: residual ${residual.toFixed(2)} m, raw ${jump.toFixed(2)} m, `
            + `frame ${(dt * 1000).toFixed(0)} ms, run time +${(runMs - this.runMs).toFixed(0)} ms${p.stale ? ', stale' : ''}`);
        }
      }
      if (p.stale && countStale) this.staleMs += runMs - this.runMs;
    }
    this.remember(p, runMs, wallMs);
  }

  /** A frame left out of the jump measurement; the next frame is measured against this one. */
  exclude(p: PoseLike, runMs: number, wallMs = runMs): void {
    this.frames++;
    this.excluded++;
    this.remember(p, runMs, wallMs);
  }

  /** The next frame starts afresh (new run, tracker reset, car not drawn). */
  break(): void {
    this.has = false;
  }

  private remember(p: PoseLike, runMs: number, wallMs: number): void {
    this.has = true;
    this.px = p.px; this.py = p.py; this.pz = p.pz;
    this.vx = p.vx; this.vy = p.vy; this.vz = p.vz;
    this.runMs = runMs;
    this.wallMs = wallMs;
  }
}

const ERROR_BIN_M = 0.005;
const ERROR_BINS = 1000;

/** Distribution of a distance error (5 mm bins up to 5 m, one overflow bin); allocation-free add(). */
export class ErrorStats {
  count = 0;
  max = 0;
  private sum = 0;
  private readonly bins = new Uint32Array(ERROR_BINS + 1);

  add(meters: number): void {
    if (!Number.isFinite(meters)) return;
    this.count++;
    this.sum += meters;
    if (meters > this.max) this.max = meters;
    this.bins[Math.min(ERROR_BINS, Math.floor(meters / ERROR_BIN_M))]++;
  }

  get mean(): number {
    return this.count > 0 ? this.sum / this.count : Number.NaN;
  }

  /** Upper edge of the bin holding the q-quantile (conservative); the max if it is in the overflow bin. NaN when empty. */
  quantile(q: number): number {
    if (this.count === 0) return Number.NaN;
    const rank = Math.max(1, Math.ceil(q * this.count));
    let seen = 0;
    for (let i = 0; i <= ERROR_BINS; i++) {
      seen += this.bins[i];
      if (seen >= rank) return i === ERROR_BINS ? this.max : Math.min(this.max, (i + 1) * ERROR_BIN_M);
    }
    return this.max;
  }
}

const HISTORY = 1024;
/** Run time going back more than this starts the record afresh; less is a frame to skip. */
const HISTORY_JUMP_BACK_MS = 500;

/**
 * A driver's own car, recorded once per frame (world position at the simulation's run time after the
 * frame's clock sync: the same time and position its car-state frames carry): the ground truth a
 * rider's view is compared with. A ring of the last HISTORY frames (~17 s at 60 fps); cleared on a new
 * run, when the car is moved (a restore) and when run time jumps back; a frame whose run time did not
 * advance (no physics step, or the clock slewing back a little) is skipped.
 */
export class PoseHistory {
  runId = -1;
  private readonly t = new Float64Array(HISTORY);
  private readonly x = new Float64Array(HISTORY);
  private readonly y = new Float64Array(HISTORY);
  private readonly z = new Float64Array(HISTORY);
  private head = 0;
  private count = 0;

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
    this.head = 0;
  }

  record(runId: number, runMs: number, x: number, y: number, z: number): void {
    if (runId !== this.runId) {
      this.runId = runId;
      this.clear();
    }
    if (this.count > 0) {
      const last = this.t[(this.head + HISTORY - 1) % HISTORY];
      // A frame without a physics step, or the run clock slewing back a little: nothing new to record.
      if (runMs <= last && last - runMs < HISTORY_JUMP_BACK_MS) return;
      if (runMs <= last) this.clear();
    }
    const i = this.head;
    this.t[i] = runMs; this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.head = (i + 1) % HISTORY;
    if (this.count < HISTORY) this.count++;
  }

  /** Position at run time `runMs` of run `runId` (linear between steps) into out; false outside the record. */
  at(runId: number, runMs: number, out: { x: number; y: number; z: number }): boolean {
    if (runId !== this.runId || this.count < 2) return false;
    const first = (this.head + HISTORY - this.count) % HISTORY;
    const idx = (k: number) => (first + k) % HISTORY;
    if (runMs < this.t[first] || runMs > this.t[idx(this.count - 1)]) return false;
    let lo = 0, hi = this.count - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.t[idx(mid)] <= runMs) lo = mid;
      else hi = mid;
    }
    const a = idx(lo), b = idx(hi);
    const span = this.t[b] - this.t[a];
    const f = span > 0 ? (runMs - this.t[a]) / span : 0;
    out.x = this.x[a] + (this.x[b] - this.x[a]) * f;
    out.y = this.y[a] + (this.y[b] - this.y[a]) * f;
    out.z = this.z[a] + (this.z[b] - this.z[a]) * f;
    return true;
  }
}

/** A driver who came back mid-run (same clientId) and got its car back from the room's stored state. */
export interface RestoreStats {
  /** Distance from the restored car to the last position this bot sent before it dropped, m. */
  fromLastSent: number;
  /** Distance from the restored car to its spawn slot, m. */
  fromSpawn: number;
  /** Local time from the welcome to the restore, ms. */
  afterWelcomeMs: number;
  /** World z of the restored car, m. */
  z: number;
  /** Restored by the game's own session (RunHost.restoreCar) rather than by the bot itself. */
  bySession: boolean;
}

/** What a bot saw of its own car after coming back from a hidden tab. */
export interface ResumeStats {
  hiddenMs: number;
  /** Forward speed when the tab was hidden, and after the first frame back. */
  speedAtHide: number;
  speedAfterResume: number;
  /** How long the car stayed a ghost from the moment it came back, ms. */
  ghostMs: number;
  /** Ghost-time measurement finished (the car turned solid, or the bot stopped). */
  done: boolean;
}

/** Everything one bot records. */
export class BotMetrics {
  /** Own slot (-1 until welcomed). */
  slot = -1;
  /** Frames per second this bot renders at. */
  fps = 60;
  /** Meters for remote cars by slot (created on the first sample from that slot). */
  readonly remote: (JumpMeter | null)[] = new Array<JumpMeter | null>(MAX_PLAYERS).fill(null);
  frames = 0;
  steps = 0;
  sent = 0;
  received = 0;
  /** Car states from the previous run (after a restart), which the game ignores. */
  dropped = 0;
  /** Automatic reconnects by the connection layer. */
  reconnects = 0;
  /** Deliberate rejoins (a new connection with the same clientId). */
  rejoins = 0;
  /** Contacts with traffic cars (own car). */
  trafficHits = 0;
  /** Run-clock snaps (drift over 0.25 s) outside a resume or a join: each one is a failure. */
  clockSnaps = 0;
  /** Snaps in the first frames after coming back from a hidden tab (intended). */
  resumeSnaps = 0;
  /** Snaps when joining a run already under way (intended). */
  joinSnaps = 0;
  /** The first few unexpected snaps, described. */
  readonly snapLog: string[] = [];
  /** Physics time the frame stepper threw away (more than its maximum steps owed), ms. */
  droppedMs = 0;
  readonly errors: string[] = [];
  /** Every run this bot started (restartRun), in order. */
  readonly runs: { runId: number; seed: number }[] = [];
  readonly resumes: ResumeStats[] = [];

  // ---- Phase 3
  /** Statuses this bot has had in a run (driving, riding, spectating...), in order of first appearance. */
  readonly statuses: string[] = [];
  /** Cars drawn on the playback timeline while riding or spectating, by slot (limit VIEW_RESIDUAL_LIMIT). */
  readonly view: (JumpMeter | null)[] = new Array<JumpMeter | null>(MAX_PLAYERS).fill(null);
  /** Frames run as a rider or spectator. */
  viewFrames = 0;
  /** Playback delay of the clock: smallest and largest seen, ms. */
  delayMin = Infinity;
  delayMax = -Infinity;
  /** Rider's view of the host car against the host driver's recorded pose at the same run time, m. */
  readonly nearMiss = new ErrorStats();
  /** Of those frames, how many drew the host car stale. */
  nearMissStale = 0;
  /** `denied` replies, in order. */
  readonly denied: DeniedReason[] = [];
  /** Horn events received. */
  readonly horns: { car: number; by: number; at: number }[] = [];
  /** Head frames received, by the playerId they carry. */
  readonly headFrom: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  /** Head frames this bot's game session sent. */
  headSent = 0;
  /** Car states received for this bot's own slot after a welcome (the room's stored state). */
  ownStates = 0;
  /** Car states this bot sent stamped more than BACKDATED_MS behind its run clock, and the worst lag (ms). */
  backdated = 0;
  backdatedMs = 0;
  readonly restores: RestoreStats[] = [];

  // ---- Phase 4
  readonly ownCrashes: OwnCrash[] = [];
  readonly ownHits: OwnHit[] = [];
  readonly crashEvents: CrashEventRecord[] = [];
  readonly claimEvents: ClaimEventRecord[] = [];
  // ---- Phase 5
  /** Crashes told straight from the crashing bot's page, and how often this bot's game threw each car's occupants out. */
  readonly directCrashes: { runId: number; car: number; runMs: number; localAt: number }[] = [];
  readonly plays: { runId: number; car: number }[] = [];
  /** The latest results the room sent (a run ended), and when they arrived. */
  results: { localAt: number; rows: RunResult[] } | null = null;
  /** leaveCar presses during a run: the z of the last car state sent before it, and the session run time. */
  readonly leaves: { runId: number; lastZ: number; runMs: number }[] = [];
  /** Car states received from a slot after its crash event in the same run, by slot (the room must relay none). */
  readonly carsAfterCrash: number[] = new Array<number>(MAX_PLAYERS).fill(0);
  /** `crash` messages the session sent after the bot's fallback had already sent one (the room ignores them). */
  lateSessionCrashes = 0;

  constructor(readonly name: string, readonly faults: boolean, readonly jumpLimit = 1) {}

  meter(slot: number): JumpMeter {
    return this.remote[slot] ?? (this.remote[slot] = new JumpMeter(this.jumpLimit));
  }

  viewMeter(slot: number): JumpMeter {
    return this.view[slot] ?? (this.view[slot] = new JumpMeter(VIEW_RESIDUAL_LIMIT));
  }

  /** Worst playback-timeline residual over every car, and that car's slot (-1: none drawn). */
  worstView(): { residual: number; car: number; frames: number; overLimit: number; excluded: number; staleMs: number } {
    let residual = 0, car = -1, frames = 0, overLimit = 0, excluded = 0, staleMs = 0;
    this.view.forEach((m, slot) => {
      if (!m) return;
      frames += m.frames;
      overLimit += m.overLimit;
      excluded += m.excluded;
      staleMs += m.staleMs;
      if (car < 0 || m.maxResidual > residual) { residual = m.maxResidual; car = slot; }
    });
    return { residual, car, frames, overLimit, excluded, staleMs };
  }
}

export interface FailureOptions {
  /** Largest allowed residual jump of a remote car between frames, m. */
  jumpLimit: number;
  /** Every bot must have drawn every other bot's car for at least this many frames. */
  minFrames: number;
  /** Only these slots' cars must be drawn minFrames (default: every bot that sent car states). */
  cars?: readonly number[];
}

/**
 * Errors, present-time residual jumps over the limit and pairs that saw too few frames, one line each.
 * Only bots that had a car (sent car states) are cars to draw; frames drawn on either timeline (present
 * time as a driver, playback as a rider or spectator) count. Playback-timeline residuals are judged by
 * the scenario's own check (VIEW_RESIDUAL_LIMIT).
 */
export function findFailures(bots: readonly BotMetrics[], opts: FailureOptions): string[] {
  const out: string[] = [];
  for (const b of bots) {
    for (const e of b.errors) out.push(`${b.name}: error ${e}`);
    for (const other of bots) {
      if (other === b || other.slot < 0 || other.sent === 0) continue;
      const m = b.remote[other.slot];
      if (m && m.maxResidual > opts.jumpLimit) {
        out.push(`${b.name} saw car ${other.slot} (${other.name}) jump ${m.maxResidual.toFixed(2)} m beyond its own motion `
          + `(run ${m.worstRunId} at ${(m.worstRunMs / 1000).toFixed(3)} s; ${m.overLimit} frames over ${opts.jumpLimit} m; `
          + `largest raw frame-to-frame move ${m.maxJump.toFixed(2)} m)`);
      }
      const frames = (m?.frames ?? 0) + (b.view[other.slot]?.frames ?? 0);
      if (frames < opts.minFrames && (!opts.cars || opts.cars.includes(other.slot))) {
        out.push(`${b.name} drew car ${other.slot} (${other.name}) for only ${frames} frames (need ${opts.minFrames})`);
      }
    }
  }
  return out;
}

function table(rows: string[][]): string {
  const widths: number[] = [];
  for (const r of rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] ?? 0, c.length); });
  return rows.map((r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')).join('\n');
}

/** The metrics table printed at the end of a scenario. */
export function formatReport(bots: readonly BotMetrics[], jumpLimit: number): string {
  const rows: string[][] = [[
    'bot', 'slot', 'fps', 'faults', 'frames', 'steps', 'sent', 'recv', 'raw jump m', 'resid m', 'car', 'stale s',
    'snaps', 'resume/join', 'excl', 'reconn', 'rejoin', 'runs', 'hits', 'drop ms', 'errors',
  ]];
  for (const b of bots) {
    let raw = 0, worst = 0, worstCar = -1, stale = 0, excluded = 0;
    b.remote.forEach((m, slot) => {
      if (!m) return;
      raw = Math.max(raw, m.maxJump);
      if (m.maxResidual > worst) { worst = m.maxResidual; worstCar = slot; }
      stale += m.staleMs;
      excluded += m.excluded;
    });
    rows.push([
      b.name, String(b.slot), String(b.fps), b.faults ? 'yes' : '-', String(b.frames), String(b.steps), String(b.sent),
      String(b.received), raw.toFixed(2), worst.toFixed(2) + (worst > jumpLimit ? ' !' : ''),
      worstCar >= 0 ? String(worstCar) : '-', (stale / 1000).toFixed(1),
      String(b.clockSnaps) + (b.clockSnaps > 0 ? ' !' : ''), `${b.resumeSnaps}/${b.joinSnaps}`, String(excluded),
      String(b.reconnects), String(b.rejoins), b.runs.map((r) => r.runId).join(','), String(b.trafficHits),
      b.droppedMs.toFixed(0), String(b.errors.length),
    ]);
  }
  const slots = bots.map((b) => b.slot);
  const matrix = (title: string, value: (m: JumpMeter) => string): string => {
    const head = [title, ...slots.map((s) => `car ${s}`)];
    const body = bots.map((b) => [b.name, ...slots.map((s) => {
      if (s === b.slot) return '-';
      const m = s >= 0 ? b.remote[s] : null;
      return m ? value(m) : 'none';
    })]);
    return table([head, ...body]);
  };
  const events: string[] = [];
  for (const b of bots) {
    b.remote.forEach((m, slot) => {
      for (const e of m?.events ?? []) events.push(`  ${b.name} saw car ${slot}: ${e}`);
    });
    for (const e of b.snapLog) events.push(`  ${b.name} run-clock snap: ${e}`);
  }
  for (const b of bots) {
    b.view.forEach((m, slot) => {
      for (const e of m?.events ?? []) events.push(`  ${b.name} (playback) saw car ${slot}: ${e}`);
    });
  }
  const fmt = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const viewRows: string[][] = [[
    'viewer', 'slot', 'faults', 'statuses', 'frames', 'resid m', 'car', 'over', 'excl', 'stale s', 'delay ms',
    'near n', 'p50 m', 'p95 m', 'max m', 'n stale',
  ]];
  for (const b of bots) {
    if (b.viewFrames === 0) continue;
    const w = b.worstView();
    const nm = b.nearMiss;
    viewRows.push([
      b.name, String(b.slot), b.faults ? 'yes' : '-', b.statuses.join('>'), String(b.viewFrames),
      w.residual.toFixed(2) + (w.residual > VIEW_RESIDUAL_LIMIT ? ' !' : ''), w.car >= 0 ? String(w.car) : '-',
      String(w.overLimit), String(w.excluded), (w.staleMs / 1000).toFixed(1),
      Number.isFinite(b.delayMin) ? `${b.delayMin.toFixed(0)}-${b.delayMax.toFixed(0)}` : '-',
      String(nm.count), fmt(nm.quantile(0.5)), fmt(nm.quantile(0.95)) + (nm.quantile(0.95) > NEAR_MISS_P95_LIMIT ? ' !' : ''),
      fmt(nm.max), String(b.nearMissStale),
    ]);
  }
  const p3Rows: string[][] = [[
    'bot', 'statuses', 'denied', 'horns', 'head sent', 'head recv (by slot)', 'own states', 'restored', 'late stamps',
  ]];
  for (const b of bots) {
    p3Rows.push([
      b.name, b.statuses.join('>') || '-', b.denied.join(',') || '-', String(b.horns.length), String(b.headSent),
      b.headFrom.map((n, s) => (s === b.slot ? '-' : String(n))).join('/'), String(b.ownStates),
      b.restores.map((r) => `${r.fromLastSent.toFixed(1)} m${r.bySession ? ' (session)' : ''}`).join(',') || '-',
      b.backdated > 0 ? `${b.backdated} (${b.backdatedMs.toFixed(0)} ms) !` : '0',
    ]);
  }
  const p4Rows: string[][] = [[
    'bot', 'own crash (dv, detected/sent by)', 'own hits (sent by)', 'crash events (car)', 'claim events (id by)', 'dropped',
    'results',
  ]];
  let anyP4 = false;
  for (const b of bots) {
    const crash = b.ownCrashes.map((c) => `run ${c.runId}: ${Number.isFinite(c.dv) ? `${c.dv.toFixed(1)} m/s` : '-'} `
      + `${c.detectedBy}/${c.sentBy ?? 'unsent'}`).join(', ');
    const hits = b.ownHits.map((h) => `${h.id}(${h.sentBy ?? '-'})`).join(',');
    const claimsOthers = b.claimEvents.filter((c) => c.by !== b.slot);
    anyP4 ||= crash !== '' || hits !== '' || b.crashEvents.length > 0 || b.claimEvents.length > 0 || b.results !== null;
    p4Rows.push([
      b.name, crash || '-', hits || '-', b.crashEvents.map((e) => String(e.car)).join(',') || '-',
      b.claimEvents.map((c) => `${c.id} ${c.by}`).join(', ') || '-',
      claimsOthers.length > 0 ? `${claimsOthers.filter((c) => Number.isFinite(c.droppedAt)).length}/${claimsOthers.length}` : '-',
      b.results ? `${b.results.rows.length} rows` : '-',
    ]);
  }
  return [
    table(rows),
    '',
    ...(anyP4 ? ['crashes, claims and results (Phase 4):', table(p4Rows), ''] : []),
    ...(viewRows.length > 1 ? [
      `riders and spectators, playback timeline (residual limit ${VIEW_RESIDUAL_LIMIT} m; near miss = rider's view of the host car `
        + `vs the driver's own pose at the same run time, p95 limit ${NEAR_MISS_P95_LIMIT} m):`,
      table(viewRows),
      '',
    ] : []),
    table(p3Rows),
    '',
    ...(events.length > 0 ? ['over the limit (first 5 per car):', ...events, ''] : []),
    matrix('resid m', (m) => m.maxResidual.toFixed(2)),
    '',
    matrix('raw jump m', (m) => m.maxJump.toFixed(2)),
    '',
    matrix('stale s', (m) => (m.staleMs / 1000).toFixed(1)),
    '',
    matrix('frames', (m) => String(m.frames)),
  ].join('\n');
}
