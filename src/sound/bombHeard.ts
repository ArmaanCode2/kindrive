// Pass the Bomb, as one hears and feels it: the ticking that gets faster, the fuse, the clang when it lands on another roof, the bang,
// and the jolts in the gamepad. All of it follows BombShow, so it keeps step with the picture and the sign. Whoever sits in the bomb car
// hears it over their head, all others from where it is. A file of its own: it comes when the mode is picked. (The sounds: bomb.ts.)
import type { BombShow } from '../game/bombShow';
import { farGain } from './mix';
import type { SoundSystem } from './soundSystem';

/** The jolts, 0..1 and ms: for whoever gives it, for whoever gets it (as it lands), and for the bang in one's own car. */
export const GIVE_JOLT = 0.55, GIVE_MS = 130, GET_JOLT = 0.9, GET_MS = 260, BANG_JOLT = 1, BANG_MS = 900;
/** A tick in the hands of whoever has it: hardly there at first, hard at the end. Shorter than the time between two ticks at the very end, or nothing of the road would be left. */
export const TICK_MS = 70;
export const tickJolt = (left: number): number => 0.18 + 0.62 * heat(left);
/** Somebody else's bang: felt from close by only, 0: not at all. */
export const nearJolt = (metres: number): number => { const k = 0.8 / (1 + Math.max(0, metres) / 30); return k > 0.2 ? k : 0; };
export const NEAR_JOLT_MS = 350;

/** The last seconds, 0..1, from the ms that are left: from when on it ticks faster (bombShow.ts). */
const heat = (left: number): number => Math.min(1, Math.max(0, 1 - left / 15_000));
/** The walls of a car keep much of it out, of the roof over one's head less: it is louder there to be as loud. */
const SEATS = 1.5;
/** Loudness of a tick: over one's own head, and `metres` away. */
export const tickGain = (own: boolean, inside: boolean, metres: number, left: number): number => (own ? (inside ? SEATS : 1) * (0.32 + 0.33 * heat(left)) : 0.7 * (0.7 + 0.3 * heat(left)) * farGain(metres, 4, 14));
/** Loudness of the fuse. */
export const fuseGain = (own: boolean, inside: boolean, metres: number, left: number): number => (0.06 + 0.2 * heat(left)) * (own ? (inside ? SEATS : 1) : farGain(metres, 3, 8));
/** Loudness of a bang, near or far, and how much of it is the sharp one: from far away only the deep of it comes. */
export const bangGain = (metres: number): number => farGain(metres, 25, 300);
export const bangNear = (metres: number): number => 1 / (1 + (Math.max(0, metres) / 130) ** 2);
/** The sound needs its time on the way, s, but not so long that nobody knows any more what it was. */
export const bangDelay = (metres: number): number => Math.min(3, Math.max(0, metres) / 343);
/** Whoever comes in later than this after a bang does not hear it any more, ms. */
const BANG_LATE_MS = 1500;
/** Nobody knows where it is: heard as from so far away, m. */
const SOMEWHERE_M = 500;

/** Whose place counts for the ears now: the bomb's, or that of the last bang; -1: nobody's. */
export const heardFrom = (show: Readonly<BombShow>): number => (show.holder >= 0 ? show.holder : show.banged);

export class BombHeard {
  private run = Number.NaN;
  /** The hold that is heard (its run time), the tick that was heard last, and whether the bomb is still on its way. */
  private since = Number.NEGATIVE_INFINITY;
  private tick = 0;
  private flies = false;
  /** The bang that was heard last, run time. */
  private bang = Number.NEGATIVE_INFINITY;

  constructor(private readonly sound: Pick<SoundSystem, 'frame' | 'play' | 'sideOf' | 'wantBomb'>, private readonly jolt: (strong: number, ms: number) => void) {}

  /**
   * Every picture, between the filling of `sound.frame` and `sound.update`. `you`: our slot; `seat`: that of the car we sit in, driving or
   * riding (-1: we watch); (x, y, z): the car of `heardFrom(show)`, as `sound.frame` has its places (NaN: nobody knows where it is).
   */
  frame(show: Readonly<BombShow>, runId: number, you: number, seat: number, x: number, y: number, z: number): void {
    const s = this.sound, f = s.frame;
    s.wantBomb(); // (until there is a sound card it asks for nothing)
    if (runId !== this.run) { this.run = runId; this.since = this.bang = Number.NEGATIVE_INFINITY; this.flies = false; }
    const away = Math.hypot(x - f.x, y - f.y, z - f.z), known = away === away, side = known ? s.sideOf(x, z) : 0;
    this.boom(show, you, seat, known ? away : SOMEWHERE_M, side);
    // (Whoever changes from their own car into another one goes back a little in time: nothing is heard twice for that.)
    if (show.holder < 0 || show.since < this.since) return;
    const own = show.holder === seat, driving = own && seat === you;
    if (show.since !== this.since) {
      this.since = show.since;
      this.tick = show.tick;
      this.flies = show.flight < 1;
      if (this.flies && show.from >= 0 && show.from === you && seat === you) this.jolt(GIVE_JOLT, GIVE_MS);
    }
    if (this.flies && show.flight >= 1) {
      this.flies = false;
      const drawn = show.from < 0; // (that one only drops)
      if (driving) this.jolt(GET_JOLT, GET_MS);
      if (!f.quiet && (own || known)) s.play('bombClang', 'effects', (drawn ? 0.7 : 1) * (own ? (f.inside ? 1 : 0.8) : farGain(away, 8, 45)), own ? 0 : side, 0, drawn ? 0.86 : 1);
    }
    if (show.tick > this.tick && !show.late) {
      if (driving) this.jolt(tickJolt(show.left), TICK_MS);
      // (Tick and tock, and both a little higher towards the end.)
      if (!f.quiet && (own || known)) s.play('bombTick', 'effects', tickGain(own, f.inside, away, show.left), own ? 0 : side, 0, (show.tick % 2 === 0 ? 1 : 0.84) * (0.94 + 0.3 * heat(show.left)));
    }
    this.tick = show.tick;
    if (own || known) { f.fuse = fuseGain(own, f.inside, away, show.left); f.fuseSide = own ? 0 : side; }
  }

  private boom(show: Readonly<BombShow>, you: number, seat: number, metres: number, side: number): void {
    if (show.banged < 0 || !(show.bangMs > this.bang)) return;
    this.bang = show.bangMs;
    if (show.bangAgo > BANG_LATE_MS) return;
    // (The car it was in may be nobody's any more by now: then our slot still says whose it was.)
    const own = show.banged === you || show.banged === seat, far = own ? 0 : metres, k = bangGain(far), near = bangNear(far), after = bangDelay(far), felt = own ? BANG_JOLT : nearJolt(far);
    if (felt > 0) this.jolt(felt, own ? BANG_MS : NEAR_JOLT_MS);
    if (this.sound.frame.quiet) return;
    // (Squares that make 1: the two have nothing in common.)
    this.sound.play('bombBang', 'effects', k * Math.sqrt(near), own ? 0 : side, after);
    this.sound.play('bombFar', 'effects', k * Math.sqrt(1 - near), own ? 0 : side, after);
  }
}
