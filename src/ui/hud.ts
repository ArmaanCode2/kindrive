// Minimal, opaque HUD. Updated at most 10 times a second to avoid layout work every frame.
const MODE_LABEL: Record<string, string> = { cockpit: 'Cockpit', chase: 'Chase', wide: 'Wide' };

export class Hud {
  private readonly speedEl: HTMLDivElement;
  private readonly infoEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private lastUpdate = 0;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="hud-panel">
        <div class="hud-speed"><span>0</span><small>km/h</small></div>
        <div class="hud-info"></div>
      </div>
      <div class="hud-hint"></div>`;
    this.speedEl = root.querySelector<HTMLDivElement>('.hud-speed span')!;
    this.infoEl = root.querySelector<HTMLDivElement>('.hud-info')!;
    this.hintEl = root.querySelector<HTMLDivElement>('.hud-hint')!;
    this.hintEl.textContent = 'W/S drive · A/D steer · Space handbrake · C camera · R restart · hold right mouse to look · F3 stats';
  }

  update(now: number, speedMs: number, mode: string, distanceKm: number): void {
    if (now - this.lastUpdate < 100) return;
    this.lastUpdate = now;
    this.speedEl.textContent = String(Math.round(Math.abs(speedMs) * 3.6));
    this.infoEl.textContent = `${MODE_LABEL[mode] ?? mode} · ${distanceKm.toFixed(1)} km`;
  }

  hint(text: string): void {
    this.hintEl.textContent = text;
  }
}
