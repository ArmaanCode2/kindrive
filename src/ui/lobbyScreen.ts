// The lobby (DOM): connecting, the lobby itself and the error screens. Two parts: the game (mode, your car and driver, the road; under
// them what the start waits for and the next step) and the people (who is here, the link, who sits where), which stand beside it on the
// empty road under the cars where the window has room, or else in the same column (lobby.css). Two groups fold away, and their line says
// what is set. During a run every player (driving, riding, spectating, out or waiting) has the run screen instead: the run HUD and the
// Esc run menu. Renders a LobbyView from lobbyState.ts and nothing else; re-rendered on state changes only, and whatever the
// player has open, focused or scrolled to stays. Player text goes in with textContent only.
import './lobby.css';
import type { ModePicker } from './modePicker';
import type { SkyPicker } from './skyPicker';
import { DEFAULT_LOOK } from '../game/characters';
import type { LinkInfo } from '../net/contracts';
import { MAX_PLAYERS, START_DELAY_MS } from '../net/protocol';
import { slotCss } from '../render/playerColors';
import { closeLists } from './carPicker';
import { blurInside, button, el, isolateKeys, signHead } from './dom';
import { allGuided } from '../game/copilot';
import { bumpsIn, CRUISE, hasTeams, modeOf, picksBumping, picksEndless, type RaceChoice } from '../game/race';
import { DEFAULT_TRAFFIC, type TrafficLevel } from '../traffic/conveyor';
import { RANDOM_SKY, type SkyChoice } from '../world/conditions';
import { Fold, hereIn, nextStep, type Question, roadLine, seatAsks, seatLine, type Step } from './lobbyGroups';
import { isRunScreen, playerTag, readyText, roleText, waitLine, type LobbyView } from './lobbyState';
import { linkLight } from './linkLight';
import { portrait } from './lookPicker';
import { renderRolePicker, type RolePickerActions } from './rolePicker';
import { switchPicker } from './switchPicker';

export interface LobbyActions extends RolePickerActions {
  toggleReady(): void;
  /** They said they are ready, and the room hears of it when their page has a road to show. */
  readySoon?(): boolean;
  chooseEndless(on: boolean): void;
  /** The leader removes a player from the lobby. */
  removePlayer(id: number): void;
  /** The leader picks whether the cars can touch. */
  chooseBumping(on: boolean): void;
  leave(): void;
  retry(): void;
  /** How a player is reached (the link light); null: nothing to show. */
  linkInfo(id: number): LinkInfo | null;
}

/** The second press on Remove counts from this long after the first (a double-click must not do both)... */
const CONFIRM_AFTER_MS = 500;
/** ...and the question is taken back after this long. */
const CONFIRM_FOR_MS = 6000;

/** The room answers a wish for another role within this long. */
const ANSWER_MS = 5000;

/** What is said while the start waits for nobody in particular. */
const START_LINE = `The run starts ${START_DELAY_MS / 1000} seconds after everyone is ready.`;
const SEAT_LOST = 'Your seat is gone. Pick another one.';

/** A group that folds away: a button that says what is set, and over it the group (lobby.css): the button stays under the mouse. */
class Group {
  readonly root = el('div', 'fold');
  state = new Fold();
  private readonly head: HTMLButtonElement;
  private readonly line = el('span', 'fold-line');
  private readonly body: HTMLDivElement;

  constructor(id: string, name: string, parts: readonly HTMLElement[]) {
    this.head = button('', 'fold-head', () => {
      const at = this.top;
      this.state.toggle();
      this.draw();
      this.hold(at);
    });
    this.head.dataset.act = `fold-${id}`;
    this.head.append(el('span', 'fold-name', name), ' ', this.line);
    this.body = el('div', 'fold-body');
    this.body.id = `fold-${id}`;
    this.head.setAttribute('aria-controls', this.body.id);
    this.body.append(...parts);
    for (const how of ['click', 'focusin']) this.body.addEventListener(how, () => this.state.use());
    this.root.append(this.head, this.body);
    this.draw();
  }

  private get top(): number {
    return this.head.getBoundingClientRect().top;
  }

  /** Scrolls until the button is where it was: a second click must not land on a seat in a friend's car. (Only after the player's click: a redraw scrolls nowhere.) */
  private hold(at: number): void {
    for (let e = this.root.parentElement; e; e = e.parentElement) {
      e.scrollTop += this.top - at;
      if (e.classList.contains('panel')) return;
    }
  }

  /** `asks` and `point`: see Fold. */
  show(line: string, asks: readonly Question[] = [], point = false): void {
    if (this.line.textContent !== line) this.line.textContent = line;
    this.state.look(asks, point);
    this.draw();
  }

  private draw(): void {
    const open = this.state.open;
    if (this.body.hidden === !open && this.head.getAttribute('aria-expanded') === String(open)) return;
    // (Closed by the room while one is in it: the keyboard stays at this group.)
    if (!open && this.body.contains(document.activeElement)) this.head.focus({ preventScroll: true });
    closeLists(this.body);
    this.body.hidden = !open;
    this.head.setAttribute('aria-expanded', String(open));
  }
}

export class LobbyScreen {
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly detailEl: HTMLParagraphElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly peopleEl: HTMLElement;
  private readonly gameEl: HTMLDivElement;
  private readonly roomEl: HTMLHeadingElement;
  private readonly countEl: HTMLParagraphElement;
  private readonly linkInput: HTMLInputElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly roleEl: HTMLDivElement;
  private readonly deniedEl: HTMLParagraphElement;
  private readonly waitEl: HTMLParagraphElement;
  private readonly readyBtn: HTMLButtonElement;
  private readonly noticeEl: HTMLParagraphElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly bumps = switchPicker('bumping', 'Bumping: your cars can touch', 'A hard hit can crash you. You still drive through friends without a direct link.', (on) => this.actions.chooseBumping(on));
  private readonly respawns = switchPicker('endless', 'Endless respawns', 'Whoever crashes is back on the road a moment later, as often as they like.', (on) => this.actions.chooseEndless(on));
  private readonly seat: Group;
  private readonly road: Group;
  /** The buttons that can be the next step (the one with the seats is made anew all the time: see render). */
  private readonly steps: Readonly<Partial<Record<Step, HTMLButtonElement>>>;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  /** Player whose Remove button was pressed once and asks for the second press; -1 none. */
  private removing = -1;
  private removingAt = 0;
  private last: LobbyView | null = null;
  /** The rows as they are on the page now. */
  private rows = '';
  /** The room, and our part and seat in it, when we last looked; when we asked to only watch; whether a seat is gone without that. */
  private code = '';
  private part = '';
  private leftAt = Number.NEGATIVE_INFINITY;
  private lost = false;
  /** The room was in Co-pilot, where the seats belong to the game. */
  private teams = false;
  /** The link light of each slot: one element for good, moved into every rebuilt row and changed in place. */
  private readonly lights: { root: HTMLSpanElement; shape: HTMLSpanElement; word: HTMLSpanElement; delay: HTMLSpanElement }[] = [];

  constructor(root: HTMLElement, private readonly actions: LobbyActions, private readonly linkFor: (code: string) => string,
    private readonly cars: HTMLElement, private readonly sky: SkyPicker, private readonly race: ModePicker) {
    this.panel = el('div', 'panel lobby');
    this.panel.hidden = true;
    this.titleEl = el('h2', 'sign-title');
    this.detailEl = el('p', 'sign-line');
    this.bannerEl = el('div', 'lobby-banner', 'Connection lost. Reconnecting…');
    this.bannerEl.setAttribute('role', 'status');

    // The people.
    this.roomEl = el('h3', 'room-code');
    this.countEl = el('p', 'lobby-count');
    this.linkInput = el('input', 'input share-link');
    this.linkInput.readOnly = true;
    this.linkInput.setAttribute('aria-label', 'Room link');
    isolateKeys(this.linkInput);
    this.copyBtn = button('Copy link', 'btn', () => this.copyLink());
    this.copyBtn.dataset.act = 'copy';
    const share = el('div', 'share'), room = el('div', 'room');
    room.append(this.roomEl, this.countEl);
    share.append(room, this.linkInput, this.copyBtn);
    this.rosterEl = el('ul', 'roster');
    // A held Enter repeats into the rebuilt Remove button, which must not confirm by itself.
    this.rosterEl.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault(); });
    this.deniedEl = el('p', 'role-denied');
    this.deniedEl.setAttribute('role', 'status');
    this.roleEl = el('div', 'role-picker');
    this.seat = new Group('seat', 'Your seat', [this.deniedEl, race.teams, this.roleEl]);
    this.peopleEl = el('section', 'lobby-people');
    this.peopleEl.setAttribute('aria-label', 'Players');
    this.peopleEl.append(share, el('p', 'lobby-trust', 'Everybody in a room is connected directly, so give the link only to people you trust.'), this.rosterEl, this.seat.root);

    // The game.
    this.road = new Group('road', 'Weather, traffic, bumping, respawns', [sky.root, this.bumps.root, this.respawns.root]);
    this.noticeEl = el('p', 'lobby-notice');
    this.gameEl = el('div', 'lobby-game');
    this.gameEl.append(race.root, cars, this.road.root, this.noticeEl);

    // Who or what the start waits for, over the buttons: always in view, and the only line that is read out when it changes.
    this.waitEl = el('p', 'lobby-wait');
    this.waitEl.setAttribute('role', 'status');
    this.readyBtn = button("I'm ready", 'btn', () => actions.toggleReady());
    this.readyBtn.dataset.act = 'ready';
    const retry = button('Try again', 'btn', () => actions.retry()), reload = button('Reload', 'btn', () => location.reload()), menu = button('Back to menu', 'btn', () => actions.leave());
    retry.dataset.act = 'retry';
    reload.dataset.act = 'reload';
    menu.dataset.act = 'menu';
    this.steps = { copy: this.copyBtn, ready: this.readyBtn, retry, reload, menu };
    this.leaveBtn = button('Leave room', 'btn', () => actions.leave());
    this.leaveBtn.dataset.act = 'leave';
    const foot = el('div', 'lobby-actions foot');
    foot.append(this.waitEl, this.readyBtn, retry, reload, menu, this.leaveBtn);

    this.panel.append(signHead(this.titleEl, this.detailEl), this.bannerEl, this.peopleEl, this.gameEl, foot);
    root.append(this.panel);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const light = { root: el('span', 'link-light'), shape: el('span', 'shape'), word: el('span', 'link-word'), delay: el('span', 'link-delay') };
      light.shape.setAttribute('aria-hidden', 'true');
      light.root.append(light.shape, light.word, light.delay);
      this.lights.push(light);
    }
  }

  /**
   * The link lights, about once a second. Only what changed is written, in place: no row is rebuilt, so keyboard
   * focus and a half-pressed Remove stay as they are, and nothing is read out.
   */
  updateLinks(): void {
    if (this.panel.hidden || this.peopleEl.hidden || !this.last) return;
    for (const p of this.last.players) this.updateLight(p.id);
  }

  private updateLight(id: number): void {
    const light = this.lights[id];
    const info = this.actions.linkInfo(id);
    light.root.hidden = !info;
    if (!info) return;
    const l = linkLight(info);
    // (Two pieces: where there is little room, the word goes from the usual case, a direct link with its delay.)
    const at = l.text.indexOf(', ') + 2, word = at > 1 ? l.text.slice(0, at) : l.text, delay = at > 1 ? l.text.slice(at) : '';
    if (light.word.textContent !== word) light.word.textContent = word;
    if (light.delay.textContent !== delay) light.delay.textContent = delay;
    if (light.root.dataset.color === l.color) return;
    light.root.dataset.color = l.color;
    light.shape.textContent = l.shape;
    light.root.title = l.title;
  }

  get visible(): boolean {
    return !this.panel.hidden;
  }

  /** For somebody who had the focus in what stood here before (lobbyDoor.ts): at the top, where nothing happens by a key. */
  takeFocus(): void {
    this.titleEl.tabIndex = -1;
    this.titleEl.focus({ preventScroll: true });
  }

  hide(): void {
    if (this.panel.hidden) return;
    closeLists(this.panel);
    this.panel.hidden = true;
    this.removing = -1; // (a question from before must not be there for somebody else)
    this.lost = false; // (they have seen it)
    blurInside(this.panel);
  }

  /** `sky`, `race`, `bumping`, `traffic`, `endless`: the choice to show for the next run; the leader's pick may still be on its way to the room. */
  render(v: LobbyView, sky = v.room?.sky ?? RANDOM_SKY, race = v.room?.race ?? CRUISE, bumping = v.room?.bumping ?? false, traffic = v.room?.traffic ?? DEFAULT_TRAFFIC, endless = v.room?.endless ?? false): void {
    if (isRunScreen(v.screen)) {
      this.hide();
      return;
    }
    this.panel.hidden = false;
    const inRoom = v.screen === 'lobby', leads = v.me?.leader ?? false;
    this.bannerEl.hidden = !v.reconnecting || v.screen === 'connecting';
    this.peopleEl.hidden = this.gameEl.hidden = this.waitEl.hidden = this.readyBtn.hidden = !inRoom;
    if (inRoom) this.renderRoom(v, sky, race, bumping, traffic, endless, leads);

    const next = nextStep(v);
    for (const [step, b] of Object.entries(this.steps)) b.classList.toggle('primary', step === next);
    this.roleEl.querySelector('[data-act="role-drive"]')?.classList.toggle('primary', next === 'drive');
    this.steps.retry!.hidden = v.error?.action !== 'retry';
    this.steps.reload!.hidden = v.error?.action !== 'reload';
    this.steps.menu!.hidden = v.screen !== 'error';
    this.leaveBtn.hidden = v.screen === 'error';
    this.leaveBtn.textContent = v.screen === 'connecting' ? 'Cancel' : 'Leave room';

    const [title, detail] = inRoom ? ['Lobby', leads ? 'You are the leader: pick the game.' : 'The leader picks the game.']
      : v.screen === 'connecting' ? [`Joining room ${v.code}…`, v.reconnecting ? 'Reconnecting to the room server.' : 'Connecting to the room server.']
      : [v.error?.title ?? 'Something went wrong', v.error?.detail ?? ''];
    this.titleEl.textContent = title;
    this.detailEl.textContent = detail;
  }

  private renderRoom(v: LobbyView, sky: Readonly<SkyChoice>, race: Readonly<RaceChoice>, bumping: boolean, traffic: TrafficLevel, endless: boolean, leads: boolean): void {
    if (v.code !== this.code) { // (another room: nothing of the last one stays)
      this.code = v.code;
      this.part = '';
      this.leftAt = Number.NEGATIVE_INFINITY;
      this.lost = false;
      this.removing = -1;
      this.seat.state = new Fold();
      this.road.state = new Fold();
    }
    const mode = modeOf(race), here = hereIn(v), teams = hasTeams(mode), own = mode === 'copilot' ? null : traffic; // (Co-pilot has light traffic of its own)
    this.roomEl.textContent = `Room ${v.code}`;
    this.countEl.textContent = `${v.players.length}/${MAX_PLAYERS} players${v.ready && !v.ready.blocked ? ` · ${readyText(v.ready)}` : ''}`;
    this.linkInput.value = this.linkFor(v.code);
    this.renderRoster(v);

    this.race.show(race, leads, v.players.reduce((n, p) => n + (p.role === 'driver' ? 1 : 0), 0), v.players.length, allGuided(v.players.filter((p) => p.connected && !p.away)), endless);
    // A car is for who drives; what one looks like, for everybody.
    (this.cars.firstElementChild as HTMLElement).hidden = v.me?.role !== 'driver';
    this.sky.show(sky, own, leads);
    this.bumps.show(bumping, leads);
    this.bumps.root.hidden = !picksBumping(race); // (Pass the Bomb is played with bumps and comebacks: there is nothing to pick)
    this.respawns.show(endless, leads);
    this.respawns.root.hidden = !picksEndless(race); // (the other modes live from crashes, or have what is usual)
    this.road.show(roadLine(sky, own, bumpsIn(race, bumping), mode, (endless && picksEndless(race)) || mode === 'bomb' ? ['endless respawns'] : []));

    this.watchSeat(v);
    if (v.choices) renderRolePicker(this.roleEl, v.choices, this.seatActions, false);
    const denied = v.denied ?? (this.lost ? SEAT_LOST : '');
    if (this.deniedEl.textContent !== denied) this.deniedEl.textContent = denied;
    this.deniedEl.hidden = denied === '';
    this.seat.show(seatLine(v, mode), seatAsks(v, mode, this.lost), teams);

    this.noticeEl.hidden = !v.notice;
    this.noticeEl.textContent = v.notice ?? '';
    const soon = this.actions.readySoon?.() ?? false, wait = soon ? 'You are ready as soon as the road is.' : waitLine(v.ready, v.me, here) || START_LINE;
    if (this.waitEl.textContent !== wait) this.waitEl.textContent = wait;
    this.waitEl.classList.toggle('calm', wait === START_LINE);
    this.readyBtn.textContent = v.me?.ready || soon ? 'Cancel ready' : here < 2 ? 'Start alone' : "I'm ready";
  }

  private readonly seatActions: RolePickerActions = {
    chooseRole: (role, seat) => { this.leftAt = role === 'spectator' ? performance.now() : Number.NEGATIVE_INFINITY; this.lost = false; this.actions.chooseRole(role, seat); },
  };

  /** A seat one had and has not given up: the friend drives no more, or somebody else sits there now. (A wish may never have gone out, or change nothing: it counts for a moment only.) */
  private watchSeat(v: LobbyView): void {
    const { role = '', seat = null } = v.me ?? {}, part = seat ? `${role} ${seat.car} ${seat.seat}` : role, teams = v.room !== null && hasTeams(modeOf(v.room.race));
    if (part !== this.part) {
      this.lost = this.part.startsWith('passenger') && role === 'spectator' && performance.now() - this.leftAt > ANSWER_MS && (teams || !this.teams); // (after Co-pilot everybody is back at what they had chosen)
      this.leftAt = Number.NEGATIVE_INFINITY;
      this.part = part;
    }
    this.teams = teams;
    if (v.denied) this.leftAt = Number.NEGATIVE_INFINITY;
  }

  private renderRoster(v: LobbyView): void {
    this.last = v;
    if (!v.canRemove || !v.players.some((p) => p.id === this.removing)) this.removing = -1;
    const mine = v.me?.id;
    const key = JSON.stringify([mine, v.canRemove, this.removing, v.players.map((p) => [p.id, p.nickname, p.connected, p.look, p.leader, p.wins, roleText(v.room, p), playerTag(p, 'lobby')])]);
    if (key === this.rows) { for (const p of v.players) this.updateLight(p.id); return; }
    this.rows = key;
    // The rows are made anew: keyboard focus stays on the same player's button.
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && this.rosterEl.contains(active) ? active.dataset.player : undefined;
    this.rosterEl.replaceChildren(...v.players.map((p) => {
      const li = el('li', p.connected ? 'roster-row' : 'roster-row offline'), name = el('span', 'name', p.nickname);
      name.title = p.nickname; // (a long one is cut off)
      const face = portrait(p.look ?? DEFAULT_LOOK), swatch = el('span', 'swatch'), top = el('div', 'roster-line'), below = el('div', 'roster-line more');
      (face ?? swatch).style.setProperty('--slot', slotCss(p.id)); // (the colour of their car)
      // The first line is the name and whether they are ready: all else would cut long names short.
      const tag = playerTag(p, 'lobby');
      top.append(name, el('span', tag === 'ready' ? 'tag ready' : tag === 'away' ? 'tag away' : 'tag', tag));
      if (p.id === mine) below.append(el('span', 'you', 'you'));
      if (p.leader) {
        const lead = el('span', 'leader', '★');
        lead.append(el('span', 'leader-word', ' leader'));
        lead.title = 'Room leader';
        below.append(lead);
      }
      below.append(el('span', p.role === 'driver' ? 'role usual' : 'role', roleText(v.room, p)));
      if (p.wins) below.append(el('span', 'wins', p.wins === 1 ? '1 win' : `${p.wins} wins`));
      this.updateLight(p.id);
      below.append(this.lights[p.id].root);
      if (v.canRemove && p.id !== mine) below.append(this.removeButton(p.id, p.nickname));
      li.append(face ?? swatch, top, below);
      return li;
    }));
    if (focused !== undefined) this.rosterEl.querySelector<HTMLElement>(`[data-player="${focused}"]`)?.focus({ preventScroll: true });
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
