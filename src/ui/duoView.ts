// What only Two Drivers shows over the picture: before the start everybody's part in big words; on the way one small sign with the team's
// hearts, the wheel and the two pedals as they are pressed now, and who has which; and after a crash what each of the two did just before it.
// A file of its own, with the words for it (game/duoNews.ts): both come when the mode is picked. Set every frame; the page is touched only
// for what changed.
import './duo.css';
import { HEARTS } from '../game/copilot';
import { RESULTS_DELAY_MS } from '../net/protocol';
import { roleWords, type CrashWords, type DuoPart, type DuoShown } from '../game/duoNews';
import { el, topLines } from './dom';

export { DUO_KEYS, DuoNews, fillDuo, newDuoShown } from '../game/duoNews';

/** The words of the start go when the run begins, and have faded so much later, run time, ms. */
export const ROLE_FADE_MS = 400;
/** What each did stands for so long, ms: until just before the car is back (BLIND_BACK_MS). After the last heart only until the results come. */
export const CRASH_SHOWN_MS = 4800;
/** How far the wheel on the sign turns at full steering, degrees. */
const TURN = 115;

/** Made once: the wheel and the pedals move in most pictures. -100..100 per cent, and 0..100. */
const TURNS = Array.from({ length: 201 }, (_, i) => `rotate(${((100 - i) * TURN) / 100}deg)`); // (left is positive, and turns against the clock)
const PRESSED = Array.from({ length: 101 }, (_, i) => `scaleY(${i / 100})`);

/** In whole per cent, -100..100 and 0..100; nonsense is 0. */
export const turnedTo = (wheel: number): number => (wheel >= -1 && wheel <= 1 ? Math.round(100 * wheel) + 0 : wheel > 1 ? 100 : wheel < -1 ? -100 : 0);
export const pressedTo = (pedal: number): number => (pedal > 0 ? Math.min(100, Math.round(100 * pedal)) : 0);

/** The line under the hearts: what one has to know about the team, or nothing. */
export function teamLine(gone: string, stopsIn: number, here: boolean, endless: boolean, hits: number): string {
  return gone !== '' ? `${gone} is gone: ${stopsIn} s` : !here ? 'Nobody at the pedals' : endless && hits > 0 ? (hits === 1 ? 'One hard hit' : `${hits} hard hits`) : '';
}
/** Whose name stands at the wheel and at the pedals: we are "You". */
export const atWheel = (part: DuoPart, steers: string): string => (part === 'steer' ? 'You' : steers);
export const atPedals = (part: DuoPart, pedals: string): string => (part === 'pedals' ? 'You' : pedals || 'Nobody');

const HEART = 'M12 21C7.5 17.7 3.5 14.2 3.5 9.6A4.7 4.7 0 0 1 12 6.9a4.7 4.7 0 0 1 8.5 2.7C20.5 14.2 16.5 17.7 12 21z';
/** The rim, and three spokes from the hub; the mark on top of the rim shows how far it is turned. */
const RIM = 'M20 4a16 16 0 1 0 0 32a16 16 0 1 0 0-32M5 19l10 1M35 19l-10 1M20 25v10M20 15a5 5 0 1 0 0 10a5 5 0 1 0 0-10', MARK = 'M15.5 4.7a16 16 0 0 1 9 0';
const SVG = 'http://www.w3.org/2000/svg';
function drawing(box: string, ...paths: string[]): SVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', box);
  for (const d of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}

export class DuoView {
  private readonly root = el('div', 'duo');
  private readonly team = el('div', 'duo-team');
  private readonly heartRow = el('span', 'duo-hearts');
  private readonly hearts: SVGElement[] = [];
  private readonly lineEl = el('span', 'duo-line');
  private readonly wheel = drawing('0 0 40 40', RIM, MARK);
  private readonly wheelName = el('b', 'duo-name');
  private readonly pedalName = el('b', 'duo-name');
  private readonly brakeFill = el('i', 'duo-fill');
  private readonly gasFill = el('i', 'duo-fill');
  private readonly role = el('div', 'duo-role');
  private readonly roleBig = el('b', 'duo-role-big');
  private readonly roleSmall = el('span', 'duo-role-small');
  private readonly crashed = el('div', 'duo-crash');
  private readonly crashTitle = el('b', 'duo-crash-title');
  private readonly crashFeet = el('span', 'duo-crash-line');
  private readonly crashWheel = el('span', 'duo-crash-line');
  /** What the page shows now. */
  private part: DuoPart | null = null;
  private left = -1;
  private hits = -1;
  private gone = '';
  private stopsIn = 0;
  private here = true;
  private endless = false;
  private steers = '';
  private pedals = '';
  private wheelAt = 0;
  private gasAt = 0;
  private brakeAt = 0;
  private roleAt: 'hidden' | 'shown' | 'going' = 'hidden';
  /** This page's clock when what they did comes off the picture. */
  private crashUntil = 0;

  constructor(parent: HTMLElement) {
    this.root.hidden = this.role.hidden = this.crashed.hidden = true;
    for (let i = 0; i < HEARTS; i++) { const h = drawing('0 0 24 24', HEART); this.hearts.push(h); this.heartRow.append(h); }
    this.heartRow.setAttribute('role', 'img');
    this.wheel.setAttribute('class', 'duo-wheel');
    const steering = el('div', 'duo-row'), feet = el('div', 'duo-row'), pedals = el('span', 'duo-pedals'), brake = el('span', 'duo-pedal brake'), gas = el('span', 'duo-pedal gas'), turning = el('span', 'duo-turning'), rows = el('div', 'duo-rows');
    // (As they are in a car: the brake on the left.)
    brake.append(this.brakeFill, el('span', 'duo-word', 'Brake'));
    gas.append(this.gasFill, el('span', 'duo-word', 'Gas'));
    pedals.append(brake, gas);
    turning.append(this.wheel);
    steering.append(turning, this.wheelName);
    feet.append(pedals, this.pedalName);
    rows.append(steering, feet);
    this.team.append(this.heartRow, this.lineEl, rows);
    this.role.setAttribute('role', 'status');
    this.role.append(this.roleBig, this.roleSmall);
    this.crashed.setAttribute('role', 'status');
    this.crashed.append(this.crashTitle, this.crashFeet, this.crashWheel);
    this.root.append(this.team, this.role);
    // (Under the speed and all else that stands on the picture. The crash by itself: it is still read when the run has ended with it.)
    parent.prepend(this.root);
    topLines(parent).append(this.crashed);
  }

  show(s: Readonly<DuoShown>, now: number): void {
    if (!this.crashed.hidden && now >= this.crashUntil) this.crashed.hidden = true;
    const part = s.part, partNew = part !== this.part;
    if (partNew) {
      this.root.hidden = part === null;
      document.body.classList.toggle('duo-on', part !== null); // (in a narrow window the short messages make room)
      this.part = part;
      if (part === null) this.crashUntil = Math.min(this.crashUntil, now + RESULTS_DELAY_MS);
    }
    if (part === null) return;
    if (partNew || s.steers !== this.steers || s.pedals !== this.pedals) this.names(part, s.steers, s.pedals);
    if (s.hits !== this.hits || s.endless !== this.endless || s.gone !== this.gone || s.stopsIn !== this.stopsIn || s.here !== this.here) this.state(s);
    const wheel = turnedTo(s.wheel), gas = pressedTo(s.gas), brake = pressedTo(s.brake);
    if (wheel !== this.wheelAt) this.wheel.style.transform = TURNS[(this.wheelAt = wheel) + 100];
    if (gas !== this.gasAt) this.gasFill.style.transform = PRESSED[(this.gasAt = gas)];
    if (brake !== this.brakeAt) this.brakeFill.style.transform = PRESSED[(this.brakeAt = brake)];
    // By the run's clock, so that it is gone in time also where nothing on the page may move.
    const role = s.startMs < 0 ? 'shown' : s.startMs < ROLE_FADE_MS && this.roleAt !== 'hidden' ? 'going' : 'hidden';
    if (role === this.roleAt) return;
    this.roleAt = role;
    this.role.hidden = role === 'hidden';
    this.role.classList.toggle('going', role === 'going');
  }

  /** Our car has crashed: what each of them did just before it. */
  crash(words: Readonly<CrashWords>, now: number): void {
    this.crashTitle.textContent = words.title;
    this.crashFeet.textContent = words.lines[0];
    this.crashWheel.textContent = words.lines[1];
    this.crashUntil = now + (this.part === null ? RESULTS_DELAY_MS : CRASH_SHOWN_MS);
    this.crashed.hidden = false;
  }

  /** We have left the room: nothing stays, for nobody asks for another picture of it. */
  clear(): void {
    this.crashed.hidden = this.root.hidden = this.role.hidden = true;
    this.part = null;
    this.roleAt = 'hidden';
    document.body.classList.remove('duo-on');
  }

  private names(part: DuoPart, steers: string, pedals: string): void {
    this.steers = steers;
    this.pedals = pedals;
    this.wheelName.textContent = atWheel(part, steers);
    this.pedalName.textContent = atPedals(part, pedals);
    this.wheelName.classList.toggle('you', part === 'steer');
    this.pedalName.classList.toggle('you', part === 'pedals');
    const [big, small] = roleWords(part, steers, pedals);
    this.roleBig.textContent = big;
    this.roleSmall.textContent = small;
  }

  private state(s: Readonly<DuoShown>): void {
    const left = s.endless ? HEARTS : Math.max(0, HEARTS - s.hits), lost = left < this.left; // (with endless respawns they do not run out)
    this.hits = s.hits;
    this.endless = s.endless;
    this.gone = s.gone;
    this.stopsIn = s.stopsIn;
    this.here = s.here;
    this.lineEl.textContent = teamLine(s.gone, s.stopsIn, s.here, s.endless, s.hits);
    this.pedalName.classList.toggle('gone', !s.here);
    if (left === this.left) return;
    this.left = left;
    this.hearts.forEach((h, i) => { h.classList.toggle('lost', i >= left); h.classList.toggle('now', lost && i === left); });
    this.heartRow.setAttribute('aria-label', `${left} of ${HEARTS} hearts`);
  }
}
