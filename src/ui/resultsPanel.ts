// The results panel (P4): after a run ends and everyone has watched the last crash for RESULTS_DELAY_MS,
// each driver's distance, time and how the run ended, longest distance first, your row highlighted, with
// "Ready for the next run". Solo: your own result after your crash, with "Press R to restart". A small
// opaque panel; rows come from results.ts; player text via textContent only.
import type { RunResult } from '../net/protocol';
import type { SpeedUnits } from '../game/settings';
import { slotCss } from '../render/playerColors';
import { blurInside, button, el, ignoreHeldKeys, signHead } from './dom';
import { resultRows } from './results';

export interface ResultsActions {
  /** "Ready for the next run": ready up and close the panel (back to the lobby). */
  ready(): void;
  /** Close without readying (the lobby shows again). */
  close(): void;
  /** Solo: restart now (same as R). */
  restart(): void;
  /** Solo: back to the start menu. */
  mainMenu(): void;
}

export class ResultsPanel {
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly detailEl: HTMLParagraphElement;
  private readonly listEl: HTMLOListElement;
  private readonly roomRow: HTMLDivElement;
  private readonly readyBtn: HTMLButtonElement;
  private readonly soloRow: HTMLDivElement;
  private shown: 'room' | 'solo' | null = null;
  /** What the room panel last rendered (re-rendered only when it changes). */
  private lastResults: readonly RunResult[] | null = null;
  private lastKey = '';

  constructor(root: HTMLElement, actions: ResultsActions) {
    this.panel = el('div', 'panel results');
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Run results');
    this.titleEl = el('h2', 'sign-title');
    this.detailEl = el('p', 'sign-line');
    this.listEl = el('ol', 'results-list');

    this.roomRow = el('div', 'lobby-actions');
    this.readyBtn = button('Ready for the next run', 'btn primary', () => actions.ready());
    this.readyBtn.dataset.act = 'results-ready';
    const lobby = button('Back to the lobby', 'btn', () => actions.close());
    lobby.dataset.act = 'results-close';
    this.roomRow.append(this.readyBtn, lobby);

    this.soloRow = el('div', 'lobby-actions');
    const restart = button('Drive again (R)', 'btn primary', () => actions.restart());
    restart.dataset.act = 'results-restart';
    const menu = button('Main menu', 'btn', () => actions.mainMenu());
    menu.dataset.act = 'results-menu';
    this.soloRow.append(restart, menu);

    this.panel.append(signHead(this.titleEl, this.detailEl), this.listEl, this.roomRow, this.soloRow);
    // R goes to the game, which takes it for Ready or a restart, also while a button here has the focus.
    this.panel.addEventListener('keydown', (e) => {
      if (e.code === 'KeyR') blurInside(this.panel);
    });
    ignoreHeldKeys(this.panel); // it opens by itself with Ready focused, maybe with the handbrake (Space) still held
    root.append(this.panel);
  }

  get visible(): boolean {
    return this.shown !== null;
  }

  get mode(): 'room' | 'solo' | null {
    return this.shown;
  }

  /** The room's results of the run that just ended. `ready`: you already are (the button then says so). */
  showRoom(results: readonly RunResult[], you: number, units: SpeedUnits, ready: boolean): void {
    const key = `${you}|${units}|${ready}`;
    const fresh = this.shown !== 'room';
    if (!fresh && results === this.lastResults && key === this.lastKey) return;
    this.lastResults = results;
    this.lastKey = key;
    this.shown = 'room';
    this.panel.classList.remove('low');
    this.titleEl.textContent = 'Run results';
    this.detailEl.textContent = results.length === 1 ? 'One car on the road this run.' : `${results.length} cars on the road this run.`;
    this.fill(results, you, units);
    this.readyBtn.textContent = ready ? 'Ready (waiting for the others)' : 'Ready for the next run (R)';
    this.roomRow.hidden = false;
    this.soloRow.hidden = true;
    this.panel.hidden = false;
    if (fresh) this.readyBtn.focus();
  }

  /** Solo: your result after your crash. */
  showSolo(result: RunResult, units: SpeedUnits): void {
    this.shown = 'solo';
    this.panel.classList.add('low');
    this.lastResults = null;
    this.titleEl.textContent = 'You crashed';
    this.detailEl.textContent = 'Your run:';
    this.fill([result], 0, units);
    this.roomRow.hidden = true;
    this.soloRow.hidden = false;
    this.panel.hidden = false;
    // No focus on Restart: Space is the handbrake key, and R already restarts.
  }

  hide(): void {
    if (this.shown === null) return;
    this.shown = null;
    this.lastResults = null;
    blurInside(this.panel);
    this.panel.hidden = true;
  }

  private fill(results: readonly RunResult[], you: number, units: SpeedUnits): void {
    const items: HTMLLIElement[] = [];
    for (const r of resultRows(results, you, units)) {
      const li = el('li', r.mine ? 'result-row mine' : 'result-row');
      const rank = el('span', 'result-rank', String(r.rank));
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(r.id);
      const name = el('span', 'result-name', r.mine && this.shown === 'room' ? `${r.nickname} (you)` : r.nickname);
      const distance = el('span', 'result-distance', r.distance);
      const detail = el('span', 'result-detail', `${r.time} · ${r.outcome}`);
      li.append(rank, swatch, name, distance, detail);
      items.push(li);
    }
    this.listEl.replaceChildren(...items);
  }
}
