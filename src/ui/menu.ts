// Start menu: Solo drive, Create room, Join with code. A small opaque panel over the running scene.
// Nicknames are only ever written with textContent / input values, never as HTML.
import { MAX_NICKNAME, ROOM_CODE_LENGTH } from '../net/protocol';
import { closeLists } from './carPicker';
import { blurInside, button, el, isolateKeys } from './dom';
import { cleanNickname, normalizeRoomCode } from './identity';

export interface MenuActions {
  solo(): void;
  create(nickname: string): void;
  join(code: string, nickname: string): void;
  /** The name is being typed: it stands on the car already. */
  named(nickname: string): void;
  /** The best solo drive on this computer as a line of text; empty: none yet. */
  best(): string;
}

/** The name goes onto the car this long after the last letter, ms: each time the whole picture of the plates goes to the graphics card. */
const TYPED_MS = 100;

export class StartMenu {
  private readonly panel: HTMLDivElement;
  private readonly nicknameInput: HTMLInputElement;
  private readonly homeRow: HTMLDivElement;
  private readonly bestEl: HTMLParagraphElement;
  private readonly joinRow: HTMLDivElement;
  private readonly codeInput: HTMLInputElement;
  private readonly statusEl: HTMLParagraphElement;
  /** What is wrong with the name, right under it. */
  private readonly nameEl: HTMLParagraphElement;
  private readonly codeLabel: HTMLLabelElement;
  private readonly joinBtn: HTMLButtonElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly taglineEl: HTMLParagraphElement;
  /** Weather, time of day, traffic and endless respawns: for solo runs; in a room the leader picks them. */
  private readonly alone: readonly HTMLElement[];

  constructor(root: HTMLElement, private readonly actions: MenuActions, nickname: string, cars: HTMLElement, ...alone: HTMLElement[]) {
    this.panel = el('div', 'panel menu');
    this.panel.hidden = true;
    const sign = el('div', 'sign');
    this.taglineEl = el('p', 'sign-line');
    sign.append(el('h1', 'sign-title big', 'KinDrive'), this.taglineEl);

    const nickLabel = el('label', 'field');
    this.nicknameInput = el('input', 'input');
    this.nicknameInput.maxLength = MAX_NICKNAME;
    this.nicknameInput.setAttribute('autocomplete', 'nickname');
    this.nicknameInput.spellcheck = false;
    this.nicknameInput.placeholder = 'What friends call you';
    this.nicknameInput.value = nickname;
    this.nameEl = el('p', 'field-error');
    this.nameEl.id = 'name-error';
    this.nameEl.setAttribute('role', 'status');
    this.nicknameInput.setAttribute('aria-describedby', this.nameEl.id);
    let typed: ReturnType<typeof setTimeout> | undefined;
    this.nicknameInput.addEventListener('input', () => {
      this.nameEl.textContent = '';
      clearTimeout(typed);
      typed = setTimeout(() => this.actions.named(cleanNickname(this.nicknameInput.value)), TYPED_MS);
    });
    nickLabel.append(el('span', 'field-label', 'Nickname'), this.nicknameInput, this.nameEl);

    this.homeRow = el('div', 'menu-actions');
    const solo = this.button('Solo drive', 'btn primary', () => this.actions.solo());
    solo.dataset.act = 'solo';
    const create = this.button('Create room', 'btn', () => this.submitCreate());
    create.dataset.act = 'create';
    const joinWithCode = this.button('Join with code', 'btn', () => this.showJoin());
    joinWithCode.dataset.act = 'join-code';
    this.bestEl = el('p', 'menu-best');
    const rooms = el('div', 'menu-actions row');
    rooms.append(create, joinWithCode);
    this.homeRow.append(solo, rooms);

    this.joinRow = el('div', 'menu-join');
    this.joinRow.hidden = true;
    this.codeLabel = el('label', 'field');
    this.codeInput = el('input', 'input code');
    this.codeInput.maxLength = ROOM_CODE_LENGTH + 2;
    this.codeInput.autocomplete = 'off';
    this.codeInput.spellcheck = false;
    this.codeInput.placeholder = 'ABC234';
    this.codeInput.addEventListener('input', () => {
      this.codeInput.value = this.codeInput.value.toUpperCase();
    });
    this.codeLabel.append(el('span', 'field-label', 'Room code'), this.codeInput);
    const joinButtons = el('div', 'menu-actions row');
    this.joinBtn = this.button('Join', 'btn primary', () => this.submitJoin());
    this.joinBtn.dataset.act = 'join';
    const back = this.button('Back', 'btn', () => this.showHome());
    back.dataset.act = 'back';
    joinButtons.append(this.joinBtn, back);
    this.joinRow.append(this.codeLabel, joinButtons);

    this.statusEl = el('p', 'menu-status');
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.hidden = true;

    this.alone = alone;
    // A room link is often opened on a phone first: say at once what is missing there.
    const note = el('p', 'lobby-banner', 'Driving needs a keyboard or a gamepad. Open this page on a computer.');
    note.hidden = !(matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
    this.panel.append(sign, note, nickLabel, cars, ...alone, this.homeRow, this.bestEl, this.joinRow, this.statusEl);
    root.append(this.panel);

    for (const input of [this.nicknameInput, this.codeInput]) {
      isolateKeys(input);
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || this.joinBtn.disabled) return; // (busy)
        if (this.joinRow.hidden) this.submitCreate(); // (a name is for a room only)
        else this.submitJoin();
      });
    }
  }

  get visible(): boolean {
    return !this.panel.hidden;
  }

  /** The start menu is open and has nothing else to say. */
  get atHome(): boolean {
    return this.visible && !this.homeRow.hidden && !this.statusEl.textContent;
  }

  get status(): string | null {
    return this.statusEl.textContent || null;
  }

  /** The best drive as it is now, in the units chosen now. */
  showBest(): void {
    const best = this.homeRow.hidden ? '' : this.actions.best() || 'Drive with W A S D or a gamepad. Esc: menu.';
    this.bestEl.textContent = best;
    this.bestEl.hidden = !best;
  }

  showHome(): void {
    this.panel.hidden = false;
    this.homeRow.hidden = false;
    this.showBest();
    this.joinRow.hidden = true;
    for (const e of this.alone) e.hidden = false;
    this.taglineEl.textContent = 'An endless highway, alone or with friends.';
    this.setBusy(false);
    this.setStatus(null);
  }

  /** The join panel. With the code of a link (/r/CODE) there is only the name left to say. */
  showJoin(code = ''): void {
    this.panel.hidden = false;
    this.homeRow.hidden = true;
    this.bestEl.hidden = true;
    this.joinRow.hidden = false;
    for (const e of this.alone) e.hidden = true;
    this.taglineEl.textContent = code ? `Join your friends in room ${code}.` : 'Drive with your friends: ask them for the code of their room.';
    this.setBusy(false);
    this.codeLabel.hidden = code !== '';
    if (code) this.codeInput.value = code;
    this.setStatus(null);
    if (!this.nicknameInput.value) this.nicknameInput.focus();
    else (code ? this.joinBtn : this.codeInput).focus();
  }

  hide(): void {
    closeLists(this.panel);
    this.panel.hidden = true;
    this.setBusy(false);
    blurInside(this.panel);
  }

  /** Disable the buttons while a room is being created. */
  setBusy(busy: boolean, text: string | null = null): void {
    for (const b of this.buttons) b.disabled = busy;
    if (busy) this.setStatus(text);
  }

  setStatus(text: string | null, error = false): void {
    this.statusEl.textContent = text ?? '';
    this.statusEl.hidden = !text;
    this.statusEl.classList.toggle('error', error);
  }

  private readNickname(): string | null {
    const nickname = cleanNickname(this.nicknameInput.value);
    if (!nickname) {
      this.nameEl.textContent = 'Pick a nickname first, so friends know which car is yours.';
      this.nicknameInput.focus();
      return null;
    }
    this.nicknameInput.value = nickname;
    return nickname;
  }

  private submitCreate(): void {
    const nickname = this.readNickname();
    if (nickname) this.actions.create(nickname);
  }

  private submitJoin(): void {
    const nickname = this.readNickname();
    if (!nickname) return;
    const code = normalizeRoomCode(this.codeInput.value);
    if (!code) {
      this.setStatus(`Room codes are ${ROOM_CODE_LENGTH} letters and digits, like ABC234.`, true);
      this.codeInput.focus();
      return;
    }
    this.actions.join(code, nickname);
  }

  private button(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const b = button(text, className, onClick);
    this.buttons.push(b);
    return b;
  }
}
