// The passenger/spectator timeline of one bot, run the way the game runs it (plan section 5.9;
// PlaybackClock and InterpolatedCarTracker in src/net/contracts.ts, and workstream B's notes): every
// accepted car-state record (not a late one from the previous run) is reported to the playback clock
// (observe) and pushed into that car's interpolating tracker; once per frame, the countdown included,
// the clock advances and every shown car is sampled at the playback run time (at least 0). A new run
// resets the clock and every tracker.
//
// The factories come from BotDeps: src/net in a real run, test stand-ins on the fake room. A factory
// that throws (workstream B's placeholders until B is merged) is recorded once in `error` and the view
// stays empty, so the scenario reports one clear failure instead of an exception per frame.
//
// It also notes long silences in each car's samples (a hidden or dropped player): the bot leaves those
// stretches of the playback timeline out of the jump metric, as it does on the present-time timeline.
// Allocation-free per sample and per frame.
import { acceptSample } from '../src/game/carState';
import type { CarStateRecord, InterpolatedCarTracker, PlaybackClock, RemotePose } from '../src/net/contracts';
import { MAX_PLAYERS } from '../src/net/protocol';

export interface PlaybackDeps {
  createPlaybackClock(): PlaybackClock;
  createInterpolatedTracker(): InterpolatedCarTracker;
}

const newPose = (): RemotePose => ({
  px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false,
});

export class PlaybackView {
  /** Run being watched (-1: none). */
  runId = -1;
  /** Playback run time of the latest frame, ms (NaN before the first). */
  playbackMs = Number.NaN;
  /** Set once a factory or the clock failed; the view is then empty for good. */
  error: string | null = null;
  /** Pose of each car this frame (valid where `drawn`). */
  readonly poses: RemotePose[] = Array.from({ length: MAX_PLAYERS }, newPose);
  readonly drawn: boolean[] = new Array<boolean>(MAX_PLAYERS).fill(false);
  /** Per car: run time of its newest sample, and the last silence longer than gapMs in its samples. */
  readonly newestMs: number[] = new Array<number>(MAX_PLAYERS).fill(-Infinity);
  readonly gapFrom: number[] = new Array<number>(MAX_PLAYERS).fill(Number.NaN);
  readonly gapTo: number[] = new Array<number>(MAX_PLAYERS).fill(Number.NaN);
  /** Samples pushed this run. */
  pushed = 0;
  private clock: PlaybackClock | null = null;
  private readonly trackers: (InterpolatedCarTracker | null)[] = new Array<InterpolatedCarTracker | null>(MAX_PLAYERS).fill(null);

  constructor(private readonly deps: PlaybackDeps, private readonly gapMs: number) {}

  /** Current playback delay of the clock, ms (NaN without a clock). */
  get delayMs(): number {
    return this.clock ? this.clock.delayMs : Number.NaN;
  }

  /** Watch run `runId` (a no-op if already watching it). False when the view cannot run (see `error`). */
  begin(runId: number): boolean {
    if (this.error) return false;
    if (runId === this.runId && this.clock) return true;
    this.runId = runId;
    this.playbackMs = Number.NaN;
    this.pushed = 0;
    try {
      if (!this.clock) this.clock = this.deps.createPlaybackClock();
      this.clock.reset();
    } catch (e) {
      this.fail('createPlaybackClock', e);
      return false;
    }
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.trackers[i]?.reset();
      this.drawn[i] = false;
      this.newestMs[i] = -Infinity;
      this.gapFrom[i] = Number.NaN;
      this.gapTo[i] = Number.NaN;
    }
    return true;
  }

  /** One received car state, at present run time `presentRunMs` (the session clock). */
  push(rec: CarStateRecord, presentRunMs: number): void {
    const clock = this.clock;
    const id = rec.playerId;
    if (!clock || this.error || this.runId < 0 || id < 0 || id >= MAX_PLAYERS) return;
    if (!acceptSample(rec.runMs, presentRunMs)) return; // a late frame from the previous run
    let tracker = this.trackers[id];
    if (!tracker) {
      try {
        tracker = this.trackers[id] = this.deps.createInterpolatedTracker();
      } catch (e) {
        this.fail('createInterpolatedCarTracker', e);
        return;
      }
    }
    const newest = this.newestMs[id];
    if (Number.isFinite(newest) && rec.runMs - newest > this.gapMs) {
      this.gapFrom[id] = newest;
      this.gapTo[id] = rec.runMs;
    }
    if (rec.runMs > newest) this.newestMs[id] = rec.runMs;
    tracker.push(rec);
    this.pushed++;
    clock.observe(rec.runMs, presentRunMs); // every record, as workstream B's clock expects
  }

  /**
   * Advance one frame (every frame, the countdown included) and sample every car with `show[slot]` set
   * at the playback time (at least 0). Returns the playback run time (ms).
   */
  frame(presentRunMs: number, frameMs: number, show: readonly boolean[]): number {
    const clock = this.clock;
    if (!clock || this.error) return Number.NaN;
    const playback = clock.advance(presentRunMs, frameMs);
    this.playbackMs = playback;
    const t = Math.max(0, playback);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const tracker = this.trackers[i];
      this.drawn[i] = show[i] && tracker !== null && tracker.sample(t, this.poses[i]);
    }
    return playback;
  }

  /** Is run time `t` inside car `slot`'s last long silence (after its last sample before it, up to the first after)? */
  inGap(slot: number, t: number): boolean {
    return t > this.gapFrom[slot] && t <= this.gapTo[slot];
  }

  private fail(where: string, e: unknown): void {
    this.error = `${where}: ${(e as Error)?.message ?? String(e)}`;
    this.clock = null;
  }
}
