// How a wreck really moves on, for the screens that don't simulate it. The others draw a crashed car, or a traffic car
// somebody hit, with a formula from its first moment (render/ghostWreck.ts); every crash slides a little differently. So
// the player whose simulation has the wreck works out what the others see now, and when that is too far from the truth
// tells them where it is and how it moves (`wreck`, through the room). A handful of messages for a crash, none for one the
// formula gets right. No allocation after construction.
import { MAX_WRECK_NOTES, WRECK_NOTES_FOR_MS, type BodyState } from '../net/protocol';
import { PLAYER_REST_HEIGHT, trafficRestHeight } from '../render/ghostWreck';
import { copyBodyState, newBodyState } from './runEvents';
import type { WreckModel } from './wrecks';

/** Looked at this often; told at most this often, when this far off (metres, and share of a turn's cosine). */
const LOOK_MS = 66;
const GAP_MS = 250;
const OFF_M = 0.6;
const OFF_TURN = Math.cos((12 / 2) * (Math.PI / 180));
/** Once it lies still, it is put right down to this. */
const REST_OFF_M = 0.15;
const REST_OFF_TURN = Math.cos((4 / 2) * (Math.PI / 180));
/** Moved less than this between two looks: it lies still. */
const STILL_M = 0.003;
/** So many notes are kept for where it comes to rest: traffic may push it on, and it rests again. */
const KEPT = 4;
/** Our own car and the traffic cars we hit that are followed at the same time. */
const FOLLOWED = 24;

/** The simulation that has the wrecks. `id`: traffic car, -1 our own. False: it is not there (any more). */
export interface WreckSource {
  wreckPose(id: number, out: BodyState): boolean;
  wreckMotion(id: number, out: BodyState): void;
}

interface Followed { id: number; model: number; firstMs: number; toldMs: number; lookedMs: number; notes: number; still: boolean; state: BodyState; x: number; z: number }

export class WreckNotes {
  private readonly all: Followed[] = Array.from({ length: FOLLOWED }, () => ({ id: 0, model: 0, firstMs: 0, toldMs: 0, lookedMs: 0, notes: 0, still: false, state: newBodyState(), x: 0, z: 0 }));
  private n = 0;
  private readonly real = newBodyState();
  private readonly drawn = newBodyState();

  /** A wreck of ours that the others draw from `state` at `runMs` on. `model`: traffic model, -1 our own car. */
  follow(id: number, model: number, runMs: number, state: BodyState): void {
    if (this.n >= FOLLOWED) return;
    const w = this.all[this.n++];
    w.id = id; w.model = model; w.firstMs = w.toldMs = w.lookedMs = runMs; w.notes = 0; w.still = false;
    copyBodyState(state, w.state);
    w.x = Number.NaN; w.z = Number.NaN;
  }

  /** After a physics step at `runMs`. `send` returns false when it can't go out now (tried again at the next look). */
  look(runMs: number, sim: WreckSource, model: WreckModel, send: (id: number, runMs: number, state: BodyState) => boolean): void {
    for (let i = this.n - 1; i >= 0; i--) {
      const w = this.all[i], real = this.real;
      if (runMs - w.lookedMs < LOOK_MS) continue;
      w.lookedMs = runMs;
      if (runMs - w.firstMs > WRECK_NOTES_FOR_MS || w.notes >= MAX_WRECK_NOTES || !sim.wreckPose(w.id, real)) { this.drop(i); continue; }
      const still = Math.hypot(real.px - w.x, real.pz - w.z) < STILL_M;
      w.x = real.px; w.z = real.pz;
      // Told that it lies still, the others leave it there. It is watched all the same: a car may run into it and push it on.
      const d = w.still ? w.state : model(w.state, (runMs - w.toldMs) / 1000, w.model < 0 ? PLAYER_REST_HEIGHT : trafficRestHeight(w.model), this.drawn, w.model);
      const off = Math.hypot(d.px - real.px, d.py - real.py, d.pz - real.pz), turn = Math.abs(d.qx * real.qx + d.qy * real.qy + d.qz * real.qz + d.qw * real.qw);
      if (still ? off < REST_OFF_M && turn > REST_OFF_TURN : off < OFF_M && turn > OFF_TURN) continue;
      // The last ones are kept for where it comes to rest.
      if ((w.notes > 0 && runMs - w.toldMs < GAP_MS) || (!still && w.notes >= MAX_WRECK_NOTES - KEPT)) continue;
      if (still) real.vx = real.vy = real.vz = real.wx = real.wy = real.wz = 0;
      else sim.wreckMotion(w.id, real);
      if (!send(w.id, runMs, real)) continue;
      w.notes++;
      w.toldMs = runMs;
      w.still = still;
      copyBodyState(real, w.state);
    }
  }

  /** That wreck is no more. */
  forget(id: number): void {
    for (let i = this.n - 1; i >= 0; i--) if (this.all[i].id === id) this.drop(i);
  }

  get following(): number { return this.n; }

  /** A new run. */
  reset(): void { this.n = 0; }

  private drop(i: number): void {
    const last = --this.n, w = this.all[i];
    this.all[i] = this.all[last];
    this.all[last] = w;
  }
}
