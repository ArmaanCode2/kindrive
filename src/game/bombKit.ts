// Pass the Bomb: all that is seen, read, heard and felt of the bomb, in one file that loads with the mode. The game tells it once a
// picture where the cars are; the time of the bomb is that of the picture (bombShow.ts), so that nothing of it gets out of step.
import * as THREE from 'three';
import { MAX_PLAYERS } from '../net/protocol';
import { BombScene } from '../render/bombScene';
import type { Glows } from '../render/glows';
import type { Puffs } from '../render/puffs';
import type { Sparks } from '../render/sparks';
import { BombHeard, heardFrom } from '../sound/bombHeard';
import type { SoundSystem } from '../sound/soundSystem';
import { BombView } from '../ui/bombView';
import type { Road } from '../world/road';
import type { BombState } from './bomb';
import { BombNews, type BombSeen, type BombStage } from './bombNews';
import { BombShow } from './bombShow';

export interface BombHost extends BombStage {
  jolt(strong: number, ms: number): void;
  name(slot: number): string;
  far(metres: number): string;
}
export interface BombWorld { scene: THREE.Scene; road: Road; paint: THREE.Material; glows: Glows; puffs: Puffs; sparks: Sparks; layers: number }

export class BombKit {
  /** There is such a run on the picture. */
  on = false;
  readonly show = new BombShow();
  readonly scene: BombScene;
  readonly seen: BombSeen;
  /** Per slot, filled by the game: where the car is, world coordinates (NaN: not on the road). */
  readonly x = new Float64Array(MAX_PLAYERS);
  readonly z = new Float64Array(MAX_PLAYERS);
  private readonly view: BombView;
  private readonly news: BombNews;
  private readonly heard: BombHeard;
  private readonly ear = new THREE.Vector3(Number.NaN, 0, 0);
  private runId = -1;

  constructor(w: BombWorld, parent: HTMLElement, sound: SoundSystem, host: BombHost) {
    this.scene = new BombScene(w.scene, w.road, w.paint, w.glows, w.puffs, w.sparks, w.layers);
    this.view = new BombView(parent);
    this.news = new BombNews(host);
    this.heard = new BombHeard(sound, (strong, ms) => host.jolt(strong, ms));
    this.seen = { b: null, runId: -1, t: Number.NaN, now: 0, you: -1, me: -1, part: 'watcher', still: 0, down: 0, away: 0, x: this.x, z: this.z, leapTo: -1, key: 'R', name: (slot) => host.name(slot), far: (metres) => host.far(metres) };
    sound.wantBomb();
  }

  /** The bomb of this picture: run time `t`. */
  at(b: Readonly<BombState>, runId: number, t: number): void {
    if (runId !== this.runId) { this.off(); this.runId = runId; } // (the first bomb of two runs may come at the same moment)
    this.on = true;
    const s = this.seen;
    s.b = b; s.runId = runId; s.t = t;
    this.show.at(b, t);
  }

  /** Words, edges and the name over the bomb car. `place` says where a car is in the picture (false: nowhere). */
  tell(cam: THREE.Camera, calm: boolean, place: (slot: number, out: THREE.Vector3) => boolean): void {
    const { show, ear } = this;
    this.news.frame(this.seen);
    const there = place(show.holder, ear);
    this.view.show(this.news.sign, show, calm, there ? cam : null, ear.x, ear.y + 2.6, ear.z);
    if (!there && !place(heardFrom(show), ear)) ear.x = Number.NaN;
  }

  /** Right before the sound of this picture. `seat`: the car we drive or ride in (-1: we only watch). */
  hear(you: number, seat: number): void {
    if (this.on) this.heard.frame(this.show, this.runId, you, seat, this.ear.x, this.ear.y, this.ear.z);
  }

  /** The run is over, or another one begins. */
  off(): void {
    if (!this.on) return;
    this.on = false;
    this.runId = -1;
    this.show.clear();
    this.scene.clear();
    this.seen.b = null;
    this.news.frame(this.seen);
    this.view.clear();
  }
}
