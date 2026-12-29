// The results panel (P4): after a run ends and everyone has watched the last crash for RESULTS_DELAY_MS,
// each driver's distance, time and how the run ended, longest distance first, your row highlighted, with
// "Ready for the next run". Solo: distance and points after your crash, against your best. A small
// opaque panel; rows come from results.ts; player text via textContent only.
import type { RunResult } from '../net/protocol';
import type { DriveOutcome } from '../game/best';
import { DEFAULT_LOOK, type LookId } from '../game/characters';
import type { SpeedUnits } from '../game/settings';
import { slotCss } from '../render/playerColors';
import { blurInside, button, el, ignoreHeldKeys, letRThrough, signHead } from './dom';
import { CRUISE, modeOf, type RaceChoice } from '../game/race';
import { portrait } from './lookPicker';
import { MODE_NAMES } from './modePicker';
import { awardLines, formatPoints, rowsOf, soloLine, soloRows, type PassScore } from './results';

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
  /** The score of the evening. */
  private readonly winsEl: HTMLParagraphElement;
  /** The awards of the round. */
  private readonly awardsEl: HTMLUListElement;
  private readonly roomRow: HTMLDivElement;
  /** Who the next run waits for. */
  private readonly waitEl: HTMLParagraphElement;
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
    this.panel.setAttribute('aria-labelledby', 'results-title');
    this.titleEl = el('h2', 'sign-title');
    this.titleEl.id = 'results-title';
    this.detailEl = el('p', 'sign-line');
    this.listEl = el('ol', 'results-list');
    this.winsEl = el('p', 'results-wins');
    this.winsEl.hidden = true;
    this.awardsEl = el('ul', 'awards');
    this.awardsEl.hidden = true;

    this.waitEl = el('p', 'lobby-wait');
    this.waitEl.setAttribute('role', 'status');
    this.waitEl.hidden = true;
    this.roomRow = el('div', 'lobby-actions foot');
    this.readyBtn = button('Ready for the next run', 'btn primary', () => actions.ready());
    this.readyBtn.dataset.act = 'results-ready';
    const lobby = button('Back to the lobby', 'btn', () => actions.close());
    lobby.dataset.act = 'results-close';
    this.roomRow.append(this.waitEl, this.readyBtn, lobby);

    this.soloRow = el('div', 'lobby-actions foot');
    const restart = button('Drive again (R)', 'btn primary', () => actions.restart());
    restart.dataset.act = 'results-restart';
    const menu = button('Main menu', 'btn', () => actions.mainMenu());
    menu.dataset.act = 'results-menu';
    this.soloRow.append(restart, menu);

    this.panel.append(signHead(this.titleEl, this.detailEl), this.listEl, this.awardsEl, this.winsEl, this.roomRow, this.soloRow);
    letRThrough(this.panel); // Ready in a room, a restart in solo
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
  showRoom(results: readonly RunResult[], you: number, units: SpeedUnits, ready: boolean, points = 0, race: Readonly<RaceChoice> = CRUISE, wins = '', lookOf: (id: number) => LookId = () => DEFAULT_LOOK, next = '', wait = ''): void {
    const key = `${you}|${units}|${ready}|${points}|${wins}|${next}|${wait}`, mode = modeOf(race);
    const fresh = this.shown !== 'room';
    if (!fresh && results === this.lastResults && key === this.lastKey) return;
    this.lastResults = results;
    this.lastKey = key;
    this.shown = 'room';
    this.panel.classList.remove('low');
    this.titleEl.textContent = mode === 'race' ? 'Race results' : mode === 'last' ? 'Last one out' : mode === 'chase' ? 'Police chase' : mode === 'cruise' ? 'Run results' : MODE_NAMES[mode];
    this.winsEl.textContent = wins;
    this.winsEl.hidden = wins === '';
    this.waitEl.textContent = wait;
    this.waitEl.hidden = wait === '';
    this.detailEl.textContent = mode === 'bomb' ? 'Who was left, who passed it on, and who gave them the one that went off.' : mode === 'duo' ? (results.some((r) => r.with) ? (next !== '' ? 'Next time somebody else steers.' : 'The seats have moved on: whoever had the pedals steers next.') : 'Nobody was there for the pedals.') : mode === 'copilot' ? (results.some((r) => r.with) ? (next !== '' ? 'Next time somebody else drives.' : 'The seats have moved on: the guide drives next.') : 'Nobody was there to guide.') : mode === 'last' ? 'Who was left, and how long the others lasted.' : mode === 'chase' ? (results.length < 2 || results.some((r) => r.outcome === 'finished') ? 'Who got away, and how long the others lasted.' : 'Nobody got away: the police win, with everybody who joined them and caught somebody.') : mode === 'race' ? `${race.km} km${race.strict ? ', strict' : ''}. Who started further back had that much time credited.`
      : results.length === 1 ? 'One car on the road this run.' : `${results.length} cars on the road this run.`;
    this.fill(results, you, units, points, race, lookOf);
    const awards = awardLines(results, race, units);
    this.awardsEl.hidden = awards.length === 0;
    this.awardsEl.replaceChildren(...awards.map(({ what, who, how }) => { const li = el('li', ''); li.append(el('span', '', what), el('b', '', who), el('span', '', how)); return li; }));
    this.readyBtn.textContent = ready ? 'You are ready' : next !== '' ? `Next: ${next} (R)` : mode !== 'cruise' ? 'Rematch (R)' : 'Ready for the next run (R)';
    this.readyBtn.classList.toggle('primary', !ready); // (nothing left to press but the way back)
    this.roomRow.hidden = false;
    this.soloRow.hidden = true;
    this.panel.hidden = false;
    if (fresh) this.readyBtn.focus();
  }

  /** Solo: your result after your crash, against your best. */
  showSolo(result: RunResult, units: SpeedUnits, passes: PassScore, outcome: DriveOutcome): void {
    this.shown = 'solo';
    this.panel.classList.add('low');
    this.lastResults = null;
    this.titleEl.textContent = 'You crashed';
    this.detailEl.textContent = soloLine(outcome, units);
    this.listEl.replaceChildren(...soloRows(result, units, passes, outcome).map((r) => {
      const li = el('li', r.record ? 'result-row solo mine' : 'result-row solo');
      li.append(el('span', 'result-name', r.name), el('span', 'result-distance', r.value), el('span', 'result-detail', r.detail));
      return li;
    }));
    this.roomRow.hidden = this.winsEl.hidden = this.awardsEl.hidden = true;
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

  /** `points`: yours for close passes (each player's page counts its own). */
  private fill(results: readonly RunResult[], you: number, units: SpeedUnits, points: number, race: Readonly<RaceChoice>, lookOf: (id: number) => LookId): void {
    const items: HTMLLIElement[] = [];
    for (const r of rowsOf(results, you, units, race)) {
      const li = el('li', r.mine ? 'result-row mine' : 'result-row');
      const rank = el('span', 'result-rank', r.rank > 0 ? String(r.rank) : '\u2013');
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(r.id);
      const name = el('span', 'result-name', r.mine && !r.team && this.shown === 'room' ? `${r.nickname} (you)` : r.nickname);
      const distance = el('span', 'result-distance', r.distance);
      const detail = el('span', 'result-detail', `${r.time ? `${r.time} · ` : ''}${r.outcome}${r.mine && points > 0 ? ` · ${formatPoints(points)} points` : ''}`);
      const face = portrait(lookOf(r.id));
      if (face) li.classList.add('faced');
      li.append(rank, swatch, ...(face ? [face] : []), name, distance, detail);
      items.push(li);
    }
    this.listEl.replaceChildren(...items);
  }
}
