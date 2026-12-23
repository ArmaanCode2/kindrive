// Where a friend's car is drawn while one can bump into it (bumpCars.ts). Mostly at the smoothed place the tracker gives:
// steady, and a little behind. But a car one can touch must be seen where it is touched, so while there is a stand-in the
// drawn car is that body. The two are some decimetres apart, and changing from one to the other fades: what the picture
// was off at the change is worked off over STAND_IN_FADE_MS, whatever the two places do meanwhile, so nothing jumps.
//
// Only place and tilt change. Speed, steering and flags stay the tracker's: the brake lamps come from how the speed
// changes, and the stand-in's speed takes a step with every state that arrives.
import type { StandIn } from './bumpCars';

/** From the smoothed place to the stand-in, and back, takes so long, ms. */
export const STAND_IN_FADE_MS = 200;

/** What of a pose is drawn at another place (world coordinates). */
export interface Placed { px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }

export class StandInView {
  /** There was a picture; in it the stand-in; and how often that had been put there by then. */
  private drawn = false;
  private solid = false;
  private shows = -1;
  /** Last picture: how far from the smoothed place, and turned by how much (world axes). */
  private x = 0;
  private y = 0;
  private z = 0;
  private qx = 0;
  private qy = 0;
  private qz = 0;
  private qw = 1;
  /** What the picture was off at the last change, and when that was. */
  private offX = 0;
  private offY = 0;
  private offZ = 0;
  private rx = 0;
  private ry = 0;
  private rz = 0;
  private rw = 1;
  private since = Number.NEGATIVE_INFINITY;

  /** This car is not drawn now: when it is again, nothing fades. */
  forget(): void {
    this.drawn = false;
  }

  /**
   * `pose`: in, the smoothed place; out, the one to draw. `f`: the friend's stand-in (null: no bumping), `alpha`: how far
   * the picture is between the last two physics steps, `originZ`: the floating origin, `now`: local clock, ms.
   */
  place(pose: Placed, f: StandIn | null, alpha: number, originZ: number, now: number): void {
    const solid = f !== null && f.solid, shows = f === null ? -1 : f.shows;
    // Where it should be, from the smoothed place.
    let x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 1;
    if (solid) {
      const a = f.prev, b = f.curr, k = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -alpha : alpha, o = 1 - alpha;
      x = a.x + (b.x - a.x) * alpha - pose.px;
      y = a.y + (b.y - a.y) * alpha - pose.py;
      z = a.z + (b.z - a.z) * alpha + originZ - pose.pz;
      const sx = a.qx * o + b.qx * k, sy = a.qy * o + b.qy * k, sz = a.qz * o + b.qz * k, sw = a.qw * o + b.qw * k;
      // stand-in x inverse of the smoothed one
      const px = -pose.qx, py = -pose.qy, pz = -pose.qz, pw = pose.qw;
      qx = sw * px + sx * pw + sy * pz - sz * py;
      qy = sw * py - sx * pz + sy * pw + sz * px;
      qz = sw * pz + sx * py - sy * px + sz * pw;
      qw = sw * pw - sx * px - sy * py - sz * pz;
      const n = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1;
      qx /= n; qy /= n; qz /= n; qw /= n;
    }
    if (!this.drawn) this.since = Number.NEGATIVE_INFINITY;
    else if (solid !== this.solid || (solid && shows !== this.shows)) {
      this.offX = this.x - x; this.offY = this.y - y; this.offZ = this.z - z;
      // last picture's turn x inverse of the one it should have now
      const lx = this.qx, ly = this.qy, lz = this.qz, lw = this.qw;
      const rx = -lw * qx + lx * qw - ly * qz + lz * qy, ry = -lw * qy + lx * qz + ly * qw - lz * qx;
      const rz = -lw * qz - lx * qy + ly * qx + lz * qw, rw = lw * qw + lx * qx + ly * qy + lz * qz, s = rw < 0 ? -1 : 1;
      this.rx = s * rx; this.ry = s * ry; this.rz = s * rz; this.rw = s * rw;
      this.since = now;
    }
    this.drawn = true;
    this.solid = solid;
    this.shows = shows;
    const k = (now - this.since) / STAND_IN_FADE_MS, left = k >= 1 ? 0 : k <= 0 ? 1 : 1 - k * k * (3 - 2 * k);
    if (left > 0) {
      x += this.offX * left; y += this.offY * left; z += this.offZ * left;
      const ex = this.rx * left, ey = this.ry * left, ez = this.rz * left, ew = 1 + (this.rw - 1) * left;
      const tx = ew * qx + ex * qw + ey * qz - ez * qy, ty = ew * qy - ex * qz + ey * qw + ez * qx;
      const tz = ew * qz + ex * qy - ey * qx + ez * qw, tw = ew * qw - ex * qx - ey * qy - ez * qz;
      const n = Math.sqrt(tx * tx + ty * ty + tz * tz + tw * tw) || 1;
      qx = tx / n; qy = ty / n; qz = tz / n; qw = tw / n;
    }
    this.x = x; this.y = y; this.z = z;
    this.qx = qx; this.qy = qy; this.qz = qz; this.qw = qw;
    if (!solid && left === 0) return; // the smoothed place itself
    pose.px += x; pose.py += y; pose.pz += z;
    const px = pose.qx, py = pose.qy, pz = pose.qz, pw = pose.qw;
    pose.qx = qw * px + qx * pw + qy * pz - qz * py;
    pose.qy = qw * py - qx * pz + qy * pw + qz * px;
    pose.qz = qw * pz + qx * py - qy * px + qz * pw;
    pose.qw = qw * pw - qx * px - qy * py - qz * pz;
  }
}
