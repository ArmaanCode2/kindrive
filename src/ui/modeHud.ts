// What the modes with rules of their own say while you drive: a warning in the middle, big and small line, and coloured
// edges of the picture that everybody notices without reading. Set every frame; the page is touched only for what changed.
import { el } from './dom';

/** What it is about: it gives the colour of the edges. */
export type Alarm = '' | 'last' | 'police' | 'chase';

export class ModeHud {
  private readonly edge = el('div', 'mode-edge');
  private readonly warn = el('div', 'mode-warn');
  private readonly bigEl = el('b', 'mode-big');
  private readonly smallEl = el('span', 'mode-small');
  private alarm: Alarm = '';
  private hurry = false;
  private big = '';
  private small = '';

  constructor(root: HTMLElement) {
    this.edge.hidden = this.warn.hidden = true;
    this.warn.setAttribute('role', 'status');
    this.warn.append(this.bigEl, this.smallEl);
    root.append(this.edge, this.warn);
  }

  /** `hurry`: there is not much time any more (the edges get brighter and beat). An empty alarm hides everything. */
  show(alarm: Alarm, hurry = false, big = '', small = ''): void {
    if (alarm !== this.alarm) {
      this.alarm = alarm;
      this.edge.hidden = this.warn.hidden = alarm === '';
      this.edge.dataset.alarm = this.warn.dataset.alarm = alarm;
      document.body.classList.toggle('warned', alarm !== ''); // (the short messages over the road make room)
    }
    if (alarm === '') return;
    if (hurry !== this.hurry) {
      this.hurry = hurry;
      this.edge.classList.toggle('hurry', hurry);
      this.warn.classList.toggle('hurry', hurry);
    }
    if (big !== this.big) this.bigEl.textContent = this.big = big;
    if (small !== this.small) this.smallEl.textContent = this.small = small;
  }
}
