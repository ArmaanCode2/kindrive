// What the camera has in focus where nobody drives: the car on show in the menu and the lobby, and after a crash the body it follows. The picture blurs what lies
// before and behind that (depthOfField.ts). In a drive there is nothing out of focus, for whoever watches either: one has to see the traffic. No allocation per frame.
import * as THREE from 'three';

/** The largest circle a point far out of focus becomes, its radius as a share of the picture's height: behind the car on show, and after a crash, where one still wants to see what happened. */
const SHOW = 0.0125, CRASH = 0.0062;
/** It comes and goes in so long, s. */
const TAKES = 0.5;
/** On the way into the seat it is gone before this share of the way is left. */
const GONE_AT = 0.25;
/** The focus follows its subject this fast, 1/s: it goes over softly from the car to the body that is thrown out of it. */
const FOLLOWS = 7;
/** It is given up where a picture with it takes more than this share of the time there is for one, over about so many seconds. */
const HEAVY = 0.95, PATIENCE = 2;
/** Sharp before the first and behind the last corner of the car on show, m; and before and behind a body. */
const MARGIN = 0.25, BEFORE = 1.3, BEHIND = 4.5;

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** What the camera is told by the game in this picture. */
export interface Subject {
  /** 'car': the one on show, `row` metres of road behind it with friends' cars; 'body': after a crash; null: there is none. */
  kind: 'car' | 'body' | null;
  row: number;
  /** Where it is, how it stands, and half its size (of a car). */
  at: THREE.Vector3; turn: THREE.Quaternion; half: THREE.Vector3;
  /** Share of the way from the car on show into the driver's view that is still to come, 0..1; 0: there is no such way, the view was cut. */
  left: number;
}

export class Focus {
  /** How much of it there is, 0..1, before it is made soft at both ends. */
  private share = 0;
  /** Of the time there is for a picture, what the last ones with it took; and whether that was too much. */
  private strain = 0;
  private tooMuch = false;
  private size = SHOW;
  private near = 1;
  private far = 1;
  private readonly look = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();

  /** A picture with it took `ms` of the `time` there was. What is least missed goes first, before the resolution and the level of quality (governor.ts): on a card that cannot keep up all is sharp. */
  weigh(ms: number, time: number, dt: number): void {
    if (!(ms > 0)) return;
    this.strain += (Math.min(ms / time, 2) - this.strain) * (1 - Math.exp(-Math.min(dt, 0.1) / PATIENCE));
    if (this.strain > HEAVY) this.tooMuch = true;
  }
  /** Another quality: it is tried again. */
  retry(): void { this.strain = 0; this.tooMuch = false; }

  /** For the picture: the nearest and the farthest that is sharp, m along the view, and the largest circle (0: all is sharp). */
  update(camera: THREE.PerspectiveCamera, s: Subject, dt: number, out: THREE.Vector3): THREE.Vector3 {
    // (The first picture of a run comes late: all at once it would be a jump.)
    const step = Math.min(dt, 0.05) / TAKES;
    if (s.kind !== null) this.share = this.tooMuch ? Math.max(0, this.share - step) : Math.min(1, this.share + step);
    else this.share = Math.min(Math.max(0, this.share - step), Math.max(0, (s.left - GONE_AT) / (1 - GONE_AT)));
    if (this.share <= 0) { out.z = 0; return out; }
    if (s.kind !== null || s.left > 0) {
      this.look.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const far = this.to.subVectors(s.at, camera.position).dot(this.look), car = s.kind !== 'body';
      // How deep a car is along the view: each of its three halves, as far as it points that way.
      const deep = car ? this.along(1, 0, 0, s) * s.half.x + this.along(0, 1, 0, s) * s.half.y + this.along(0, 0, 1, s) * s.half.z + MARGIN : 0;
      const near = Math.max(0.3, car ? far - deep : far - BEFORE), end = Math.max(near + 0.5, car ? far + deep + s.row * this.along(0, 0, 1, s) : far + BEHIND), size = car ? SHOW : CRASH;
      const k = out.z > 0 ? 1 - Math.exp(-FOLLOWS * dt) : 1;
      this.near += (near - this.near) * k;
      this.far += (end - this.far) * k;
      this.size += (size - this.size) * k;
    }
    return out.set(this.near, this.far, this.size * smooth(this.share));
  }

  private along(x: number, y: number, z: number, s: Subject): number { return Math.abs(this.axis.set(x, y, z).applyQuaternion(s.turn).dot(this.look)); }
}
