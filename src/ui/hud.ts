// Minimal, opaque HUD. Updated at most 10 times a second to avoid layout work every frame.
// Display settings: km/h or mph (and km or mi), HUD and hints shown or hidden.
import type { SpeedUnits } from '../game/settings';
import { formatPoints } from './results';

const MPH = 0.621371;

/** The line of keys goes after this long: whoever drives by then knows them (settings and Esc list them all). */
const HINT_SECONDS = 25;

/** A message in the middle stays this long. */
const TOAST_SECONDS = 1.7;

/** The bar at 0 to 100 percent, made once: it moves on most frames. */
const REVS_SCALE = Array.from({ length: 101 }, (_, r) => `scaleX(${r / 100})`);

const POP: Keyframe[] = [{ transform: 'translateX(-50%) scale(0.9)' }, { transform: 'translateX(-50%) scale(1)' }];
const POP_TIME: KeyframeAnimationOptions = { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

export class Hud {
  private readonly panelEl: HTMLDivElement;
  private readonly speedEl: HTMLDivElement;
  private readonly unitEl: HTMLElement;
  private readonly infoEl: HTMLDivElement;
  private readonly pointsEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private toastUntil = 0;
  private points = 0;
  private hudOn = true;
  private readonly engineEl: HTMLDivElement;
  private readonly gearEl: HTMLElement;
  private readonly revsEl: HTMLElement;
  private gear = 1;
  private revs = -1;
  private drafting = false;
  private readonly hintEl: HTMLDivElement;
  private lastUpdate = 0;
  private units: SpeedUnits = 'kmh';
  private readonly startEl: HTMLDivElement;
  private hintText = '';
  private hintStays = false;
  private hintsShown = true;
  private hintUntil = 0;
  private shown = false;

  constructor(private readonly root: HTMLElement) {
    root.innerHTML = `
      <div class="hud-panel">
        <div class="hud-line"><div class="hud-info"><div></div><div class="hud-points" hidden></div></div><div class="hud-speed"><span>0</span><small>km/h</small></div></div>
        <div class="hud-engine"><b>1</b><i><i></i></i></div>
      </div>
      <div class="hud-hint"></div>
      <div class="hud-start" hidden>Press W to drive</div>
      <div class="hud-toast" hidden><b></b><span></span></div>`;
    root.hidden = true; // until somebody drives (setShown)
    this.panelEl = root.querySelector<HTMLDivElement>('.hud-panel')!;
    this.speedEl = root.querySelector<HTMLDivElement>('.hud-speed span')!;
    this.unitEl = root.querySelector<HTMLElement>('.hud-speed small')!;
    this.infoEl = root.querySelector<HTMLDivElement>('.hud-info > div')!;
    this.pointsEl = root.querySelector<HTMLDivElement>('.hud-points')!;
    this.toastEl = root.querySelector<HTMLDivElement>('.hud-toast')!;
    this.hintEl = root.querySelector<HTMLDivElement>('.hud-hint')!;
    this.startEl = root.querySelector<HTMLDivElement>('.hud-start')!;
    this.engineEl = root.querySelector<HTMLDivElement>('.hud-engine')!;
    this.gearEl = root.querySelector<HTMLElement>('.hud-engine b')!;
    this.revsEl = root.querySelector<HTMLElement>('.hud-engine i i')!;
  }

  /** Nothing of it behind the menu and the lobby. */
  setShown(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.root.hidden = !on;
    this.toastEl.hidden = true;
    this.hintUntil = 0; // the keys are shown afresh at the start of a drive
  }

  /** You passed a car closely: `points` with the multiplier `times` in them. In the car, where the panel is not shown, the sum stands here. */
  pass(points: number, times: number, sum: number): void {
    const inside = this.panelEl.classList.contains('aside') && sum > points ? `, ${formatPoints(sum)} in all` : '';
    this.tell(`+${formatPoints(points)}`, `Close pass${times > 1 ? ` ×${times}` : ''}${inside}`);
  }

  /** A short message over the road, big and small line. `always`: also for who has switched the display off. */
  tell(big: string, small: string, always = false): void {
    if (!this.hudOn && !always) return;
    this.toastEl.firstElementChild!.textContent = big;
    this.toastEl.lastElementChild!.textContent = small;
    this.toastEl.hidden = false;
    this.toastUntil = -1; // from the next update on
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.toastEl.animate(POP, POP_TIME);
  }

  /** The speed is of no use while a crash is on screen, and in the car its own display shows it. */
  setAside(aside: boolean): void {
    this.panelEl.classList.toggle('aside', aside);
  }

  update(now: number, speedMs: number, distanceKm: number, points: number): void {
    if (now - this.lastUpdate < 100) return;
    this.lastUpdate = now;
    const k = this.units === 'mph' ? MPH : 1;
    this.speedEl.textContent = String(Math.round(Math.abs(speedMs) * 3.6 * k));
    this.infoEl.textContent = `${(Math.max(0, distanceKm) * k).toFixed(1)} ${this.units === 'mph' ? 'mi' : 'km'}`;
    if (points !== this.points) {
      this.points = points;
      this.pointsEl.textContent = `${formatPoints(points)} points`;
      this.pointsEl.hidden = points === 0;
    }
    if (this.toastUntil < 0) this.toastUntil = now + TOAST_SECONDS * 1000;
    else if (!this.toastEl.hidden && now > this.toastUntil) this.toastEl.hidden = true;
    if (this.hintUntil === 0) this.hintUntil = now + HINT_SECONDS * 1000;
    const hide = !this.hintsShown || this.hintText === '' || (!this.hintStays && now > this.hintUntil);
    if (this.hintEl.hidden !== hide) this.hintEl.hidden = hide;
  }

  /**
   * Gear and revs of your own car, every frame (only a transform moves, so no layout). `gear`: -1 reverse, 0 not your
   * car (hidden); `revs`: 1 = the redline.
   */
  engine(gear: number, revs: number): void {
    if (gear !== this.gear) {
      this.gear = gear;
      this.engineEl.hidden = gear === 0;
      this.gearEl.textContent = gear < 0 ? 'R' : String(gear);
    }
    const r = Math.round(Math.min(1, Math.max(0, revs)) * 100);
    if (gear === 0 || r === this.revs) return;
    if (r >= 92 !== this.revs >= 92) this.revsEl.className = r >= 92 ? 'red' : '';
    this.revs = r;
    this.revsEl.style.transform = REVS_SCALE[r];
  }

  /** You are in the calm air behind another car: the speed lights up. */
  draft(on: boolean): void {
    if (on === this.drafting) return;
    this.drafting = on;
    this.speedEl.classList.toggle('draft', on);
  }

  /** Display settings. Takes effect at the next update. */
  setDisplay(units: SpeedUnits, showHud: boolean, showHints: boolean): void {
    this.units = units;
    this.unitEl.textContent = units === 'mph' ? 'mph' : 'km/h';
    this.panelEl.hidden = !showHud;
    this.hudOn = showHud;
    this.hintsShown = showHints;
    this.hintUntil = 0;
    this.lastUpdate = 0;
  }

  /** A solo run stands still until the player drives off: a sign over the road says how. */
  wait(on: boolean): void {
    const hide = !on || !this.hintsShown;
    if (this.startEl.hidden !== hide) this.startEl.hidden = hide;
  }

  /** `stays`: it says what to do now (you crashed), not which keys there are. */
  hint(text: string, stays: boolean): void {
    this.hintText = text;
    this.hintStays = stays;
    this.hintEl.textContent = text;
    this.hintUntil = 0;
    this.lastUpdate = 0;
  }
}
