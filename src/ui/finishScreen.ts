// The big text of a finish (game/finishShow.ts), over a dark band that leans a little. It comes at a stroke, then drifts almost
// unnoticed. On Low the page also makes the picture pale and dark, as nothing else does there (picture.ts has no last pass then).
import { el } from './dom';

export class FinishScreen {
  private readonly root = el('div', 'finish');
  private readonly bigEl = el('b', 'finish-big');
  private readonly smallEl = el('span', 'finish-small');
  private readonly shade = el('div', 'finish-shade');
  private shown = false;
  private during = false;
  private small = '';
  private dark = 0;

  /** `onKey`: a key, a click or a tap while the text is there. */
  constructor(parent: HTMLElement, onKey: () => void) {
    this.root.hidden = this.shade.hidden = true;
    this.root.setAttribute('role', 'status');
    this.root.append(el('i', 'finish-band'), this.bigEl, this.smallEl);
    parent.append(this.shade, this.root);
    document.addEventListener('keydown', (e) => { if (this.shown && !e.repeat && !['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) onKey(); });
    document.addEventListener('pointerdown', () => { if (this.shown) onKey(); });
  }

  /** While the picture is the finish, nothing else stands on it. */
  hush(on: boolean): void {
    if (on === this.during) return;
    this.during = on;
    document.body.classList.toggle('finishing', on);
  }

  /** The text comes. `calm`: it only appears. */
  show(big: string, small: string, won: boolean, calm: boolean): void {
    this.bigEl.textContent = big;
    this.smallEl.textContent = this.small = small;
    this.root.classList.toggle('won', won);
    this.root.classList.toggle('calm', calm);
    this.root.classList.remove('going');
    this.root.hidden = false;
    this.shown = true;
  }

  /** The small line, when the room has said more. */
  tell(small: string): void {
    if (this.shown && small !== this.small) this.smallEl.textContent = this.small = small;
  }

  /** The text goes: softly, or with the picture it stood on. */
  hide(atOnce = false): void {
    if (!this.shown && !atOnce) return;
    this.shown = false;
    if (atOnce) this.root.hidden = true; else this.root.classList.add('going');
  }

  /** Low: how dark the picture is, 0..1. */
  shadeTo(dark: number): void {
    const d = Math.round(dark * 40) / 40;
    if (d === this.dark) return;
    this.dark = d;
    this.shade.hidden = d === 0;
    this.shade.style.opacity = String(d);
  }
}
