// What only a police chase shows on the page: the runner's boost, when the police may lay spikes, and over the runner a police car is
// after a name that it sees from afar. A file of its own: it comes when the mode is picked. The page is touched only for what changed.
import './chase.css';
import { el } from './dom';

export class ChaseView {
  private readonly root = el('div', 'chase-extra');
  private readonly bar = el('i', 'chase-fill');
  private readonly text = el('span', 'chase-text');
  private readonly last = el('div', 'chase-last');
  private readonly name = el('b', '');
  private readonly far = el('span', '');
  private was = { shown: false, full: false, on: false, level: -1, text: '', name: '', far: '', last: false };

  constructor(parent: HTMLElement) {
    const track = el('i', 'chase-bar');
    track.append(this.bar);
    this.root.append(this.text, track);
    this.root.hidden = this.last.hidden = true;
    this.last.append(this.name, this.far);
    parent.prepend(this.last, this.root);
  }

  /** The bar: `level` 0..1 (below 0: nothing to show), `on`: it is in use, or the spikes are ready. */
  show(level: number, on: boolean, text: string): void {
    const w = this.was, shown = level >= 0, full = level >= 1, l = Math.round(level * 100);
    if (shown !== w.shown) this.root.hidden = !(w.shown = shown);
    if (!shown) return;
    if (l !== w.level) this.bar.style.transform = `scaleX(${(w.level = l) / 100})`;
    if (full !== w.full) this.root.classList.toggle('full', (w.full = full));
    if (on !== w.on) this.root.classList.toggle('on', (w.on = on));
    if (text !== w.text) this.text.textContent = w.text = text;
  }

  /** The runner they are after, at (x, y) of the picture, shares of its size from its top left corner; empty name: nobody. */
  hunt(name: string, far: string, x: number, y: number): void {
    const w = this.was, on = name !== '';
    if (on !== w.last) this.last.hidden = !(w.last = on);
    if (!on) return;
    if (name !== w.name) this.name.textContent = w.name = name;
    if (far !== w.far) this.far.textContent = w.far = far;
    this.last.style.transform = `translate(${(x * innerWidth).toFixed(0)}px, ${(y * innerHeight).toFixed(0)}px) translate(-50%, -100%)`;
  }
}
