// What each bot measures, and the report. For every remote car, each drawn frame: the raw
// frame-to-frame displacement of its pose, and the residual (that displacement minus the car's own
// motion v*dt, dt = the viewer's frame interval), which is what the 1 m limit applies to: a car at its
// 57 m/s top speed moves 0.95 m per 60 Hz frame on its own, and 3.8 m per 15 fps frame, so only the
// residual is a "jump". A jump of the viewer's own run clock counts as one too.
// Also stale time, clock snaps, resume behaviour, traffic, reconnects and errors. Pure.
import { MAX_PLAYERS } from '../src/net/protocol';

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

  constructor(readonly name: string, readonly faults: boolean, readonly jumpLimit = 1) {}

  meter(slot: number): JumpMeter {
    return this.remote[slot] ?? (this.remote[slot] = new JumpMeter(this.jumpLimit));
  }
}

export interface FailureOptions {
  /** Largest allowed residual jump of a remote car between frames, m. */
  jumpLimit: number;
  /** Every bot must have drawn every other bot's car for at least this many frames. */
  minFrames: number;
}

/** Errors, residual jumps over the limit and pairs that saw too few frames, one line each. */
export function findFailures(bots: readonly BotMetrics[], opts: FailureOptions): string[] {
  const out: string[] = [];
  for (const b of bots) {
    for (const e of b.errors) out.push(`${b.name}: error ${e}`);
    for (const other of bots) {
      if (other === b || other.slot < 0) continue;
      const m = b.remote[other.slot];
      if (m && m.maxResidual > opts.jumpLimit) {
        out.push(`${b.name} saw car ${other.slot} (${other.name}) jump ${m.maxResidual.toFixed(2)} m beyond its own motion `
          + `(run ${m.worstRunId} at ${(m.worstRunMs / 1000).toFixed(3)} s; ${m.overLimit} frames over ${opts.jumpLimit} m; `
          + `largest raw frame-to-frame move ${m.maxJump.toFixed(2)} m)`);
      }
      const frames = m?.frames ?? 0;
      if (frames < opts.minFrames) {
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
  return [
    table(rows),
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
