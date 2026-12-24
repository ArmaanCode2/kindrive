// What only Co-pilot shows (game/copilot.ts): the cloth over the driver's eyes, the team's hearts, the guide's road notes, and the taps on
// the driver's shoulder. A file of its own: it comes when the mode is picked. Set every frame; the page is touched only for what changed.
import './blind.css';
import { HEARTS, PEEK_MS, type Tap } from '../game/copilot';
import { noteText, RoadNotes } from '../game/roadNotes';
import type { Road } from '../world/road';
import { el } from './dom';

export type Cloth = 'normal' | 'thin' | 'thick';

export interface BlindShown {
  /** What we are in our team; null: we are in none (watching, or the run is over). */
  part: 'driver' | 'guide' | 'rider' | null;
  /** The cloth is over our eyes, and which one. */
  covered: boolean;
  cloth: Cloth;
  /** Where the road begins and ends in the picture, shares of its height from the top: that is what it covers. */
  top: number;
  bottom: number;
  /** Sideways push in the car, -1..1: the cloth gives a little. */
  sway: number;
  hearts: number;
  /** One line beside the hearts. */
  line: string;
  /** For the guide's notes: the road, where the car is, the gate, and how distances are written. */
  road: Road | null;
  z: number;
  gate: number;
  far: (metres: number) => string;
}
/** The notes are read so often, ms. */
const NOTES_EVERY_MS = 200;

const WORDS: Record<Tap, string> = { left: 'Left', right: 'Right', faster: 'Faster', brake: 'Brake' };
const HEART = 'M12 21C7.5 17.7 3.5 14.2 3.5 9.6A4.7 4.7 0 0 1 12 6.9a4.7 4.7 0 0 1 8.500 2.700C20.500 14.200 16.500 17.700 12 21z';
const SVG = 'http://www.w3.org/2000/svg';

/** A red cotton cloth, close to the eyes: folds, a coarse weave, and edges that are out of focus. */
function paintCloth(): HTMLCanvasElement {
  const c = document.createElement('canvas'), w = (c.width = 1024), h = (c.height = 384), g = c.getContext('2d')!;
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#5a1518'); base.addColorStop(0.45, '#7a1f22'); base.addColorStop(1, '#4a1114');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // Folds that run from the knot at one side to the other: light on their backs, dark between them.
  for (let i = 0; i < 9; i++) {
    const y = (h * (i + 0.6)) / 9, bow = 16 * Math.sin(i * 2.1), thick = 16 + 12 * ((i * 7) % 3), fold = (dy: number, color: string, wide: number): void => {
      g.strokeStyle = color; g.lineWidth = wide; g.beginPath(); g.moveTo(-20, y + dy + 0.3 * bow);
      g.bezierCurveTo(w * 0.3, y + dy + bow, w * 0.65, y + dy - bow, w + 20, y + dy + 0.5 * bow); g.stroke();
    };
    fold(thick * 0.6, 'rgb(30 4 6 / 34%)', thick); fold(-thick * 0.2, 'rgb(190 70 66 / 13%)', thick * 0.7);
  }
  // The weave.
  g.fillStyle = 'rgb(0 0 0 / 11%)'; for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1.5, h);
  g.fillStyle = 'rgb(255 220 210 / 4%)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);
  return c;
}

export class BlindView {
  private readonly root = el('div', 'blind');
  private readonly cloth = el('div', 'blind-cloth');
  private readonly band = el('div', 'blind-band');
  private readonly team = el('div', 'blind-team');
  private readonly hearts: SVGElement[] = [];
  private readonly lineEl = el('span', 'blind-line');
  private readonly notes = el('div', 'blind-notes');
  private readonly noteEl = el('b', 'blind-note');
  private readonly afterEl = el('span', 'blind-after');
  private readonly dents: Record<Tap, HTMLElement>;
  private readonly was = { covered: false, cloth: '', top: Number.NaN, bottom: Number.NaN, sway: Number.NaN, hearts: -1, line: '', note: '', after: '', part: '' };
  private readonly ahead = new RoadNotes();
  private notesAt = 0;
  private readonly timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    this.cloth.setAttribute('aria-hidden', 'true');
    // (Its ends hang down beside the eyes: nobody steers by the side window.)
    const cotton = `url(${paintCloth().toDataURL('image/jpeg', 0.82)})`, ends = [el('div', 'blind-end left'), el('div', 'blind-end right')];
    for (const e of [this.band, ...ends]) e.style.backgroundImage = cotton;
    this.cloth.append(this.band, ...ends);
    const row = el('span', 'blind-hearts');
    for (let i = 0; i < HEARTS; i++) {
      const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
      s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', HEART); s.append(p);
      this.hearts.push(s); row.append(s);
    }
    this.team.append(row, this.lineEl);
    this.notes.append(this.noteEl, this.afterEl);
    this.dents = { left: this.dent('left'), right: this.dent('right'), faster: this.dent('faster'), brake: this.dent('brake') };
    this.root.append(this.cloth, ...Object.values(this.dents), this.team, this.notes);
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
    if (s.part === null) { w.part = ''; if (w.covered) { w.covered = false; this.cloth.className = 'blind-cloth'; } return; }
    if (s.part !== w.part) { this.root.dataset.part = w.part = s.part; this.notes.hidden = s.part !== 'guide'; }
    if (s.cloth !== w.cloth) this.root.dataset.cloth = w.cloth = s.cloth;
    if (s.covered !== w.covered) {
      w.covered = s.covered;
      this.cloth.classList.toggle('on', s.covered);
      this.cloth.classList.toggle('fallen', !s.covered);
    }
    if (s.covered) {
      if (!(Math.abs(s.top - w.top) < 0.002)) this.cloth.style.setProperty('--top', `${((w.top = s.top) * 100).toFixed(1)}%`);
      if (!(Math.abs(s.bottom - w.bottom) < 0.002)) this.cloth.style.setProperty('--bottom', `${((1 - (w.bottom = s.bottom)) * 100).toFixed(1)}%`);
      if (!(Math.abs(s.sway - w.sway) < 0.03)) this.cloth.style.setProperty('--sway', `${((w.sway = s.sway) * 14).toFixed(1)}px`);
    }
    if (s.hearts !== w.hearts) {
      const lost = w.hearts > s.hearts;
      w.hearts = s.hearts;
      this.hearts.forEach((h, i) => { h.classList.toggle('lost', i >= s.hearts); h.classList.toggle('now', lost && i === s.hearts); });
      this.team.setAttribute('aria-label', `${s.hearts} of ${HEARTS} hearts`);
    }
    if (s.line !== w.line) this.lineEl.textContent = w.line = s.line;
    if (s.part !== 'guide' || !s.road || now < this.notesAt) return;
    this.notesAt = now + NOTES_EVERY_MS;
    const a = this.ahead, first = a.list[0], next = a.list[1];
    a.look(s.road, s.z, s.gate);
    const where = (m: number): string => (m < 20 ? 'now' : s.far(Math.round(m / 10) * 10)), note = a.count > 0 ? noteText(first) : 'Straight on';
    const after = a.count === 0 ? '' : a.count > 1 ? `${where(first.at)}, then ${noteText(next).toLowerCase()} in ${s.far(Math.round(next.at / 10) * 10)}` : where(first.at);
    if (note !== w.note) this.noteEl.textContent = w.note = note;
    if (after !== w.after) this.afterEl.textContent = w.after = after;
  }

  /** The cloth is lifted for a moment. */
  lift(): void { this.flash(this.cloth, 'lifted', PEEK_MS); }

  /** A tap on the shoulder: felt at that side of the cloth, or (`sent`) what the guide has just given. */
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
