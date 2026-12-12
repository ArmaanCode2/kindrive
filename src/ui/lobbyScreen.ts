// Lobby screens (DOM): connecting, the lobby itself (share link, roster with ready states and the
// leader mark, Ready toggle), "run in progress, you join next run", "you're out until the next run",
// restart progress, and the error screens. Renders a LobbyView from lobbyState.ts and nothing else;
// re-rendered on state changes only. Player text goes in with textContent only.
import { MAX_PLAYERS, START_DELAY_MS, DRIVER_GRACE_MS } from '../net/protocol';
import { slotCss } from '../render/playerColors';
import { blurInside, button, el, isolateKeys } from './dom';
import { playerTag, readyText, restartText, roleText, type LobbyView } from './lobbyState';
import { renderRolePicker, type RolePickerActions } from './rolePicker';

export interface LobbyActions extends RolePickerActions {
  toggleReady(): void;
  toggleRestart(): void;
  leave(): void;
  retry(): void;
}


export class LobbyScreen {
  private readonly panel: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly detailEl: HTMLParagraphElement;
  private readonly bannerEl: HTMLDivElement;
  private readonly shareRow: HTMLDivElement;
  private readonly linkInput: HTMLInputElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly countEl: HTMLDivElement;
  private readonly rosterEl: HTMLUListElement;
  private readonly roleSection: HTMLDivElement;
  private readonly roleTitle: HTMLDivElement;
  private readonly roleEl: HTMLDivElement;
  private readonly deniedEl: HTMLParagraphElement;
  private readonly restartRow: HTMLDivElement;
  private readonly restartEl: HTMLParagraphElement;
  private readonly restartBtn: HTMLButtonElement;
  private readonly readyBtn: HTMLButtonElement;
  private readonly noticeEl: HTMLParagraphElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private readonly menuBtn: HTMLButtonElement;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: HTMLElement, private readonly actions: LobbyActions, private readonly linkFor: (code: string) => string) {
    this.panel = el('div', 'panel lobby');
    this.panel.hidden = true;
    this.titleEl = el('h2', 'lobby-title');
    this.detailEl = el('p', 'lobby-detail');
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

    this.countEl = el('div', 'lobby-count');
    this.rosterEl = el('ul', 'roster');

    this.roleSection = el('div', 'role-section');
    this.roleTitle = el('div', 'role-title');
    this.roleEl = el('div', 'role-picker');
    this.deniedEl = el('p', 'role-denied');
    this.deniedEl.setAttribute('role', 'status');
    this.roleSection.append(this.roleTitle, this.roleEl, this.deniedEl);

    this.restartRow = el('div', 'lobby-restart');
    this.restartEl = el('p', 'lobby-restart-text');
    this.restartBtn = button('Press restart', 'btn', () => actions.toggleRestart());
    this.restartBtn.dataset.act = 'restart';
    this.restartRow.append(this.restartEl, this.restartBtn);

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
    actionsRow.append(this.readyBtn, this.retryBtn, this.reloadBtn, this.menuBtn, this.leaveBtn);

    this.panel.append(
      this.titleEl, this.detailEl, this.bannerEl, this.shareRow, this.countEl, this.rosterEl,
      this.roleSection, this.restartRow, this.noticeEl, actionsRow,
    );
    root.append(this.panel);
  }

  get visible(): boolean {
    return !this.panel.hidden;
  }

  hide(): void {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    blurInside(this.panel);
  }

  render(v: LobbyView): void {
    if (v.screen === 'run') {
      this.hide();
      return;
    }
    this.panel.hidden = false;
    const inRoom = v.screen === 'lobby' || v.screen === 'waiting' || v.screen === 'out';
    this.bannerEl.hidden = !v.reconnecting;
    this.shareRow.hidden = !inRoom;
    this.linkInput.value = this.linkFor(v.code);
    this.countEl.hidden = !inRoom;
    const ready = v.ready && v.screen === 'lobby' ? ` · ${readyText(v.ready)}` : '';
    this.countEl.textContent = `Room ${v.code} · ${v.players.length}/${MAX_PLAYERS} players${ready}`;
    this.rosterEl.hidden = !inRoom;
    if (inRoom) this.renderRoster(v);
    else this.rosterEl.replaceChildren();
    const showRoles = inRoom && !!v.choices;
    this.roleSection.hidden = !showRoles;
    if (showRoles && v.choices) {
      this.roleTitle.textContent = v.screen === 'lobby' ? 'Your seat' : 'Ride or watch until the next run';
      renderRolePicker(this.roleEl, v.choices, this.actions, v.screen !== 'lobby');
    } else {
      this.roleEl.replaceChildren();
    }
    this.deniedEl.hidden = !v.denied;
    this.deniedEl.textContent = v.denied ?? '';
    this.noticeEl.hidden = !v.notice;
    this.noticeEl.textContent = v.notice ?? '';

    const showRestart = (v.screen === 'waiting' || v.screen === 'out') && !!v.restart;
    this.restartRow.hidden = !showRestart;
    if (showRestart && v.restart) {
      const r = v.restart;
      const waiting = r.waitingFor.length ? ` · waiting for ${r.waitingFor.join(', ')}` : '';
      this.restartEl.textContent = `${restartText(r)}${waiting}`;
      this.restartBtn.textContent = r.youPressed ? 'Take back restart' : 'Press restart';
    }

    this.readyBtn.hidden = v.screen !== 'lobby';
    if (v.me) {
      this.readyBtn.textContent = v.me.ready ? 'Cancel ready' : "I'm ready";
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
        this.detailEl.textContent = `Send friends the link. The run starts ${START_DELAY_MS / 1000} seconds after everyone is ready.`;
        break;
      case 'waiting':
        this.titleEl.textContent = 'Run in progress';
        this.detailEl.textContent = 'Ride with a driver or watch until the next run. It starts when every connected player has pressed restart (R).';
        break;
      case 'out':
        this.titleEl.textContent = "You're out until the next run";
        this.detailEl.textContent = `You left your car, or it was away for more than ${DRIVER_GRACE_MS / 1000} seconds. Ride or watch meanwhile; press restart (R) to vote for a new run.`;
        break;
      case 'error':
        this.titleEl.textContent = v.error?.title ?? 'Something went wrong';
        this.detailEl.textContent = v.error?.detail ?? '';
        break;
    }
  }

  private renderRoster(v: LobbyView): void {
    const running = v.screen !== 'lobby';
    const rows: HTMLLIElement[] = [];
    for (const p of v.players) {
      const li = el('li', p.connected ? 'roster-row' : 'roster-row offline');
      const swatch = el('span', 'swatch');
      swatch.style.background = slotCss(p.id);
      const name = el('span', 'name', p.nickname);
      li.append(swatch, name);
      if (p.id === v.me?.id) li.append(el('span', 'you', 'you'));
      if (p.leader) {
        const lead = el('span', 'leader', '★ leader');
        lead.title = 'Room leader';
        li.append(lead);
      }
      if (!running) li.append(el('span', 'role', roleText(v.room, p)));
      const tag = playerTag(p, running ? 'run' : 'lobby');
      li.append(el('span', tag === 'ready' ? 'tag ready' : tag === 'away' ? 'tag away' : 'tag', tag));
      rows.push(li);
    }
    this.rosterEl.replaceChildren(...rows);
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
