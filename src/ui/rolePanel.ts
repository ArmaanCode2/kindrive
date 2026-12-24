// The run menu (P3), opened with Esc during a run. Players without a car pick a free seat in a car on
// the road, spectate, or ask to drive next run; drivers get "Leave car" behind a confirm step (a
// two-step button, never a blocking browser dialog: the run keeps going). Opening it does not pause the
// run. A small opaque panel, rendered from LobbyView only; player text via textContent.
import { DRIVER_GRACE_MS } from '../net/protocol';
import { blurInside, button, el, ignoreHeldKeys, letRThrough, signHead } from './dom';
import { isRunScreen, type LobbyView } from './lobbyState';
import { renderRolePicker, type RolePickerActions } from './rolePicker';

export interface RolePanelActions extends RolePickerActions {
  leaveCar(): void;
  leaveRoom(): void;
}

/** P4: why the menu opened after a crash: your car crashed with you driving it, or with you riding in it. */
export type CrashKind = 'driver' | 'rider' | null;

const CRASH_TEXT: Record<'driver' | 'rider', string> = {
  driver: "You're out until the next run. Ride along in a car with a free seat, or watch.",
  rider: 'Your car is out until the next run. Ride along in another car, or watch.',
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
  private readonly confirmRow: HTMLDivElement;
  private readonly keepBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly deniedEl: HTMLParagraphElement;
  private openNow = false;
  /** What asks for a second press now. */
  private confirming: 'car' | 'room' | null = null;
  private readonly askEl: HTMLParagraphElement;
  private readonly yesBtn: HTMLButtonElement;
  private readonly roomBtn: HTMLButtonElement;
  private last: LobbyView | null = null;

  constructor(root: HTMLElement, private readonly actions: RolePanelActions) {
    this.panel = el('div', 'panel run-menu');
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'run-menu-title');
    const title = (this.titleEl = el('h2', 'sign-title', 'Run menu'));
    this.titleEl.id = 'run-menu-title';
    this.detailEl = el('p', 'sign-line');
    this.pickerEl = el('div', 'role-picker');

    this.leaveRow = el('div', 'run-menu-leave');
    this.leaveBtn = button('Leave car', 'btn', () => this.askLeave('car'));
    this.leaveBtn.dataset.act = 'leave-car';
    this.leaveRow.append(this.leaveBtn);

    this.confirmRow = el('div', 'run-menu-confirm');
    this.askEl = el('p', 'run-menu-ask');
    this.yesBtn = button('', 'btn danger', () => {
      if (this.confirming === 'room') return this.actions.leaveRoom();
      this.actions.leaveCar();
      this.close();
    });
    this.keepBtn = button('', 'btn', () => {
      const from = this.confirming === 'room' ? this.roomBtn : this.leaveBtn;
      this.confirming = null;
      this.refresh();
      from.focus();
    });
    const confirmButtons = el('div', 'lobby-actions');
    confirmButtons.append(this.yesBtn, this.keepBtn);
    this.confirmRow.append(this.askEl, confirmButtons);

    this.deniedEl = el('p', 'role-denied');
    this.deniedEl.setAttribute('role', 'status');
    const footer = el('div', 'lobby-actions');
    this.backBtn = button('Back to the road (Esc)', 'btn primary', () => this.close());
    this.backBtn.dataset.act = 'close-menu';
    this.roomBtn = button('Leave room', 'btn', () => this.askLeave('room'));
    this.roomBtn.dataset.act = 'leave';
    footer.append(this.backBtn, this.roomBtn);
    this.panel.append(signHead(title, this.detailEl), this.pickerEl, this.leaveRow, this.confirmRow, this.deniedEl, footer);
    letRThrough(this.panel); // the vote to restart, which the hint beside this panel offers
    ignoreHeldKeys(this.panel); // it opens by itself after a crash, maybe with the handbrake (Space) still held
    root.append(this.panel);
  }

  get isOpen(): boolean {
    return this.openNow;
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
  setCrashed(kind: CrashKind): void {
    if (kind === this.crash) return;
    this.crash = kind;
    this.titleEl.textContent = kind ? 'You crashed' : 'Run menu';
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

  private askLeave(what: 'car' | 'room'): void {
    this.confirming = what;
    this.refresh();
    this.keepBtn.focus(); // never the destructive button: Enter or Space must not leave the car by accident
  }

  private refresh(): void {
    const v = this.last;
    if (!v || !v.choices) return;
    const c = v.choices;
    this.panel.hidden = false;
    const status = v.me?.status;
    this.detailEl.textContent = this.crash && !c.canLeaveCar ? CRASH_TEXT[this.crash]
      : c.canLeaveCar
      ? 'The run keeps going while this menu is open.'
      : status === 'riding' ? 'Change seats, watch instead, or take your own car next run.'
      : status === 'out' ? `You're out until the next run (you left your car, or it was away for more than ${DRIVER_GRACE_MS / 1000} s). Ride along or watch meanwhile.`
      : status === 'waiting' ? 'A run is under way. Ride along or watch until the next one.'
      : 'Watch any driver ([ and ] or click a name), ride along, or take your own car next run.';
    // Who is out has no road to go back to.
    this.backBtn.textContent = c.canLeaveCar ? 'Back to the road (Esc)' : status === 'riding' ? 'Keep riding (Esc)' : 'Keep watching (Esc)';
    this.pickerEl.hidden = c.canLeaveCar;
    if (c.canLeaveCar) this.pickerEl.replaceChildren();
    else renderRolePicker(this.pickerEl, c, this.actions, true);
    if (this.confirming === 'car' && !c.canLeaveCar) this.confirming = null; // (it has none any more)
    const room = this.confirming === 'room';
    this.leaveRow.hidden = !c.canLeaveCar || this.confirming !== null;
    this.confirmRow.hidden = this.confirming === null;
    this.roomBtn.hidden = room;
    this.askEl.textContent = room ? 'Leave the room? You need the link to come back.' : "Leave your car? You'll be out until the next run, and can ride with someone or watch meanwhile.";
    this.yesBtn.textContent = room ? 'Leave room' : 'Leave car';
    this.yesBtn.dataset.act = room ? 'leave-room-confirm' : 'leave-car-confirm';
    this.keepBtn.textContent = room ? 'Stay' : 'Keep driving';
    this.keepBtn.dataset.act = room ? 'leave-room-cancel' : 'leave-car-cancel';
    this.deniedEl.hidden = !v.denied;
    this.deniedEl.textContent = v.denied ?? '';
  }
}
