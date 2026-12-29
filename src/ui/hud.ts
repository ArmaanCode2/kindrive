// The display over the road: a round dial and a few words. Updated at most 10 times a second to avoid layout work every frame; the needle alone moves in every picture.
// Display settings: km/h or mph (and km or mi), HUD and hints shown or hidden.
import type { SpeedUnits } from '../game/settings';
import { DIAL, dialFace, dialTop, NEEDLE, needleAt } from './dial';
import { topLines } from './dom';
import { formatPoints } from './results';

const MPH = 0.621371;

/** The line of keys goes after this long: whoever drives by then knows them (the settings list them all). */
const HINT_SECONDS = 10;

/** A message stays this long; the points of a close pass, too. */
export const TOAST_SECONDS = 2.2;

/** What engine() is told of the aids: there, and at work at this moment. */
export const HELPS = { abs: 1, traction: 2, absWorks: 4, tractionWorks: 8 } as const;
/** From this share of the redline on it is time for the next gear. */
const SHIFT_AT = 0.95;

const POP: Keyframe[] = [{ scale: 0.92, opacity: 0 }, { scale: 1, opacity: 1 }];
const POP_TIME: KeyframeAnimationOptions = { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

export class Hud {
  private readonly panelEl: HTMLDivElement;
  private readonly speedEl: Element;
  private readonly unitEl: Element;
  private readonly infoEl: HTMLDivElement;
  private readonly pointsEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private toastUntil = 0;
  private readonly passEl: HTMLDivElement;
  private passUntil = 0;
  private points = 0;
  private hudOn = true;
  private readonly faceEl: Element;
  private readonly ringEl: Element;
  private readonly gearEl: Element;
  private readonly needleEl: HTMLElement;
  private readonly aidEls: readonly Element[];
  private gear = 1;
  private revs = -1;
  private redline = 0;
  private top = 1;
  private hot = false;
  /** Aids since the last update (a wheel is held for a moment only), and what is shown of them. */
  private helps = 0;
  private helpsShown = -2;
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
      <div class="hud-pass" hidden></div>
      <div class="hud-panel">
        <div class="hud-dial">${DIAL}</div>
        <div class="hud-info"><div class="hud-points" hidden></div><div class="hud-way"></div></div>
      </div>
      <div class="hud-hint"></div>
      <div class="hud-start" hidden>Press W to drive</div>
      <div class="hud-toast" hidden><b></b><span></span></div>`;
    root.hidden = true; // until somebody drives (setShown)
    this.panelEl = root.querySelector<HTMLDivElement>('.hud-panel')!;
    this.speedEl = root.querySelector('.dial-speed')!;
    this.unitEl = root.querySelector('.dial-unit')!;
    this.infoEl = root.querySelector<HTMLDivElement>('.hud-way')!;
    this.pointsEl = root.querySelector<HTMLDivElement>('.hud-points')!;
    this.toastEl = root.querySelector<HTMLDivElement>('.hud-toast')!;
    const top = topLines(root);
    if (top !== root) top.append(this.toastEl);
    this.passEl = root.querySelector<HTMLDivElement>('.hud-pass')!;
    this.hintEl = root.querySelector<HTMLDivElement>('.hud-hint')!;
    this.startEl = root.querySelector<HTMLDivElement>('.hud-start')!;
    this.faceEl = root.querySelector('.dial-face')!;
    this.ringEl = root.querySelector('.dial-ring')!;
    this.gearEl = root.querySelector('.dial-gear')!;
    this.needleEl = root.querySelector<HTMLElement>('.dial-needle')!;
    this.aidEls = [...root.querySelectorAll('.aid')];
  }

  /** Nothing of it behind the menu and the lobby. */
  setShown(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.root.hidden = !on;
    this.toastEl.hidden = this.passEl.hidden = true;
    this.hintUntil = 0; // the keys are shown afresh at the start of a drive
  }

  /** You passed a car closely: `points` with the multiplier `times` in them. In the car, where the panel is not shown, the sum stands here, too. */
  pass(points: number, times: number, sum: number): void {
    const inside = this.panelEl.classList.contains('aside') && sum > points ? `, ${formatPoints(sum)} in all` : '';
    if (!this.hudOn) return;
    this.passEl.textContent = `Close pass +${formatPoints(points)}${times > 1 ? ` ×${times}` : ''}${inside}`;
    this.passEl.hidden = false;
    this.passUntil = -1;
  }

  /** A short message over the road, big and small line. `always`: also for who has switched the display off. */
  tell(big: string, small: string, always = false): void {
    if (!this.hudOn && !always) return;
    this.toastEl.firstElementChild!.textContent = big;
    this.toastEl.lastElementChild!.textContent = small;
    this.toastEl.hidden = !this.shown;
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
    this.showHelps();
    if (this.toastUntil < 0) this.toastUntil = now + TOAST_SECONDS * 1000;
    else if (!this.toastEl.hidden && now > this.toastUntil) this.toastEl.hidden = true;
    if (this.passUntil < 0) this.passUntil = now + TOAST_SECONDS * 1000;
    else if (!this.passEl.hidden && now > this.passUntil) this.passEl.hidden = true;
    if (this.hintUntil === 0) this.hintUntil = now + HINT_SECONDS * 1000;
    const hide = !this.hintsShown || this.hintText === '' || (!this.hintStays && now > this.hintUntil);
    if (this.hintEl.hidden !== hide) this.hintEl.hidden = hide;
  }

  /**
   * Gear and revs of the car you drive or ride in, every frame (only a transform moves, so no layout). `gear`: -1 reverse, 0 no car
   * (no needle). `helps`: bits of HELPS, -1 where nobody knows (a friend's car).
   */
  engine(gear: number, rpm: number, redline: number, helps: number): void {
    if (gear !== this.gear) {
      if (gear === 0 || this.gear === 0) this.needleEl.hidden = gear === 0;
      this.gear = gear;
      this.gearEl.textContent = gear < 0 ? 'R' : gear === 0 ? '' : String(gear);
    }
    this.helps = helps < 0 ? -1 : this.helps < 0 ? helps : (this.helps & 12) | helps;
    if (gear === 0) return;
    if (redline !== this.redline) { // (another car)
      this.redline = redline;
      this.top = dialTop(redline);
      this.faceEl.innerHTML = dialFace(redline);
    }
    const hot = rpm >= SHIFT_AT * redline, r = needleAt(rpm, this.top);
    if (hot !== this.hot) { this.hot = hot; this.ringEl.setAttribute('class', hot ? 'dial-ring red' : 'dial-ring'); }
    if (r === this.revs) return;
    this.revs = r;
    this.needleEl.style.transform = NEEDLE[r];
  }

  /** TCR and ABS: dim while they wait, lit when they hold a wheel, struck out when switched off. */
  private showHelps(): void {
    const h = this.helps;
    if (h > 0) this.helps = h & 3; // (what works says so again)
    if (h === this.helpsShown) return;
    this.helpsShown = h;
    this.aidEls[0]?.setAttribute('class', h < 0 ? 'aid none' : h & HELPS.tractionWorks ? 'aid works' : h & HELPS.traction ? 'aid' : 'aid off');
    this.aidEls[1]?.setAttribute('class', h < 0 ? 'aid none' : h & HELPS.absWorks ? 'aid works' : h & HELPS.abs ? 'aid' : 'aid off');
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
    this.unitEl.textContent = units === 'mph' ? 'MPH' : 'KM/H';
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
