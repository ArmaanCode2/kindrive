// The big text of a finish (game/finishShow.ts), over a dark band that leans a little. It comes at a stroke, then drifts almost
// unnoticed. On Low the page also blurs the picture and makes it pale and dark: there is no last pass there to do it (picture.ts), and
// the browser does it for less than can be measured, also on a weak graphics chip.
import type { Mood } from '../game/finishShow';
import { el } from './dom';

export class FinishScreen {
  private readonly root = el('div', 'finish');
  private readonly bigEl = el('b', 'finish-big');
  private readonly smallEl = el('span', 'finish-small');
  private readonly shade = el('div', 'finish-shade');
  private shown = false;
  private during = false;
  private small = '';
  private step = 0;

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

  /** Low: the picture on `canvas` as `mood` says (null: as it is). In steps too small to be seen: the page is not touched for every picture. */
  soften(canvas: HTMLElement, mood: Readonly<Mood> | null): void {
    const step = mood === null ? 0 : 1 + Math.round(mood.blur * 60) + 100 * Math.round(mood.dark * 40) + 10_000 * Math.round(mood.colour * 40) + 1_000_000 * Math.round(mood.warm * 20);
    if (step === this.step) return;
    this.step = step;
    if (mood === null) { canvas.style.filter = ''; this.shade.hidden = true; return; }
    const blur = (mood.blur * 0.95).toFixed(2); // (in hundredths of the window's height: as soft on every screen)
    canvas.style.filter = `${mood.blur > 0.01 ? `blur(${blur}vh) ` : ''}saturate(${mood.colour.toFixed(2)})${mood.warm > 0 ? ` sepia(${(0.22 * mood.warm).toFixed(2)})` : ''}`;
    this.shade.hidden = mood.dark === 0;
    this.shade.style.opacity = mood.dark.toFixed(3);
  }
}
