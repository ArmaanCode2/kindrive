// What each bot measures, and the report: the biggest frame-to-frame jump of every remote car's drawn
// pose (sampled at 60 Hz), the residual after taking out the car's own motion, stale time, traffic,
// reconnects and errors. Pure, so it is unit-tested without a network.
import { MAX_PLAYERS } from '../src/net/protocol';

/** The part of a RemotePose the meter reads. */
export interface PoseLike {
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  stale: boolean;
}

/** One remote car as seen by one bot. */
export class JumpMeter {
  /** Frames with a pose. */
  frames = 0;
  /** Largest displacement between two consecutive frames, m. */
  maxJump = 0;
  /** Largest displacement not explained by the car's own velocity (|dp - v dt|), m. */
  maxResidual = 0;
  /** Frames whose jump exceeded the limit. */
  overLimit = 0;
  /** Time the pose was flagged stale (only while counting was asked for), ms. */
  staleMs = 0;
  /** Run and run time of the largest jump. */
  worstRunId = -1;
  worstRunMs = 0;
  private has = false;
  private px = 0; private py = 0; private pz = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private runMs = 0;

  constructor(readonly limit = 1) {}

  /**
   * One drawn frame at run time `runMs`. `countStale` is false while the remote player is
   * disconnected (staleness is then expected, not a network fault).
   */
  observe(p: PoseLike, runMs: number, runId: number, countStale: boolean): void {
    this.frames++;
    if (this.has) {
      const dt = (runMs - this.runMs) / 1000;
      const dx = p.px - this.px, dy = p.py - this.py, dz = p.pz - this.pz;
      const jump = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const ex = dx - 0.5 * (p.vx + this.vx) * dt;
      const ey = dy - 0.5 * (p.vy + this.vy) * dt;
      const ez = dz - 0.5 * (p.vz + this.vz) * dt;
      const residual = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (jump > this.maxJump) {
        this.maxJump = jump;
        this.worstRunId = runId;
        this.worstRunMs = runMs;
      }
      if (residual > this.maxResidual) this.maxResidual = residual;
      if (jump > this.limit) this.overLimit++;
      if (p.stale && countStale) this.staleMs += runMs - this.runMs;
    }
    this.has = true;
    this.px = p.px; this.py = p.py; this.pz = p.pz;
    this.vx = p.vx; this.vy = p.vy; this.vz = p.vz;
    this.runMs = runMs;
  }

  /** The next frame starts afresh (new run, tracker reset, car hidden, own clock snapped). */
  break(): void {
    this.has = false;
  }
}

/** Everything one bot records. */
export class BotMetrics {
  /** Own slot (-1 until welcomed). */
  slot = -1;
  /** Meters for remote cars by slot (created on the first sample from that slot). */
  readonly remote: (JumpMeter | null)[] = new Array<JumpMeter | null>(MAX_PLAYERS).fill(null);
  steps = 0;
  sent = 0;
  received = 0;
  /** Car states dropped: from the previous run (after a restart), bad player id, or while not in a run. */
  dropped = 0;
  /** Automatic reconnects by the connection layer. */
  reconnects = 0;
  /** Deliberate rejoins (a new connection with the same clientId). */
  rejoins = 0;
  /** Contacts with traffic cars (own car). */
  trafficHits = 0;
  /** Times the run clock snapped (drift over 0.25 s) instead of slewing. */
  clockSnaps = 0;
  /** Simulated time skipped because the bot fell behind the wall clock, ms. */
  lagMs = 0;
  readonly errors: string[] = [];
  /** Every run this bot started (restartRun), in order. */
  readonly runs: { runId: number; seed: number }[] = [];

  constructor(readonly name: string, readonly faults: boolean, readonly jumpLimit = 1) {}

  meter(slot: number): JumpMeter {
    return this.remote[slot] ?? (this.remote[slot] = new JumpMeter(this.jumpLimit));
  }
}

export interface FailureOptions {
  /** Largest allowed frame-to-frame jump of a remote car, m. */
  jumpLimit: number;
  /** Every bot must have drawn every other bot's car for at least this many frames. */
  minFrames: number;
}

/** Everything that makes the scenario fail, one line each. Empty when clean. */
export function findFailures(bots: readonly BotMetrics[], opts: FailureOptions): string[] {
  const out: string[] = [];
  for (const b of bots) {
    for (const e of b.errors) out.push(`${b.name}: error ${e}`);
    for (const other of bots) {
      if (other === b || other.slot < 0) continue;
      const m = b.remote[other.slot];
      if (m && m.maxJump > opts.jumpLimit) {
        out.push(`${b.name} saw car ${other.slot} (${other.name}) jump ${m.maxJump.toFixed(2)} m between frames `
          + `(run ${m.worstRunId} at ${(m.worstRunMs / 1000).toFixed(3)} s; ${m.overLimit} frames over ${opts.jumpLimit} m)`);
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
    'bot', 'slot', 'faults', 'steps', 'sent', 'recv', 'dropped', 'max jump m', 'car', 'max resid m', 'stale s',
    'reconn', 'rejoin', 'runs', 'hits', 'snaps', 'lag ms', 'errors',
  ]];
  for (const b of bots) {
    let worst = 0, worstCar = -1, resid = 0, stale = 0;
    b.remote.forEach((m, slot) => {
      if (!m) return;
      if (m.maxJump > worst) { worst = m.maxJump; worstCar = slot; }
      resid = Math.max(resid, m.maxResidual);
      stale += m.staleMs;
    });
    rows.push([
      b.name, String(b.slot), b.faults ? 'yes' : '-', String(b.steps), String(b.sent), String(b.received), String(b.dropped),
      worst.toFixed(2) + (worst > jumpLimit ? ' !' : ''), worstCar >= 0 ? String(worstCar) : '-', resid.toFixed(2),
      (stale / 1000).toFixed(1), String(b.reconnects), String(b.rejoins), b.runs.map((r) => r.runId).join(','),
      String(b.trafficHits), String(b.clockSnaps), b.lagMs.toFixed(0), String(b.errors.length),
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
  return [
    table(rows),
    '',
    matrix('max jump m', (m) => m.maxJump.toFixed(2)),
    '',
    matrix('stale s', (m) => (m.staleMs / 1000).toFixed(1)),
    '',
    matrix('frames', (m) => String(m.frames)),
  ].join('\n');
}
