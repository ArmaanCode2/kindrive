// What only Pass the Bomb shows over the picture: the sign at the top with the time that is left, the edges that glow and beat with each
// tick for whoever sits in the bomb car, and the name over that car for all others. The words come from game/bombNews.ts, the time and
// the ticks from game/bombShow.ts. A file of its own: it comes when the mode is picked. Set every frame; the page is touched only for what changed.
import type { Camera } from 'three';
import './bomb.css';
import type { BombSign } from '../game/bombNews';
import { tickRate, type BombShow } from '../game/bombShow';
import { el, topLines } from './dom';

/** From here on the time is red, s. */
const HOT_S = 5;
/** The edges are set in so many steps: finer ones nobody sees. The texts for them are made once. */
const STEPS = 40;
const GLOW = Array.from({ length: STEPS + 1 }, (_, i) => (i / STEPS).toFixed(3));

/**
 * How bright the edges are, 0..1, with `left` ms to go and `beat` of the way to the next tick: a stroke with each tick that dies away, on a
 * ground that rises towards the end. Quick strokes are weak ones: a picture that flashes strongly more than three times a second can
 * make people ill. `calm`: no strokes at all, only the ground.
 */
export function glowOf(left: number, beat: number, calm: boolean): number {
  const ground = 0.5 + 0.4 * Math.min(1, Math.max(0, 1 - left / 15_000));
  if (calm) return ground;
  const fast = Math.max(1, tickRate(left / 1000) / 2), stroke = (0.4 / (fast * fast)) * (1 - Math.min(1, Math.max(0, beat))) ** 2;
  return Math.min(1, ground + stroke);
}

/** The time on the sign, s: at nought the room may still wait for news of a hit. */
export const secondsOn = (sign: Readonly<BombSign>, show: Readonly<BombShow>): number => Math.max(0, Math.ceil((sign.wait ? show.nextIn : show.left) / 1000)) || 0;

/** Room for half the name at the sides, and above for the sign and the short messages, px. */
const SIDE_PX = 88, TOP_PX = 134, TOP_NARROW_PX = 170, NARROW_PX = 900;
/** The round speedometer in the corner at the bottom right (ui/hud.ts), with the room round it, px: in a wide window and in a small one. */
const DIAL = { wide: 280, high: 300, smallWide: 220, smallHigh: 240, narrow: 820, low: 680 } as const;

/** Where the name stands, px from the top left corner: over the place (x, y, z) the camera sees, or at the edge on that side. Its world matrices must be up to date. */
export function spot(cam: Camera, x: number, y: number, z: number, width: number, height: number, out: { x: number; y: number }): void {
  const v = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements;
  const ax = v[0] * x + v[4] * y + v[8] * z + v[12], ay = v[1] * x + v[5] * y + v[9] * z + v[13], az = v[2] * x + v[6] * y + v[10] * z + v[14];
  let sx: number, sy: number;
  if (az > -0.5) { sx = ax < 0 ? 0 : width; sy = 0.6 * height; } // (behind us, or right beside)
  else { sx = width * (0.5 + (0.5 * (p[0] * ax + p[8] * az)) / -az); sy = height * (0.5 - (0.5 * (p[5] * ay + p[9] * az)) / -az); }
  const small = width < DIAL.narrow || height < DIAL.low, side = Math.min(SIDE_PX, width / 2), top = Math.min(width <= NARROW_PX ? TOP_NARROW_PX : TOP_PX, 0.6 * height, Math.max(160, height - (small ? DIAL.smallHigh : DIAL.high)));
  out.x = Math.min(width - side, Math.max(side, sx));
  // (Not on the speedometer.)
  const low = out.x + side > width - (small ? DIAL.smallWide : DIAL.wide) ? height - (small ? DIAL.smallHigh : DIAL.high) : 0.86 * height;
  out.y = Math.max(top, Math.min(low, 0.86 * height, sy));
}

const POP: Keyframe[] = [{ scale: 1.14 }, { scale: 1 }], POP_TIME: KeyframeAnimationOptions = { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

const SVG = 'http://www.w3.org/2000/svg';
/** A round bomb, its neck, its fuse and the spark at the end. */
function picture(): SVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'bomb-icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const [name, d] of [['body', 'M10 7.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12.2 7.400l1.900-2.600 3 2.200-1.900 2.600z'], ['cord', 'M15.700 5.800c.8-1.900 2.500-2.700 4.100-1.900'], ['spark', 'M20.600 1.200l.5 1.700 1.700.5-1.700.6-.5 1.700-.6-1.700-1.700-.6 1.700-.5z']] as const) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('class', name);
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export class BombView {
  private readonly root = el('div', 'bomb');
  private readonly edge = el('div', 'bomb-edge');
  private readonly sign = el('div', 'bomb-sign');
  private readonly time = el('b', 'bomb-time');
  private readonly who = el('b', 'bomb-who');
  private readonly where = el('span', 'bomb-where');
  private readonly bar = el('i', 'bomb-fill');
  private readonly over = el('div', 'bomb-over');
  private readonly name = el('b', '');
  private readonly far = el('span', '');
  private readonly was = { on: false, mine: false, hot: false, wait: false, seconds: -1, who: '', where: '', share: -1, glow: -1, mark: '', far: '', x: Number.NaN, y: Number.NaN };
  private readonly at = { x: 0, y: 0 };

  constructor(parent: HTMLElement) {
    const words = el('div', 'bomb-words'), track = el('i', 'bomb-bar');
    words.append(this.who, this.where);
    track.append(this.bar);
    this.sign.append(picture(), this.time, words, track);
    this.sign.setAttribute('role', 'timer'); // (read out when asked for, not every second)
    this.over.append(this.name, this.far);
    this.root.append(this.edge, this.over);
    topLines(this.root).append(this.sign);
    this.root.hidden = this.sign.hidden = this.edge.hidden = this.over.hidden = true;
    parent.prepend(this.root); // (under the short messages, the list of players and all else)
  }

  /**
   * Every picture. `calm`: nothing beats (reduced motion, or calm lights). `cam` and (x, y, z), as the camera has its places: just over the bomb
   * on the roof, for the name (null: no name now, as after a crash of our own).
   */
  show(sign: Readonly<BombSign>, show: Readonly<BombShow>, calm: boolean, cam: Camera | null, x: number, y: number, z: number): void {
    const w = this.was;
    if (sign.on !== w.on) this.root.hidden = this.sign.hidden = !(w.on = sign.on);
    if (!sign.on) return;
    const seconds = secondsOn(sign, show), hot = !sign.wait && seconds <= HOT_S, share = sign.wait ? 0 : Math.round(show.share * 100);
    if (seconds !== w.seconds) this.time.textContent = String((w.seconds = seconds));
    if (hot !== w.hot) this.sign.classList.toggle('hot', (w.hot = hot));
    if (sign.wait !== w.wait) this.sign.classList.toggle('wait', (w.wait = sign.wait));
    if (sign.who !== w.who) {
      this.who.textContent = w.who = sign.who;
      if (!calm) this.sign.animate?.(POP, POP_TIME); // (somebody else has it now: that is the news)
    }
    if (sign.where !== w.where) this.where.textContent = w.where = sign.where;
    if (share !== w.share) this.bar.style.transform = `scaleX(${(w.share = share) / 100})`;
    if (sign.mine !== w.mine) { this.edge.hidden = !(w.mine = sign.mine); this.sign.classList.toggle('mine', w.mine); }
    if (sign.mine) {
      const glow = Math.round(glowOf(show.left, show.beat, calm) * STEPS);
      if (glow !== w.glow) this.edge.style.opacity = GLOW[(w.glow = glow)];
    }
    this.mark(cam === null || !(x + y + z === x + y + z) ? '' : sign.mark, sign.markFar, cam, x, y, z);
  }

  /** No bomb any more: another mode, the lobby. */
  clear(): void { if (this.was.on) { this.was.on = false; this.root.hidden = this.sign.hidden = true; } }

  private mark(name: string, far: string, cam: Camera | null, x: number, y: number, z: number): void {
    const w = this.was;
    if ((name === '') !== (w.mark === '')) this.over.hidden = name === '';
    if (name !== w.mark) this.name.textContent = w.mark = name;
    if (name === '' || cam === null) return;
    if (far !== w.far) this.far.textContent = w.far = far;
    cam.updateMatrixWorld();
    spot(cam, x, y, z, innerWidth, innerHeight, this.at);
    const px = Math.round(this.at.x), py = Math.round(this.at.y);
    if (px !== w.x || py !== w.y) this.over.style.transform = `translate(${(w.x = px)}px, ${(w.y = py)}px) translate(-50%, -100%)`;
  }
}
