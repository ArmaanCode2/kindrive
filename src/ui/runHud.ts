// In-run multiplayer HUD: the countdown (top centre) and a small roster with each player's car colour,
// restart progress and connection state (top right). Opaque and small. The countdown is set every
// frame but touches the DOM only when its text changes; the roster renders on room changes only.
// P3: a line saying whose car you ride in or whom you watch, and, while spectating, the drivers' names
// are buttons that switch the camera to them.
import { ordinal } from '../game/race';
import type { Placed } from '../game/raceRun';
import type { SpeedUnits } from '../game/settings';
import { slotCss } from '../render/playerColors';
import { el } from './dom';
import { hasCar, isRunScreen, nextChoice, playerTag, restartText, type LobbyView } from './lobbyState';
import { choiceName } from './modePicker';
import { formatDistance, formatRaceTime, formatRunTime } from './results';

/** A race as it stands (raceRun.ts). `me`: whose place is shown, ours or that of the car we ride in or watch. */
export interface RaceShown {
  order: readonly Placed[];
  count: number;
  me: number;
  /** The race's length, m, its time so far, ms, and how long it still goes on at the latest, ms (NaN: nobody is through the gate). */
  length: number;
  timeMs: number;
  endsInMs: number;
  /** Another mode's own words instead of the way left and the time (empty: those of a race), and the line under them. */
  left: string;
  right: string;
  note: string;
  /** And instead of the place ("2nd", "of 3"), and per slot of the number in the list (null: the places). */
  place: string;
  of: string;
  tags: readonly string[] | null;
}
const RACE_EVERY_MS = 200;

export class RunHud {
  /** A spectator clicked a driver's name. */
  onPickTarget: (id: number) => void = () => {};
  private readonly countdownEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly viewerEl: HTMLDivElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly restartEl: HTMLDivElement;
  private readonly nextEl: HTMLDivElement;
  private readonly voteEl: HTMLDivElement;
  private readonly raceEl: HTMLDivElement;
  private readonly placeEl: HTMLElement;
  private readonly ofEl: HTMLSpanElement;
  private readonly leftEl: HTMLSpanElement;
  private readonly timeEl: HTMLSpanElement;
  private readonly noteEl: HTMLDivElement;
  private raceNext = 0;
  /** The rows of the roster by player, for places and gaps. */
  private readonly rows = new Map<number, { li: HTMLLIElement; place: HTMLSpanElement; gap: HTMLSpanElement }>();
  private readonly texts = new Map<HTMLElement, string>();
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
    this.nextEl = el('div', 'run-next');
    this.voteEl = el('div', '');
    this.restartEl.append(this.nextEl, this.voteEl);
    this.panelEl.append(this.bannerEl, this.viewerEl, this.rosterEl, this.restartEl);
    this.raceEl = el('div', 'run-race');
    this.raceEl.hidden = true;
    this.placeEl = el('b', 'race-place');
    this.ofEl = el('span', 'race-of');
    this.leftEl = el('span', 'race-left');
    this.timeEl = el('span', 'race-time');
    this.noteEl = el('div', 'race-note');
    const line = el('div', 'race-line');
    line.append(this.placeEl, this.ofEl, this.leftEl, this.timeEl);
    this.raceEl.append(line, this.noteEl);
    root.append(this.countdownEl, this.raceEl, this.panelEl);
  }

  /** "3", "2", "1", "Go!" or "" (hidden). */
  setCountdown(label: string): void {
    if (label === this.countdown) return;
    this.countdown = label;
    this.countdownEl.textContent = label;
    this.countdownEl.hidden = label === '';
  }

  /** The race five times a second: place, way left and time at the top, places and gaps in the list. Null: no race. */
  race(r: RaceShown | null, units: SpeedUnits, now: number): void {
    if (!r || this.panelEl.hidden) {
      if (!this.raceEl.hidden) { this.raceEl.hidden = true; this.raceNext = 0; for (const row of this.rows.values()) this.text(row.place, ''), this.text(row.gap, ''); }
      return;
    }
    if (now < this.raceNext) return;
    this.raceNext = now + RACE_EVERY_MS;
    let mine: Placed | null = null, place = 0;
    for (let i = 0; i < r.count; i++) if (r.order[i].id === r.me) { mine = r.order[i]; place = i + 1; }
    const shown = mine !== null && r.timeMs >= 0 && this.countdown === '';
    if (this.raceEl.hidden === shown) this.raceEl.hidden = !shown;
    if (mine) {
      this.text(this.placeEl, r.place || ordinal(place));
      this.text(this.ofEl, r.place ? r.of : `of ${r.count}`);
      this.text(this.leftEl, r.left || (mine.ms === null ? `${formatDistance(mine.left, units)} to go` : 'finished'));
      this.text(this.timeEl, r.right || (mine.ms === null ? formatRunTime(r.timeMs) : formatRaceTime(mine.ms)));
    }
    const ends = r.note ? r.note : Number.isFinite(r.endsInMs) ? `The race ends in ${Math.ceil(r.endsInMs / 1000)} s` : '';
    this.text(this.noteEl, ends);
    if (this.noteEl.hidden !== (ends === '')) this.noteEl.hidden = ends === '';
    // The list in the order of places; whoever is out stays below.
    for (let i = 0, before: Element | null = null; i < r.count; i++) {
      const p = r.order[i], row = this.rows.get(p.id);
      if (!row) continue;
      if (this.rosterEl.children[i] !== row.li && !row.li.contains(document.activeElement)) this.rosterEl.insertBefore(row.li, before ? before.nextElementSibling : this.rosterEl.firstElementChild);
      before = row.li;
      this.text(row.place, r.tags ? r.tags[p.id] : String(i + 1));
      const apart = mine ? (p.share - mine.share) * r.length : 0;
      this.text(row.gap, p.ms !== null ? formatRaceTime(p.ms) : p.id === r.me || !mine || mine.ms !== null ? '' : `${apart >= 0 ? '+' : '-'}${Math.abs(apart) < 1000 ? `${Math.round(Math.abs(apart))} m` : formatDistance(Math.abs(apart), units)}`);
    }
  }

  /** Only what changed touches the page. */
  private text(at: HTMLElement, text: string): void {
    if (this.texts.get(at) === text) return;
    this.texts.set(at, text);
    at.textContent = text;
  }

  /** "Riding with Ann · Front seat" / "Watching Ben", or "" (hidden). */
  setViewer(text: string): void {
    if (text === this.viewer) return;
    this.viewer = text;
    this.viewerEl.textContent = text;
    this.viewerEl.hidden = text === '';
  }

  /** Whether R is a vote now (police who can go back to the chase do that with it). */
  votes(on: boolean): void { if (this.voteEl.hidden === on) this.voteEl.hidden = !on; }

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
    this.rows.clear();
    this.texts.clear();
    this.raceNext = 0;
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
      const place = el('span', 'place'), gap = el('span', 'gap');
      li.append(place, swatch, name, tag, gap);
      this.rows.set(p.id, { li, place, gap });
      rows.push(li);
    }
    this.rosterEl.replaceChildren(...rows);
    if (focusedId !== undefined) this.rosterEl.querySelector<HTMLElement>(`[data-id="${focusedId}"]`)?.focus();
    const r = view.restart, next = nextChoice(view.room);
    // The leader has picked another mode for the next run: that is what the vote is about.
    this.nextEl.hidden = next === null;
    this.nextEl.textContent = next ? `Next run: ${choiceName(next)}` : '';
    if (r && r.pressed > 0) {
      this.voteEl.textContent = `${restartText(r)}${r.youPressed ? ' · R to take back' : ' · R to join'}`;
    } else {
      this.voteEl.textContent = next ? 'R: vote to start it' : ''; // (R and Esc stand in the run menu, and with the keys at the start)
    }
  }
}
