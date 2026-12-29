// The run menu (P3), opened with Esc during a run. Players without a car pick a free seat in a car on
// the road, spectate, or ask to drive next run; drivers get "Leave car" behind a confirm step (a
// two-step button, never a blocking browser dialog: the run keeps going). Everybody can vote for a new run here as with R, and the
// leader picks what it will be. Opening it does not pause the run. A small opaque panel, rendered from LobbyView only (and the
// leader's own pick on its way to the room); player text via textContent.
import { GUIDE_SEAT } from '../game/copilot';
import { modeOf, sameRace, type RaceChoice } from '../game/race';
import { DRIVER_GRACE_MS } from '../net/protocol';
import { blurInside, button, el, ignoreHeldKeys, letRThrough, signHead } from './dom';
import { hasCar, isRunScreen, type LobbyView } from './lobbyState';
import { MODE_NAMES, type ModePicker } from './modePicker';
import { renderRolePicker, type RolePickerActions } from './rolePicker';

export interface RolePanelActions extends RolePickerActions {
  leaveCar(): void;
  leaveRoom(): void;
  /** What R does. */
  vote(): void;
  /** Whether that is a vote for a new run now, soon (the countdown), or something else. */
  voting(): 'now' | 'soon' | 'none';
  /** What the next run will be, as the leader has picked it. */
  nextRace(): Readonly<RaceChoice> | null;
}

/** P4: why the menu opened after a crash: your car crashed with you driving it, or with you riding in it, or it did and comes back by itself. */
export type CrashKind = 'driver' | 'rider' | 'back' | null;

const CRASH_TEXT: Record<'driver' | 'rider' | 'back', string> = {
  driver: "You're out until the next run. Ride along in a car with a free seat, or watch.",
  rider: 'Your car is out until the next run. Ride along in another car, or watch.',
  back: 'Your car is back on the road in a moment, and you are in it.',
};

export class RolePanel {
  /** Called whenever the menu closes; `byPlayer` is false when it closed by itself (the run ended). */
  onClose: (byPlayer: boolean) => void = () => {};
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly detailEl: HTMLParagraphElement;
  private crash: CrashKind = null;
  private readonly pickerEl: HTMLDivElement;
  private readonly leaveRow: HTMLDivElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly voteBtn: HTMLButtonElement;
  private readonly nextEl: HTMLDivElement;
  private readonly nextLine: HTMLParagraphElement;
  private readonly confirmRow: HTMLDivElement;
  private readonly keepBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly deniedEl: HTMLParagraphElement;
  private openNow = false;
  /** What asks for a second press now. */
  private confirming: 'car' | 'room' | 'seat' | null = null;
  /** What whoever has the pedals (Two Drivers) picked instead, until they have said yes. */
  private wanted: (() => void) | null = null;
  private readonly askEl: HTMLParagraphElement;
  private readonly yesBtn: HTMLButtonElement;
  private readonly roomBtn: HTMLButtonElement;
  private last: LobbyView | null = null;

  /** `next`: what the leader picks for the next run (the small modePicker). */
  constructor(root: HTMLElement, private readonly actions: RolePanelActions, private readonly next: ModePicker) {
    this.panel = el('div', 'panel run-menu');
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'run-menu-title');
    const title = (this.titleEl = el('h2', 'sign-title', 'Run menu'));
    this.titleEl.id = 'run-menu-title';
    this.detailEl = el('p', 'sign-line');
    this.pickerEl = el('div', 'role-picker');

    this.nextEl = el('div', 'run-menu-next');
    this.nextLine = el('p', 'run-menu-ask');
    this.nextEl.append(next.root, this.nextLine);
    this.letGo(this.nextEl);

    this.leaveRow = el('div', 'lobby-actions');
    this.voteBtn = button('', 'btn', () => {
      if (actions.voting() === 'now') actions.vote(); // (the police may have fallen behind since the button was drawn)
      this.backBtn.focus(); // (not on this one: Space, the handbrake, would take the vote back)
    });
    this.voteBtn.dataset.act = 'vote';
    this.leaveBtn = button('Leave car', 'btn', () => this.askLeave('car'));
    this.leaveBtn.dataset.act = 'leave-car';
    this.leaveRow.append(this.voteBtn, this.leaveBtn);

    this.confirmRow = el('div', 'run-menu-confirm');
    this.askEl = el('p', 'run-menu-ask');
    this.yesBtn = button('', 'btn danger', () => {
      if (this.confirming === 'room') return this.actions.leaveRoom();
      if (this.confirming === 'seat') this.wanted?.();
      else this.actions.leaveCar();
      this.close();
    });
    this.keepBtn = button('', 'btn', () => {
      const from = this.confirming === 'room' ? this.roomBtn : this.confirming === 'seat' ? this.backBtn : this.leaveBtn;
      this.confirming = null;
      this.refresh();
      from.focus();
    });
    const confirmButtons = el('div', 'lobby-actions');
    confirmButtons.append(this.yesBtn, this.keepBtn);
    this.confirmRow.append(this.askEl, confirmButtons);

    this.deniedEl = el('p', 'role-denied');
    this.deniedEl.setAttribute('role', 'status');
    const footer = el('div', 'lobby-actions foot');
    this.backBtn = button('Back to the road (Esc)', 'btn primary', () => this.close());
    this.backBtn.dataset.act = 'close-menu';
    this.roomBtn = button('Leave room', 'btn', () => this.askLeave('room'));
    this.roomBtn.dataset.act = 'leave';
    footer.append(this.backBtn, this.roomBtn);
    this.panel.append(signHead(title, this.detailEl), this.pickerEl, this.nextEl, this.leaveRow, this.confirmRow, this.deniedEl, footer);
    letRThrough(this.panel); // the vote to restart, which the hint beside this panel offers
    ignoreHeldKeys(this.panel); // it opens by itself after a crash, maybe with the handbrake (Space) still held
    root.append(this.panel);
  }

  /**
   * The choices for the next run keep their keys to themselves, and a list with the focus would change with every arrow key: once
   * something is picked the focus goes back to where it was when the menu opened. Not under somebody who goes through a
   * list with the arrow keys. R is the vote and Esc closes the menu from in here too.
   */
  private letGo(part: HTMLElement): void {
    let stepping = false;
    part.addEventListener('pointerdown', () => { stepping = false; });
    part.addEventListener('keydown', (e) => {
      stepping = !e.altKey && /^(Arrow|Page|Home|End|Key)/.test(e.code);
      if (e.code !== 'KeyR' && e.code !== 'Escape' || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); // (R would pick "Race")
      e.stopPropagation();
      if (e.code === 'Escape') this.close();
      else if (!e.repeat) this.actions.vote();
    }, true);
    part.addEventListener('change', () => { if (!stepping) this.backBtn.focus(); });
    // ("Skip this mode": Space, the handbrake, must not skip the next one as well.)
    part.addEventListener('click', (e) => { if (e.target instanceof HTMLButtonElement) this.backBtn.focus(); });
  }

  get isOpen(): boolean {
    return this.openNow;
  }

  /** What R does changes without a word from the room: looked at about once a second. */
  tick(): void {
    if (this.openNow) this.showVote();
  }

  private showVote(): void {
    const can = this.actions.voting(), text = this.last?.me?.restart ? 'Take back your vote (R)' : 'Vote for a new run (R)';
    this.voteBtn.hidden = can === 'none';
    this.voteBtn.disabled = can === 'soon';
    if (this.voteBtn.textContent !== text) this.voteBtn.textContent = text;
    this.leaveRow.hidden = this.confirming !== null || (this.voteBtn.hidden && this.leaveBtn.hidden);
  }

  /** Esc: open (only during a run) or close. */
  toggle(view: LobbyView | null): void {
    if (this.openNow) this.close();
    else this.open(view);
  }

  /** Open on a run screen, keyboard focus on the safe choice ("Back to the road"). */
  open(view: LobbyView | null): void {
    if (this.openNow || !view || !isRunScreen(view.screen)) return;
    this.openNow = true;
    this.confirming = null;
    this.render(view);
    this.backBtn.focus();
  }

  /** `byPlayer`: false when the menu closes by itself (the run ended or the run screen went away). */
  close(byPlayer = true): void {
    if (!this.openNow) return;
    this.openNow = false;
    this.confirming = null;
    this.setCrashed(null);
    blurInside(this.panel);
    this.panel.hidden = true;
    this.onClose(byPlayer);
  }

  /** Open with the crash wording. */
  get isCrashMenu(): boolean {
    return this.openNow && this.crash !== null;
  }

  /** P4: crash wording ("You crashed") until the menu closes; null for the ordinary run menu. */
  setCrashed(kind: CrashKind, title = 'You crashed'): void {
    if (kind) this.titleEl.textContent = title;
    if (kind === this.crash) return;
    this.crash = kind;
    if (!kind) this.titleEl.textContent = 'Run menu';
    this.panel.classList.toggle('low', kind !== null);
    if (this.openNow) this.refresh();
  }

  /** Re-render on state changes; closes by itself when the run screen goes away (run over, left the car). */
  render(view: LobbyView | null): void {
    this.last = view;
    if (!this.openNow) return;
    if (!view || !isRunScreen(view.screen) || !view.choices) {
      this.close(false);
      return;
    }
    this.refresh();
  }

  /** Two Drivers: nobody goes on without one of the team. */
  private get endsAll(): boolean {
    const v = this.last, me = v?.me, run = v?.room?.phase === 'running' ? v.room.run : null;
    if (!run || !me) return false;
    const d = v!.players.find((p) => p.id === (me.status === 'riding' ? me.seat?.car : me.id));
    return d !== undefined && hasCar(d) && !d.finish && v!.room!.play?.duo?.some((t) => t.slot === d.id && t.crew.includes(me.id)) === true;
  }

  /** The same for a seat given up: whoever has the pedals. */
  private get endsBySeat(): boolean { return this.endsAll && this.last?.me?.status === 'riding' && this.last.me.seat?.seat === GUIDE_SEAT; }

  /** What the picker does: looked at when it is clicked, since its buttons outlive a run. */
  private readonly picks: RolePickerActions = {
    chooseRole: (role, seat) => {
      const mine = this.last?.me?.seat;
      if (role === 'driver' || !this.endsBySeat || (role === 'passenger' && seat?.car === mine?.car && seat?.seat === mine?.seat)) return this.actions.chooseRole(role, seat);
      this.wanted = () => this.actions.chooseRole(role, seat);
      this.askLeave('seat');
    },
  };

  private askLeave(what: 'car' | 'room' | 'seat'): void {
    this.confirming = what;
    this.refresh();
    this.keepBtn.focus(); // never the destructive button: Enter or Space must not leave the car by accident
  }

  private refresh(): void {
    const v = this.last;
    if (!v || !v.choices) return;
    const c = v.choices;
    this.panel.hidden = false;
    const status = v.me?.status, all = this.endsAll;
    this.detailEl.textContent = this.crash && !c.canLeaveCar ? CRASH_TEXT[this.crash]
      : c.canLeaveCar
      ? 'The run keeps going while this menu is open.'
      : status === 'riding' ? this.endsBySeat ? 'You have the pedals. Without you the game ends for everybody.' : 'Change seats, watch instead, or take your own car next run.'
      : status === 'out' ? `You're out until the next run (you left your car, or it was away for more than ${DRIVER_GRACE_MS / 1000} s). Ride along or watch meanwhile.`
      : status === 'waiting' ? 'A run is under way. Ride along or watch until the next one.'
      : 'Watch any driver ([ and ] or click a name), ride along, or take your own car next run.';
    // Who is out has no road to go back to.
    this.backBtn.textContent = c.canLeaveCar ? 'Back to the road (Esc)' : status === 'riding' ? 'Keep riding (Esc)' : 'Keep watching (Esc)';
    this.pickerEl.hidden = c.canLeaveCar;
    if (c.canLeaveCar) this.pickerEl.replaceChildren();
    else renderRolePicker(this.pickerEl, c, this.picks, true);
    if (this.confirming === 'car' && !c.canLeaveCar || this.confirming === 'seat' && !this.endsBySeat) this.confirming = null; // (it has none any more)
    const room = this.confirming === 'room', seat = this.confirming === 'seat';
    this.leaveBtn.hidden = !c.canLeaveCar;
    this.showVote();
    const race = this.actions.nextRace() ?? v.room?.race, here = v.players.reduce((n, p) => n + (p.connected ? 1 : 0), 0);
    this.nextEl.hidden = !v.me?.leader || !race || this.confirming !== null;
    if (race && v.me?.leader) {
      this.next.show(race, true, here, here, true);
      // (The picker says only "Party night". R plays the same round again, unless the leader has picked or skipped to another one.)
      const mode = MODE_NAMES[modeOf(race)], again = v.room?.run && sameRace(race, v.room.run.race);
      this.nextLine.textContent = !race.party ? 'Everybody presses R to start it.' : again ? `Everybody presses R to play ${mode} again.` : `Next is ${mode}. Everybody presses R to start it.`;
    }
    this.confirmRow.hidden = this.confirming === null;
    this.roomBtn.hidden = room;
    this.askEl.textContent = room ? `Leave the room? ${all ? 'The game ends for everybody then. ' : ''}You need the link to come back.`
      : all ? `${seat ? 'Leave your seat' : 'Leave your car'}? The game ends for everybody then.`
      : "Leave your car? You'll be out until the next run, and can ride with someone or watch meanwhile.";
    this.yesBtn.textContent = room ? 'Leave room' : seat ? 'Leave seat' : 'Leave car';
    this.yesBtn.dataset.act = room ? 'leave-room-confirm' : seat ? 'leave-seat-confirm' : 'leave-car-confirm';
    this.keepBtn.textContent = room || seat ? 'Stay' : 'Keep driving';
    this.keepBtn.dataset.act = room ? 'leave-room-cancel' : seat ? 'leave-seat-cancel' : 'leave-car-cancel';
    this.deniedEl.hidden = !v.denied;
    this.deniedEl.textContent = v.denied ?? '';
  }
}
