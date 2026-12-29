// What only Co-pilot shows over the picture (game/copilot.ts): the team's hearts, the guide's road notes, and the taps on the driver's
// shoulder. (The fog in the driver's windows: render/mist.ts.) A file of its own: it comes when the mode is picked. Set every frame; the page is touched only for what changed.
import './blind.css';
import { HEARTS, type Tap } from '../game/copilot';
import { noteText, RoadNotes } from '../game/roadNotes';
import type { Road } from '../world/road';
import { el, topLines } from './dom';

export interface BlindShown {
  /** What we are in our team; null: we are in none (watching, or the run is over). */
  part: 'driver' | 'guide' | 'rider' | null;
  hearts: number;
  /** One line beside the hearts. */
  line: string;
  /** How late what we see is, ms: a guide has to know, since their word comes as much later. */
  late: number;
  /** For the guide's notes: the road, where the car is, the gate, and how distances are written. */
  road: Road | null;
  z: number;
  gate: number;
  far: (metres: number) => string;
}
/** The notes are read so often, ms. */
const NOTES_EVERY_MS = 200;
/** Later than this a guide reads that it is; no longer once it is less than the second, ms (so the line does not flicker in between). */
const LATE_MS = 500, FINE_MS = 350;
/** Whether the guide is told that their picture is late, from whether they were. */
export const tellsLate = (told: boolean, ms: number): boolean => ms > (told ? FINE_MS : LATE_MS);

const WORDS: Record<Tap, string> = { left: 'Left', right: 'Right', faster: 'Faster', brake: 'Brake' };
const HEART = 'M12 21C7.5 17.7 3.5 14.2 3.5 9.6A4.7 4.7 0 0 1 12 6.9a4.7 4.7 0 0 1 8.500 2.700C20.500 14.200 16.500 17.700 12 21z';
const SVG = 'http://www.w3.org/2000/svg';

export class BlindView {
  private readonly root = el('div', 'blind');
  private readonly team = el('div', 'blind-team');
  private readonly hearts: SVGElement[] = [];
  private readonly lineEl = el('span', 'blind-line');
  private readonly notes = el('div', 'blind-notes');
  private readonly noteEl = el('b', 'blind-note');
  private readonly afterEl = el('span', 'blind-after');
  private readonly dents: Record<Tap, HTMLElement>;
  private readonly was = { hearts: -1, line: '', note: '', after: '', part: '' };
  private readonly ahead = new RoadNotes();
  private notesAt = 0;
  private late = false;
  private readonly timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    const row = el('span', 'blind-hearts');
    for (let i = 0; i < HEARTS; i++) {
      const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
      s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', HEART); s.append(p);
      this.hearts.push(s); row.append(s);
    }
    this.team.append(row, this.lineEl);
    this.notes.append(this.noteEl, this.afterEl);
    this.dents = { left: this.dent('left'), right: this.dent('right'), faster: this.dent('faster'), brake: this.dent('brake') };
    this.root.append(...Object.values(this.dents), this.team);
    this.notes.hidden = true;
    topLines(this.root).append(this.notes);
    parent.prepend(this.root); // (under the speed and all else that stands on the picture)
  }

  private dent(way: Tap): HTMLElement {
    const d = el('div', 'blind-tap', WORDS[way]);
    d.dataset.way = way;
    d.hidden = true;
    return d;
  }

  show(s: Readonly<BlindShown>, now: number): void {
    const w = this.was;
    if (this.root.hidden === (s.part !== null)) this.root.hidden = s.part === null;
    if ((w.part === 'guide') !== (s.part === 'guide')) document.body.classList.toggle('guiding', s.part === 'guide'); // (the short messages make room for the notes)
    if (s.part === null) { w.part = ''; return; }
    if (s.part !== w.part) { this.root.dataset.part = w.part = s.part; this.notes.hidden = s.part !== 'guide'; }
    if (s.hearts !== w.hearts) {
      const lost = w.hearts > s.hearts;
      w.hearts = s.hearts;
      this.hearts.forEach((h, i) => { h.classList.toggle('lost', i >= s.hearts); h.classList.toggle('now', lost && i === s.hearts); });
      this.team.setAttribute('aria-label', `${s.hearts} of ${HEARTS} hearts`);
    }
    this.late = s.part === 'guide' && tellsLate(this.late, s.late);
    const line = this.late ? 'Your picture is late' : s.line;
    if (line !== w.line) this.lineEl.textContent = w.line = line;
    if (s.part !== 'guide' || !s.road || now < this.notesAt) return;
    this.notesAt = now + NOTES_EVERY_MS;
    const a = this.ahead, first = a.list[0], next = a.list[1];
    a.look(s.road, s.z, s.gate);
    const where = (m: number): string => (m < 20 ? 'now' : s.far(Math.round(m / 10) * 10)), note = a.count > 0 ? noteText(first) : 'Straight on';
    const after = a.count === 0 ? '' : a.count > 1 ? `${where(first.at)}, then ${noteText(next).toLowerCase()} in ${s.far(Math.round(next.at / 10) * 10)}` : where(first.at);
    if (note !== w.note) this.noteEl.textContent = w.note = note;
    if (after !== w.after) this.afterEl.textContent = w.after = after;
  }

  /** A tap on the shoulder: seen on that side, or what the guide has just given. */
  tap(way: Tap): void {
    const d = this.dents[way];
    d.hidden = false;
    this.flash(d, 'now', 420, () => { d.hidden = true; });
  }

  private flash(at: HTMLElement, name: string, ms: number, then?: () => void): void {
    const old = this.timers.get(at);
    if (old) clearTimeout(old);
    at.classList.remove(name);
    void at.offsetWidth; // (so that a second one within the first begins anew)
    at.classList.add(name);
    this.timers.set(at, setTimeout(() => { this.timers.delete(at); at.classList.remove(name); then?.(); }, ms));
  }
}
