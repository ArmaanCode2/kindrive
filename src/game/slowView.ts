// What the picture showed in the last second of the world, kept to be shown again slowly (finishShow.ts): our own car or the one we
// ride in, its wheels and engine, and the friends' cars. The traffic is not kept: it follows from the time (conveyor.ts).
// Places are in world coordinates, so the floating origin may move meanwhile. Nothing is allocated after construction.
import { MAX_PLAYERS } from '../net/protocol';
import type { RemotePose } from '../net/contracts';
import type { WheelState } from './snapshot';

/** Rows kept, and how close together, s: more than a second at 60 rows a second. */
const ROWS = 110, APART = 1 / 72;
const OWN = 1, WHEELS = 15, FRIENDS = WHEELS + 4 * 6, FRIEND = 14, STRIDE = FRIENDS + MAX_PLAYERS * FRIEND;
const VISIBLE = 0, FLAGS = 12, FADED = 13;
const noPose = (): RemotePose => ({ px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, steer: 0, flags: 0, stale: false });

export interface OwnView {
  px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  speed: number; steer: number; gear: number; rpm: number;
}
export interface FriendView { visible: boolean; faded: boolean; pose: RemotePose }

export class SlowView {
  /** What `show` found: written anew by each call. */
  readonly own: OwnView = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, gear: 1, rpm: 0 };
  readonly wheels: WheelState[] = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));
  readonly friends: FriendView[] = Array.from({ length: MAX_PLAYERS }, () => ({ visible: false, faded: false, pose: noPose() }));
  private readonly rows = new Float64Array(ROWS * STRIDE);
  private count = 0;
  private next = 0;

  clear(): void { this.count = this.next = 0; }

  /** Run time of the oldest and the newest row, s (NaN: none). */
  get from(): number { return this.count === 0 ? Number.NaN : this.rows[this.row(0)]; }
  get to(): number { return this.count === 0 ? Number.NaN : this.rows[this.row(this.count - 1)]; }
  private row(i: number): number { return ((this.next - this.count + i + ROWS) % ROWS) * STRIDE; }

  /**
   * What this picture shows, at run time `t`, s. Rows closer together than needed are left out, and the oldest go when it is full.
   * `own` in world coordinates; `wheels` null: nobody knows them (we ride along).
   */
  keep(t: number, own: Readonly<OwnView>, wheels: readonly Readonly<WheelState>[] | null, friends: readonly Readonly<FriendView>[]): void {
    if (!Number.isFinite(t)) return;
    if (this.count > 0) {
      const last = this.to;
      if (t < last) this.clear(); // the clock was set back: what was kept is of no use
      else if (t - last < APART) return;
    }
    const r = this.rows, at = this.next * STRIDE;
    this.next = (this.next + 1) % ROWS;
    this.count = Math.min(ROWS, this.count + 1);
    r[at] = t;
    let i = at + OWN;
    r[i++] = own.px; r[i++] = own.py; r[i++] = own.pz; r[i++] = own.qx; r[i++] = own.qy; r[i++] = own.qz; r[i++] = own.qw;
    r[i++] = own.vx; r[i++] = own.vy; r[i++] = own.vz; r[i++] = own.speed; r[i++] = own.steer; r[i++] = own.gear; r[i++] = own.rpm;
    for (let k = 0; k < 4; k++) {
      const w = wheels ? wheels[k] : this.wheels[k];
      r[i++] = w.x; r[i++] = w.y; r[i++] = w.z; r[i++] = w.spin; r[i++] = w.steer; r[i++] = w.slide;
    }
    for (let s = 0; s < MAX_PLAYERS; s++) {
      const f = friends[s], p = f.pose; i = at + FRIENDS + s * FRIEND;
      r[i + VISIBLE] = f.visible ? 1 : 0;
      r[i + 1] = p.px; r[i + 2] = p.py; r[i + 3] = p.pz; r[i + 4] = p.qx; r[i + 5] = p.qy; r[i + 6] = p.qz; r[i + 7] = p.qw;
      r[i + 8] = p.vx; r[i + 9] = p.vy; r[i + 10] = p.vz; r[i + 11] = p.steer; r[i + FLAGS] = p.flags; r[i + FADED] = f.faded ? 1 : 0;
    }
  }

  /** The world at run time `t` into `own`, `wheels` and `friends`: between two rows, or the first or last one. False: nothing is kept. */
  show(t: number): boolean {
    if (this.count === 0) return false;
    let k = 0;
    while (k < this.count - 2 && this.rows[this.row(k + 1)] <= t) k++;
    const r = this.rows, a = this.row(k), b = this.row(Math.min(this.count - 1, k + 1)), gap = r[b] - r[a], f = gap > 0 ? Math.min(1, Math.max(0, (t - r[a]) / gap)) : 0;
    const o = this.own;
    o.px = this.mix(a + 1, b + 1, f); o.py = this.mix(a + 2, b + 2, f); o.pz = this.mix(a + 3, b + 3, f);
    o.vx = this.mix(a + 8, b + 8, f); o.vy = this.mix(a + 9, b + 9, f); o.vz = this.mix(a + 10, b + 10, f);
    o.speed = this.mix(a + 11, b + 11, f); o.steer = this.mix(a + 12, b + 12, f); o.gear = r[a + 13]; o.rpm = this.mix(a + 14, b + 14, f);
    this.turn(a + 4, b + 4, f, o);
    for (let w = 0; w < 4; w++) {
      const i = a + WHEELS + w * 6, j = b + WHEELS + w * 6, out = this.wheels[w];
      out.x = this.mix(i, j, f); out.y = this.mix(i + 1, j + 1, f); out.z = this.mix(i + 2, j + 2, f);
      out.spin = this.mix(i + 3, j + 3, f); out.steer = this.mix(i + 4, j + 4, f); out.slide = this.mix(i + 5, j + 5, f);
    }
    for (let s = 0; s < MAX_PLAYERS; s++) {
      const i = a + FRIENDS + s * FRIEND, j = b + FRIENDS + s * FRIEND, out = this.friends[s], p = out.pose;
      out.visible = r[i + VISIBLE] === 1;
      if (!out.visible) continue;
      out.faded = r[i + FADED] === 1;
      const g = r[j + VISIBLE] === 1 ? f : 0; // (gone in the next row: it stays where it was)
      p.px = this.mix(i + 1, j + 1, g); p.py = this.mix(i + 2, j + 2, g); p.pz = this.mix(i + 3, j + 3, g);
      p.vx = this.mix(i + 8, j + 8, g); p.vy = this.mix(i + 9, j + 9, g); p.vz = this.mix(i + 10, j + 10, g); p.steer = this.mix(i + 11, j + 11, g);
      p.flags = r[i + FLAGS]; p.stale = false;
      this.turn(i + 4, j + 4, g, p);
    }
    return true;
  }

  private mix(a: number, b: number, f: number): number { return this.rows[a] + (this.rows[b] - this.rows[a]) * f; }

  /** Between two rotations a few hundredths of a second apart: a straight line, the short way, made one long. */
  private turn(a: number, b: number, f: number, out: { qx: number; qy: number; qz: number; qw: number }): void {
    const r = this.rows, s = r[a] * r[b] + r[a + 1] * r[b + 1] + r[a + 2] * r[b + 2] + r[a + 3] * r[b + 3] < 0 ? -1 : 1;
    const x = r[a] + (s * r[b] - r[a]) * f, y = r[a + 1] + (s * r[b + 1] - r[a + 1]) * f, z = r[a + 2] + (s * r[b + 2] - r[a + 2]) * f, w = r[a + 3] + (s * r[b + 3] - r[a + 3]) * f, l = Math.hypot(x, y, z, w) || 1;
    out.qx = x / l; out.qy = y / l; out.qz = z / l; out.qw = w / l;
  }
}
