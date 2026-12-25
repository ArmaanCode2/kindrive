// Lobby screens (DOM): connecting, the lobby itself (share link, roster with ready states, roles and
// the leader mark, the role picker, Ready toggle) and the error screens. During a run every player
// (driving, riding, spectating, out or waiting) has the run screen instead: the run HUD and the Esc run
// menu. Renders a LobbyView from lobbyState.ts and nothing else; re-rendered on state changes only.
// Player text goes in with textContent only.
import type { BumpPicker } from './bumpPicker';
import type { ModePicker } from './modePicker';
import type { SkyPicker } from './skyPicker';
import { DEFAULT_LOOK } from '../game/characters';
import type { LinkInfo } from '../net/contracts';
import { MAX_PLAYERS, START_DELAY_MS } from '../net/protocol';
import { slotCss } from '../render/playerColors';
import { closeLists } from './carPicker';
import { blurInside, button, el, isolateKeys, signHead } from './dom';
import { allGuided } from '../game/copilot';
import { modeOf, picksEndless } from '../game/race';
import { DEFAULT_TRAFFIC } from '../traffic/conveyor';
import { isRunScreen, playerTag, readyText, roleText, waitLine, type LobbyView } from './lobbyState';
import { linkLight } from './linkLight';
import { portrait } from './lookPicker';
import { renderRolePicker, type RolePickerActions } from './rolePicker';
import { switchPicker } from './switchPicker';

export interface LobbyActions extends RolePickerActions {
  toggleReady(): void;
  chooseEndless(on: boolean): void;
  /** The leader removes a player from the lobby. */
  removePlayer(id: number): void;
  leave(): void;
  retry(): void;
  /** How a player is reached (the link light); null: nothing to show. */
  linkInfo(id: number): LinkInfo | null;
}


/** The second press on Remove counts from this long after the first (a double-click must not do both)... */
const CONFIRM_AFTER_MS = 500;
/** ...and the question is taken back after this long. */
const CONFIRM_FOR_MS = 6000;

export class LobbyScreen {
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly detailEl: HTMLParagraphElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly shareRow: HTMLDivElement;
  private readonly linkInput: HTMLInputElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly trustEl: HTMLParagraphElement;
  private readonly countEl: HTMLDivElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly roleSection: HTMLDivElement;
  private readonly roleTitle: HTMLDivElement;
  private readonly roleEl: HTMLDivElement;
  private readonly deniedEl: HTMLParagraphElement;
  private readonly waitEl: HTMLParagraphElement;
  private readonly readyBtn: HTMLButtonElement;
  private readonly noticeEl: HTMLParagraphElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private readonly menuBtn: HTMLButtonElement;
  private readonly respawns = switchPicker('endless', 'Endless respawns', 'Whoever crashes is back on the road a moment later, as often as they like.', (on) => this.actions.chooseEndless(on));
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  /** Player whose Remove button was pressed once and asks for the second press; -1 none. */
  private removing = -1;
  private removingAt = 0;
  private last: LobbyView | null = null;
  private seatsFirst = false;
  /** The link light of each slot: one element for good, moved into every rebuilt row and changed in place. */
  private readonly lights: { root: HTMLSpanElement; shape: HTMLSpanElement; text: HTMLSpanElement }[] = [];

  constructor(root: HTMLElement, private readonly actions: LobbyActions, private readonly linkFor: (code: string) => string,
    private readonly cars: HTMLElement, private readonly sky: SkyPicker, private readonly race: ModePicker, private readonly bumps: BumpPicker) {
    this.panel = el('div', 'panel lobby');
    this.panel.hidden = true;
    this.titleEl = el('h2', 'sign-title');
    this.detailEl = el('p', 'sign-line');
    this.bannerEl = el('div', 'lobby-banner', 'Connection lost. Reconnecting…');
    this.bannerEl.setAttribute('role', 'status');

    this.shareRow = el('div', 'share');
    this.linkInput = el('input', 'input share-link');
    this.linkInput.readOnly = true;
    this.linkInput.setAttribute('aria-label', 'Room link');
    isolateKeys(this.linkInput);
    this.copyBtn = button('Copy link', 'btn', () => this.copyLink());
    this.copyBtn.dataset.act = 'copy';
    this.shareRow.append(this.linkInput, this.copyBtn);
    this.trustEl = el('p', 'lobby-count', 'Everybody in a room is connected directly, so give the link only to people you trust.');

    this.countEl = el('div', 'lobby-count');
    this.rosterEl = el('ul', 'roster');
    // A held Enter repeats into the rebuilt Remove button, which must not confirm by itself.
    this.rosterEl.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });

    this.roleSection = el('div', 'role-section');
    this.roleTitle = el('div', 'role-title');
    this.roleEl = el('div', 'role-picker');
    this.deniedEl = el('p', 'role-denied');
    this.deniedEl.setAttribute('role', 'status');
    this.roleSection.append(this.roleTitle, this.roleEl, this.deniedEl);
    // Who or what the start waits for: over the buttons, which are always in view.
    this.waitEl = el('p', 'lobby-wait');
    this.waitEl.setAttribute('role', 'status');

    this.readyBtn = button('Ready', 'btn primary', () => actions.toggleReady());
    this.readyBtn.dataset.act = 'ready';
    this.noticeEl = el('p', 'lobby-notice');

    const actionsRow = el('div', 'lobby-actions');
    this.retryBtn = button('Try again', 'btn primary', () => actions.retry());
    this.retryBtn.dataset.act = 'retry';
    this.reloadBtn = button('Reload', 'btn primary', () => location.reload());
    this.reloadBtn.dataset.act = 'reload';
    this.menuBtn = button('Back to menu', 'btn', () => actions.leave());
    this.menuBtn.dataset.act = 'menu';
    this.leaveBtn = button('Leave room', 'btn', () => actions.leave());
    this.leaveBtn.dataset.act = 'leave';
    actionsRow.append(this.waitEl, this.readyBtn, this.retryBtn, this.reloadBtn, this.menuBtn, this.leaveBtn);

    this.panel.append(
      signHead(this.titleEl, this.detailEl), this.bannerEl, this.shareRow, this.trustEl, this.countEl, this.rosterEl,
      race.root, bumps.root, this.respawns.root, cars, sky.root, this.roleSection, this.noticeEl, actionsRow,
    );
    root.append(this.panel);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const light = { root: el('span', 'link-light'), shape: el('span', 'shape'), text: el('span', 'link-text') };
      light.shape.setAttribute('aria-hidden', 'true');
      light.root.append(light.shape, light.text);
      this.lights.push(light);
    }
  }

  /**
   * The link lights, about once a second. Only what changed is written, in place: no row is rebuilt, so keyboard
   * focus and a half-pressed Remove stay as they are, and nothing is read out.
   */
  updateLinks(): void {
    if (this.panel.hidden || this.rosterEl.hidden || !this.last) return;
    for (const p of this.last.players) this.updateLight(p.id);
  }

  private updateLight(id: number): void {
    const light = this.lights[id];
    const info = this.actions.linkInfo(id);
    light.root.hidden = !info;
    if (!info) return;
    const l = linkLight(info);
    if (light.text.textContent !== l.text) light.text.textContent = l.text;
    if (light.root.dataset.color === l.color) return;
    light.root.dataset.color = l.color;
    light.shape.textContent = l.shape;
    light.root.title = l.title;
  }

  get visible(): boolean {
    return !this.panel.hidden;
  }

  hide(): void {
    if (this.panel.hidden) return;
    closeLists(this.panel);
    this.panel.hidden = true;
    blurInside(this.panel);
  }

  /** `sky`, `race`, `bumping`, `traffic`, `endless`: the choice to show for the next run; the leader's pick may still be on its way to the room. */
  render(v: LobbyView, sky = v.room?.sky, race = v.room?.race, bumping = v.room?.bumping ?? false, traffic = v.room?.traffic ?? DEFAULT_TRAFFIC, endless = v.room?.endless ?? false): void {
    if (isRunScreen(v.screen)) {
      this.hide();
      return;
    }
    this.panel.hidden = false;
    const inRoom = v.screen === 'lobby';
    this.bannerEl.hidden = !v.reconnecting;
    this.shareRow.hidden = this.trustEl.hidden = !inRoom;
    this.linkInput.value = this.linkFor(v.code);
    this.countEl.hidden = !inRoom;
    const ready = v.ready && !v.ready.blocked ? ` · ${readyText(v.ready)}` : '';
    this.countEl.textContent = `Room ${v.code} · ${v.players.length}/${MAX_PLAYERS} players${ready}`;
    const here = v.players.reduce((n, p) => n + (p.connected ? 1 : 0), 0), alone = inRoom && here < 2, wait = inRoom ? waitLine(v.ready, v.me, here) : '';
    this.waitEl.hidden = wait === '';
    if (this.waitEl.textContent !== wait) this.waitEl.textContent = wait;
    // In Co-pilot the seats are what one needs first.
    const seatsFirst = race !== undefined && modeOf(race) === 'copilot';
    if (seatsFirst !== this.seatsFirst) { this.seatsFirst = seatsFirst; (seatsFirst ? this.race.root : this.sky.root).after(this.roleSection); }
    this.rosterEl.hidden = !inRoom;
    if (inRoom) this.renderRoster(v);
    else this.rosterEl.replaceChildren();
    const showRoles = inRoom && !!v.choices;
    this.roleSection.hidden = !showRoles;
    // A car is for who drives; what one looks like, for everybody.
    this.cars.hidden = !showRoles;
    (this.cars.firstElementChild as HTMLElement).hidden = v.choices?.role !== 'driver';
    this.sky.root.hidden = this.race.root.hidden = this.bumps.root.hidden = !(inRoom && v.room);
    if (race) this.race.show(race, v.me?.leader ?? false, v.players.reduce((n, p) => n + (p.role === 'driver' ? 1 : 0), 0), v.players.length, allGuided(v.players));
    if (sky) this.sky.show(sky, seatsFirst ? null : traffic, v.me?.leader ?? false); // (Co-pilot has light traffic of its own)
    this.bumps.show(bumping, v.me?.leader ?? false);
    this.respawns.show(endless, v.me?.leader ?? false);
    this.respawns.root.hidden = this.bumps.root.hidden || !race || !picksEndless(race); // (the other modes live from crashes, or have what is usual)
    if (showRoles && v.choices) {
      this.roleTitle.textContent = 'Your seat';
      renderRolePicker(this.roleEl, v.choices, this.actions, false);
    } else {
      this.roleEl.replaceChildren();
    }
    this.deniedEl.hidden = !v.denied;
    this.deniedEl.textContent = v.denied ?? '';
    this.noticeEl.hidden = !v.notice;
    this.noticeEl.textContent = v.notice ?? '';

    this.readyBtn.hidden = v.screen !== 'lobby';
    if (v.me) {
      this.readyBtn.textContent = v.me.ready ? 'Cancel ready' : alone ? 'Start alone' : "I'm ready";
      // The brightest button is what one does next: call the friends, then say one is ready.
      this.readyBtn.classList.toggle('primary', !v.me.ready && !alone);
      this.copyBtn.classList.toggle('primary', alone && !v.me.ready);
      this.readyBtn.setAttribute('aria-pressed', String(v.me.ready));
    }
    this.retryBtn.hidden = v.error?.action !== 'retry';
    this.reloadBtn.hidden = v.error?.action !== 'reload';
    this.menuBtn.hidden = v.screen !== 'error';
    this.leaveBtn.hidden = v.screen === 'error';
    this.leaveBtn.textContent = v.screen === 'connecting' ? 'Cancel' : 'Leave room';

    switch (v.screen) {
      case 'connecting':
        this.titleEl.textContent = `Joining room ${v.code}…`;
        this.detailEl.textContent = v.reconnecting ? 'Reconnecting to the room server.' : 'Connecting to the room server.';
        this.bannerEl.hidden = true;
        break;
      case 'lobby':
        this.titleEl.textContent = 'Lobby';
        this.detailEl.textContent = v.me?.leader === false ? "The leader picks the game. Press I'm ready when you are."
          : `Send friends the link. The run starts ${START_DELAY_MS / 1000} seconds after everyone is ready.`;
        break;
      case 'error':
        this.titleEl.textContent = v.error?.title ?? 'Something went wrong';
        this.detailEl.textContent = v.error?.detail ?? '';
        break;
    }
  }

  private renderRoster(v: LobbyView): void {
    this.last = v;
    const running = v.screen !== 'lobby';
    if (!v.canRemove || !v.players.some((p) => p.id === this.removing)) this.removing = -1;
    // Every room message rebuilds the rows: keyboard focus stays on the same player's button.
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && this.rosterEl.contains(active) ? active.dataset.player : undefined;
    const rows: HTMLLIElement[] = [];
    for (const p of v.players) {
      const li = el('li', p.connected ? 'roster-row' : 'roster-row offline');
      const line = el('div', 'roster-line');
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(p.id);
      const name = el('span', 'name', p.nickname);
      const face = portrait(p.look ?? DEFAULT_LOOK);
      line.append(swatch, ...(face ? [face] : []), name);
      if (p.id === v.me?.id) line.append(el('span', 'you', 'you'));
      if (p.leader) {
        const lead = el('span', 'leader', '★ leader');
        lead.title = 'Room leader';
        line.append(lead);
      }
      if (p.wins) line.append(el('span', 'wins', p.wins === 1 ? '1 win' : `${p.wins} wins`));
      if (!running) line.append(el('span', 'role', roleText(v.room, p)));
      const tag = playerTag(p, running ? 'run' : 'lobby');
      line.append(el('span', tag === 'ready' ? 'tag ready' : tag === 'away' ? 'tag away' : 'tag', tag));
      if (v.canRemove && p.id !== v.me?.id) line.append(this.removeButton(p.id, p.nickname));
      this.updateLight(p.id);
      li.append(line, this.lights[p.id].root); // the light on its own line: names stay readable
      rows.push(li);
    }
    this.rosterEl.replaceChildren(...rows);
    if (focused !== undefined) this.rosterEl.querySelector<HTMLElement>(`[data-player="${focused}"]`)?.focus();
  }

  /** Two presses (never a blocking browser dialog): "Remove", then "Really remove?". */
  private removeButton(id: number, nickname: string): HTMLButtonElement {
    const asking = this.removing === id;
    const b = button(asking ? 'Really remove?' : 'Remove', asking ? 'btn small danger' : 'btn small', () => {
      if (!asking) {
        const at = (this.removingAt = performance.now());
        this.removing = id;
        if (this.last) this.renderRoster(this.last);
        setTimeout(() => {
          if (this.removing < 0 || this.removingAt !== at) return;
          this.removing = -1;
          if (this.last && !this.panel.hidden) this.renderRoster(this.last);
        }, CONFIRM_FOR_MS);
        return;
      }
      if (performance.now() - this.removingAt < CONFIRM_AFTER_MS) return;
      this.removing = -1;
      this.actions.removePlayer(id);
      if (this.last) this.renderRoster(this.last);
    });
    b.dataset.act = asking ? 'remove-confirm' : 'remove';
    b.dataset.player = String(id);
    b.setAttribute('aria-label', asking ? `Really remove ${nickname} from the room?` : `Remove ${nickname} from the room`);
    return b;
  }

  private copyLink(): void {
    const link = this.linkInput.value;
    const done = (ok: boolean) => {
      this.copyBtn.textContent = ok ? 'Copied' : 'Select and copy';
      if (this.copyTimer) clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => { this.copyBtn.textContent = 'Copy link'; }, 1600);
    };
    // navigator.clipboard only exists in secure contexts; fall back to selecting the field.
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(link).then(() => done(true), () => done(this.copyBySelection()));
    } else {
      done(this.copyBySelection());
    }
  }

  private copyBySelection(): boolean {
    this.linkInput.focus();
    this.linkInput.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}
