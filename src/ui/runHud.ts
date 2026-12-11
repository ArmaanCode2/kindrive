// In-run multiplayer HUD: the countdown (top centre) and a small roster with each player's car colour,
// restart progress and connection state (top right). Opaque and small. The countdown is set every
// frame but touches the DOM only when its text changes; the roster renders on room changes only.
import { slotCss } from '../render/playerColors';
import { el } from './dom';
import { restartText, type LobbyView } from './lobbyState';

const STATUS_LABEL: Record<string, string> = { paused: 'paused', out: 'out', waiting: 'next run', lobby: '' };

export class RunHud {
  private readonly countdownEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly restartEl: HTMLDivElement;
  private countdown = '';

  constructor(root: HTMLElement) {
    this.countdownEl = el('div', 'run-countdown');
    this.countdownEl.hidden = true;
    this.panelEl = el('div', 'run-panel');
    this.panelEl.hidden = true;
    this.bannerEl = el('div', 'run-banner');
    this.rosterEl = el('ul', 'run-roster');
    this.restartEl = el('div', 'run-restart');
    this.panelEl.append(this.bannerEl, this.rosterEl, this.restartEl);
    root.append(this.countdownEl, this.panelEl);
  }

  /** "3", "2", "1", "Go!" or "" (hidden). */
  setCountdown(label: string): void {
    if (label === this.countdown) return;
    this.countdown = label;
    this.countdownEl.textContent = label;
    this.countdownEl.hidden = label === '';
  }

  /** Show the roster for a run, or hide everything (null, or not on the run screen). */
  render(view: LobbyView | null): void {
    if (!view || view.screen !== 'run') {
      this.panelEl.hidden = true;
      this.setCountdown('');
      return;
    }
    this.panelEl.hidden = false;
    this.bannerEl.textContent = view.reconnecting ? 'Connection lost. Reconnecting…' : '';
    this.bannerEl.hidden = !view.reconnecting;
    const rows: HTMLLIElement[] = [];
    for (const p of view.players) {
      const li = el('li', p.connected ? 'run-player' : 'run-player offline');
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(p.id);
      const name = el('span', 'name');
      name.textContent = p.id === view.me?.id ? `${p.nickname} (you)` : p.nickname;
      const tag = el('span', 'tag');
      tag.textContent = !p.connected ? 'offline' : p.restart ? 'restart' : STATUS_LABEL[p.status] ?? '';
      li.append(swatch, name, tag);
      rows.push(li);
    }
    this.rosterEl.replaceChildren(...rows);
    const r = view.restart;
    if (r && r.pressed > 0) {
      this.restartEl.textContent = `${restartText(r)}${r.youPressed ? ' · R to take back' : ' · R to join'}`;
    } else {
      this.restartEl.textContent = 'R: vote to restart';
    }
  }
}
