// What happens to you after a hard crash (P4, plan 5.5), as a pure state machine on local time:
//   ragdoll:  the camera follows your own ragdoll;
//   menu:     multiplayer, CRASH_MENU_DELAY_MS later (or earlier with Esc): the run menu offers a free seat
//             or spectating; the ragdoll stays on screen behind it;
//   watching: you picked something or closed the menu: the normal viewer camera takes over;
//   results:  solo, RESULTS_DELAY_MS after the crash: your result and "Press R to restart".
// Started by your own crash (solo or driving) or, for a rider, when the playback time reaches the crash of
// the car you sit in. The game resets it on restart and on every new run. No allocation after construction.
import { CRASH_MENU_DELAY_MS, PASSENGER_SEATS, RESULTS_DELAY_MS } from '../net/protocol';
import type { RagdollState } from './crashPorts';

export type CrashSource = 'solo' | 'drive' | 'ride';
export type CrashPhase = 'none' | 'ragdoll' | 'menu' | 'watching' | 'results';
/** What a frame's update asks the game to do. */
export type CrashFlowEvent = 'none' | 'openMenu' | 'showResults';

/** Reads the active ragdolls (the simulation snapshot through CrashSim). */
export interface RagdollList {
  ragdollCount(): number;
  ragdoll(i: number): Pick<RagdollState, 'id' | 'seat'>;
}

const MAX_IDS = PASSENGER_SEATS + 1;
/** Menu and result wait this much longer while the body has not come to rest. */
const LONGER = 2.2;

export class CrashFlow {
  phase: CrashPhase = 'none';
  source: CrashSource | null = null;
  /** Run time of the crash, ms. */
  runMs = Number.NaN;
  /** Your seat in the crashed car (0 = driver). */
  seat = -1;
  /** The crashed car (its driver's slot): the view stays there while the camera is on your ragdoll. */
  car = -1;
  /** Your ragdoll's id once it is known (-1: not spawned, not listed yet, or recycled). */
  ragdollId = -1;
  /** Local time the crash started for you, ms. */
  private startedAt = Number.NaN;
  /** Ids the crash spawned (any order, possibly fewer than the occupants). */
  private readonly ids: number[] = new Array<number>(MAX_IDS).fill(-1);
  private idCount = 0;
  /** You had crashed before this one started (and were watching again); from what. */
  private crashedBefore: CrashSource | null = null;

  /** You crashed (until restart or the next run): you don't drive again this run. */
  get crashed(): boolean {
    return this.phase !== 'none';
  }

  /** The camera belongs to your ragdoll. */
  get cameraOnRagdoll(): boolean {
    return this.phase === 'ragdoll' || this.phase === 'menu' || this.phase === 'results';
  }

  /**
   * Start the flow. `ids`: what ejectOccupants returned. Ignored while it runs; once you are watching
   * again (after a crash you took a seat), a crash of the car you ride in starts it over: camera on your
   * new ragdoll, then the menu. You stay crashed for the run either way.
   */
  start(source: CrashSource, nowMs: number, seat: number, ids: readonly number[], runMs: number, car = -1): void {
    if (this.phase !== 'none' && !(this.phase === 'watching' && source === 'ride')) return;
    this.crashedBefore = this.phase === 'watching' ? this.source : null;
    this.phase = 'ragdoll';
    this.source = source;
    this.startedAt = nowMs;
    this.seat = seat;
    this.car = car;
    this.runMs = runMs;
    this.ragdollId = -1;
    this.idCount = Math.min(ids.length, MAX_IDS);
    for (let i = 0; i < this.idCount; i++) this.ids[i] = ids[i];
  }

  /** Solo is paused: the time until the result does not run. */
  postpone(ms: number): void {
    this.startedAt += ms;
  }

  /**
   * Once a frame. `runActive`: the run is still going (a crash that ended the run gets no menu: the results
   * follow instead). `comesBack`: the car is on the road again in a moment, so no menu either. `moving`: your body still rolls; menu and result wait for it, up to twice their time. Returns what to
   * do now; each event fires once.
   */
  update(nowMs: number, runActive: boolean, moving = false, comesBack = false): CrashFlowEvent {
    if (this.phase !== 'ragdoll' || (comesBack && (runActive || this.source === 'solo'))) return 'none';
    const elapsed = (nowMs - this.startedAt) / (moving ? LONGER : 1);
    if (this.source === 'solo') {
      if (elapsed < RESULTS_DELAY_MS) return 'none';
      this.phase = 'results';
      return 'showResults';
    }
    if (elapsed < CRASH_MENU_DELAY_MS) return 'none';
    this.phase = 'menu';
    return runActive ? 'openMenu' : 'none';
  }

  /** The run menu opened (Esc before the timer, or the timed open). */
  menuOpened(): void {
    if (this.phase === 'ragdoll') this.phase = 'menu';
  }

  /** You closed the menu or picked a seat or spectating: back to the normal camera. */
  leaveCamera(): void {
    if (this.phase === 'ragdoll' || this.phase === 'menu') this.phase = 'watching';
  }

  /**
   * Find your ragdoll among the ids this crash spawned, by seat (ejectOccupants may return fewer ids than
   * occupants, so array positions say nothing). Returns the id, or -1 while it isn't listed.
   */
  resolveRagdoll(list: RagdollList): number {
    if (this.phase === 'none') return -1;
    const n = list.ragdollCount();
    if (this.ragdollId >= 0) {
      for (let i = 0; i < n; i++) if (list.ragdoll(i).id === this.ragdollId) return this.ragdollId;
      this.ragdollId = -1; // recycled or released
      return -1;
    }
    for (let i = 0; i < n; i++) {
      const r = list.ragdoll(i);
      if (r.seat !== this.seat || !this.spawnedHere(r.id)) continue;
      this.ragdollId = r.id;
      return r.id;
    }
    return -1;
  }

  /** The crash this started from is taken back (P5): back to how things were before it. */
  cancel(): void {
    const before = this.crashedBefore;
    this.reset();
    if (before === null) return;
    this.phase = 'watching';
    this.source = before;
  }

  reset(): void {
    this.crashedBefore = null;
    this.phase = 'none';
    this.source = null;
    this.runMs = Number.NaN;
    this.seat = -1;
    this.car = -1;
    this.ragdollId = -1;
    this.startedAt = Number.NaN;
    this.idCount = 0;
  }

  private spawnedHere(id: number): boolean {
    for (let i = 0; i < this.idCount; i++) if (this.ids[i] === id) return true;
    return false;
  }
}
