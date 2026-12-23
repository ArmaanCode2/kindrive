// Solo pause panel (Esc): the world stands still behind it. Resume, restart, or back to the start menu.
import { blurInside, button, el, ignoreHeldKeys, signHead } from './dom';

const DRIVING_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export interface PauseActions {
  resume(): void;
  restart(): void;
  mainMenu(): void;
}

export class PausePanel {
  private readonly panel: HTMLDivElement;
  private readonly resumeBtn: HTMLButtonElement;

  constructor(root: HTMLElement, actions: PauseActions) {
    this.panel = el('div', 'panel run-menu');
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Paused');
    this.resumeBtn = button('Resume (Esc)', 'btn primary', () => actions.resume());
    this.resumeBtn.dataset.act = 'pause-resume';
    const restart = button('Restart (R)', 'btn', () => actions.restart());
    restart.dataset.act = 'pause-restart';
    const menu = button('Main menu', 'btn', () => actions.mainMenu());
    menu.dataset.act = 'pause-menu';
    const row = el('div', 'lobby-actions');
    row.append(this.resumeBtn, restart, menu);
    this.panel.append(signHead(el('h2', 'sign-title', 'Paused'), el('p', 'sign-line', 'Traffic and the clock are stopped.')), row);
    // Like the settings gear: a driving key takes the focus out of the panel, so it goes to the game. R restarts,
    // and W held while still paused drives as soon as the pause ends.
    this.panel.addEventListener('keydown', (e) => {
      if (DRIVING_KEYS.has(e.code)) blurInside(this.panel);
    });
    ignoreHeldKeys(this.panel); // Space is the handbrake: held while the panel opens, it must not press Resume
    root.append(this.panel);
  }

  setOpen(open: boolean): void {
    if (open === !this.panel.hidden) return;
    if (!open) blurInside(this.panel);
    this.panel.hidden = !open;
    if (open) this.resumeBtn.focus();
  }
}
