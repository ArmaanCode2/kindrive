// In-run multiplayer HUD: the countdown (top centre) and a small roster with each player's car colour,
// restart progress and connection state (top right). Opaque and small. The countdown is set every
// frame but touches the DOM only when its text changes; the roster renders on room changes only.
// P3: a line saying whose car you ride in or whom you watch, and, while spectating, the drivers' names
// are buttons that switch the camera to them.
import { slotCss } from '../render/playerColors';
import { el } from './dom';
import { hasCar, isRunScreen, playerTag, restartText, type LobbyView } from './lobbyState';

export class RunHud {
  /** A spectator clicked a driver's name. */
  onPickTarget: (id: number) => void = () => {};
  private readonly countdownEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly viewerEl: HTMLDivElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly restartEl: HTMLDivElement;
  private countdown = '';
  private viewer = '';

  constructor(root: HTMLElement) {
    this.countdownEl = el('div', 'run-countdown');
    this.countdownEl.hidden = true;
    this.panelEl = el('div', 'run-panel');
    this.panelEl.hidden = true;
    this.bannerEl = el('div', 'run-banner');
    this.viewerEl = el('div', 'run-viewer');
    this.viewerEl.hidden = true;
    this.viewerEl.setAttribute('role', 'status');
    this.rosterEl = el('ul', 'run-roster');
    this.restartEl = el('div', 'run-restart');
    this.panelEl.append(this.bannerEl, this.viewerEl, this.rosterEl, this.restartEl);
    root.append(this.countdownEl, this.panelEl);
  }

  /** "3", "2", "1", "Go!" or "" (hidden). */
  setCountdown(label: string): void {
    if (label === this.countdown) return;
    this.countdown = label;
    this.countdownEl.textContent = label;
    this.countdownEl.hidden = label === '';
  }

  /** "Riding with Ann · Front seat" / "Watching Ben", or "" (hidden). */
  setViewer(text: string): void {
    if (text === this.viewer) return;
    this.viewer = text;
    this.viewerEl.textContent = text;
    this.viewerEl.hidden = text === '';
  }

  /** Show the roster during a run (any role: driving, riding, watching, out, waiting), or hide everything. */
  render(view: LobbyView | null): void {
    if (!view || !isRunScreen(view.screen)) {
      this.panelEl.hidden = true;
      this.setCountdown('');
      return;
    }
    this.panelEl.hidden = false;
    this.bannerEl.textContent = view.reconnecting ? 'Connection lost. Reconnecting…' : '';
    this.bannerEl.hidden = !view.reconnecting;
    const status = view.me?.status;
    const watching = status === 'spectating' || status === 'out' || status === 'waiting';
    // Rebuilding the list must not lose keyboard focus on a name.
    const active = document.activeElement;
    const focusedId = active instanceof HTMLElement && this.rosterEl.contains(active) ? active.dataset.id : undefined;
    const rows: HTMLLIElement[] = [];
    for (const p of view.players) {
      const li = el('li', p.connected ? 'run-player' : 'run-player offline');
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(p.id);
      const label = p.id === view.me?.id ? `${p.nickname} (you)` : p.nickname;
      let name: HTMLElement;
      if (watching && hasCar(p)) {
        const b = el('button', 'name pick');
        b.type = 'button';
        b.dataset.id = String(p.id);
        b.textContent = label;
        b.title = `Watch ${p.nickname}`;
        b.addEventListener('click', () => {
          this.onPickTarget(p.id);
          b.blur(); // keys go back to the game
        });
        name = b;
      } else {
        name = el('span', 'name');
        name.textContent = label;
      }
      const tag = el('span', 'tag');
      tag.textContent = playerTag(p, 'hud') || (p.hazards && hasCar(p) ? 'hazards' : '');
      li.append(swatch, name, tag);
      rows.push(li);
    }
    this.rosterEl.replaceChildren(...rows);
    if (focusedId !== undefined) this.rosterEl.querySelector<HTMLElement>(`[data-id="${focusedId}"]`)?.focus();
    const r = view.restart;
    if (r && r.pressed > 0) {
      this.restartEl.textContent = `${restartText(r)}${r.youPressed ? ' · R to take back' : ' · R to join'}`;
    } else {
      this.restartEl.textContent = 'R: vote to restart · Esc: run menu';
    }
  }
}
