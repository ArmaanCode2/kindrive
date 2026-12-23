// Minimal, opaque HUD. Updated at most 10 times a second to avoid layout work every frame.
// Display settings: km/h or mph (and km or mi), HUD and hints shown or hidden.
import type { SpeedUnits } from '../game/settings';

const MODE_LABEL: Record<string, string> = { cockpit: 'Cockpit', chase: 'Chase', wide: 'Wide' };
const MPH = 0.621371;

/** The bar at 0 to 100 percent, made once: it moves on most frames. */
const REVS_SCALE = Array.from({ length: 101 }, (_, r) => `scaleX(${r / 100})`);

export class Hud {
  private readonly panelEl: HTMLDivElement;
  private readonly speedEl: HTMLDivElement;
  private readonly unitEl: HTMLElement;
  private readonly infoEl: HTMLDivElement;
  private readonly engineEl: HTMLDivElement;
  private readonly gearEl: HTMLElement;
  private readonly revsEl: HTMLElement;
  private gear = 1;
  private revs = -1;
  private readonly hintEl: HTMLDivElement;
  private lastUpdate = 0;
  private units: SpeedUnits = 'kmh';
  private hintText = '';
  private hintsShown = true;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="hud-panel">
        <div class="hud-speed"><span>0</span><small>km/h</small></div>
        <div class="hud-engine"><b>1</b><i><i></i></i></div>
        <div class="hud-info"></div>
      </div>
      <div class="hud-hint"></div>`;
    this.panelEl = root.querySelector<HTMLDivElement>('.hud-panel')!;
    this.speedEl = root.querySelector<HTMLDivElement>('.hud-speed span')!;
    this.unitEl = root.querySelector<HTMLElement>('.hud-speed small')!;
    this.infoEl = root.querySelector<HTMLDivElement>('.hud-info')!;
    this.hintEl = root.querySelector<HTMLDivElement>('.hud-hint')!;
    this.engineEl = root.querySelector<HTMLDivElement>('.hud-engine')!;
    this.gearEl = root.querySelector<HTMLElement>('.hud-engine b')!;
    this.revsEl = root.querySelector<HTMLElement>('.hud-engine i i')!;
  }

  /** While the crash is on screen the speed of the wreck is of no use to anybody. */
  setAside(aside: boolean): void {
    this.panelEl.classList.toggle('aside', aside);
  }

  update(now: number, speedMs: number, mode: string, distanceKm: number): void {
    if (now - this.lastUpdate < 100) return;
    this.lastUpdate = now;
    const k = this.units === 'mph' ? MPH : 1;
    this.speedEl.textContent = String(Math.round(Math.abs(speedMs) * 3.6 * k));
    this.infoEl.textContent = `${MODE_LABEL[mode] ?? mode} · ${(distanceKm * k).toFixed(1)} ${this.units === 'mph' ? 'mi' : 'km'}`;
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

  /** Display settings. Takes effect at the next update. */
  setDisplay(units: SpeedUnits, showHud: boolean, showHints: boolean): void {
    this.units = units;
    this.unitEl.textContent = units === 'mph' ? 'mph' : 'km/h';
    this.panelEl.hidden = !showHud;
    this.hintsShown = showHints;
    this.hintEl.hidden = !showHints || this.hintText === '';
    this.lastUpdate = 0;
  }

  hint(text: string): void {
    this.hintText = text;
    this.hintEl.textContent = text;
    this.hintEl.hidden = !this.hintsShown || text === '';
  }
}
