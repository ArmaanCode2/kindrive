// Minimal, opaque HUD. Updated at most 10 times a second to avoid layout work every frame.
// Display settings: km/h or mph (and km or mi), HUD and hints shown or hidden.
import type { SpeedUnits } from '../game/settings';

const MODE_LABEL: Record<string, string> = { cockpit: 'Cockpit', chase: 'Chase', wide: 'Wide' };
const MPH = 0.621371;

export class Hud {
  private readonly panelEl: HTMLDivElement;
  private readonly speedEl: HTMLDivElement;
  private readonly unitEl: HTMLElement;
  private readonly infoEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private lastUpdate = 0;
  private units: SpeedUnits = 'kmh';
  private hintText = '';
  private hintsShown = true;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="hud-panel">
        <div class="hud-speed"><span>0</span><small>km/h</small></div>
        <div class="hud-info"></div>
      </div>
      <div class="hud-hint"></div>`;
    this.panelEl = root.querySelector<HTMLDivElement>('.hud-panel')!;
    this.speedEl = root.querySelector<HTMLDivElement>('.hud-speed span')!;
    this.unitEl = root.querySelector<HTMLElement>('.hud-speed small')!;
    this.infoEl = root.querySelector<HTMLDivElement>('.hud-info')!;
    this.hintEl = root.querySelector<HTMLDivElement>('.hud-hint')!;
  }

  update(now: number, speedMs: number, mode: string, distanceKm: number): void {
    if (now - this.lastUpdate < 100) return;
    this.lastUpdate = now;
    const k = this.units === 'mph' ? MPH : 1;
    this.speedEl.textContent = String(Math.round(Math.abs(speedMs) * 3.6 * k));
    this.infoEl.textContent = `${MODE_LABEL[mode] ?? mode} · ${(distanceKm * k).toFixed(1)} ${this.units === 'mph' ? 'mi' : 'km'}`;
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
