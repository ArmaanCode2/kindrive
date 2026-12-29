// Pass the Bomb, in words: the short messages of a round (each once, one at a time), the hints for whoever plays it for the first time, and
// the two lines of the sign at the top (ui/bombView.ts). The room decides everything (play.bomb); here it only becomes words. Pure.
//
// What happens is not queued: it is read from the state again and again until it has been said. So a message that has to wait says
// how things are then, and one that is overtaken by the next pass is left out.
import { MAX_PLAYERS } from '../net/protocol';
import { holdAt, leapBehind, NO_BACK_MS, NOBODY_WITHIN_M, noHitBack, ROUND_MS, type BombState, type Hold } from './bomb';

/** What the news need to know about one picture. One object, filled anew each time. */
export interface BombSeen {
  /** `play.bomb`; null: there is none, or no run. */
  b: Readonly<BombState> | null;
  runId: number;
  /** Run time of the picture (whoever rides or watches sees the past), and this page's clock, ms. */
  t: number;
  now: number;
  /** Our slot, and that of the car we drive, ride in or watch (-1: none). */
  you: number;
  me: number;
  part: 'driver' | 'rider' | 'watcher';
  /** A bit per slot: who is still in the round, and whose car lies there after a crash (ours, too). */
  still: number;
  down: number;
  /** Whose page is hidden or gone: nobody can hit them. */
  away: number;
  /** Per slot: where the car is, world x and z (NaN: it is not on the road). That of `me` also while it lies there. */
  x: ArrayLike<number>;
  z: ArrayLike<number>;
  /** R has been pressed, and we come back behind this one in a moment (-1: no). */
  leapTo: number;
  /** The key for it, as it is called on what they play with. */
  key: string;
  name: (slot: number) => string;
  far: (metres: number) => string;
}

export interface BombStage {
  /** A short message over the road. `sure`: it is about us, so also for who has switched the display off. */
  tell(big: string, small: string, sure: boolean): void;
  sound(name: 'go' | 'over'): void;
}

/** What stands on the sign, and over the bomb car. */
export interface BombSign {
  on: boolean;
  /** Nobody has it yet: the time is that until the next one is drawn. */
  wait: boolean;
  /** It is on the car we sit in. */
  mine: boolean;
  who: string;
  where: string;
  /** Over the bomb car: whose it is, and how far (empty: nothing to mark). */
  mark: string;
  markFar: string;
}

/** A message stays for so long (Hud.tell), and nothing else comes meanwhile, ms; a hint waits a little longer. */
export const NEED_MS = 1700;
const HINT_MS = 500;
/** Whoever comes in later than this hears nothing of what was; and what could not be said for so long is not said any more. */
const JUST_MS = 3000, STALE_MS = 4000;
/** The sign says that a bomb comes from so long before. */
export const SOON_MS = 4000;
/** No picture for so long: the page was hidden. */
const HIDDEN_MS = 2000;
/** The words of the sign are made so often. */
const EVERY_MS = 100;
/** The hints: this near is close, m; and nobody has been ahead for so long, ms. */
const CLOSE_M = 60, ALONE_MS = 1200;
/** Nearer than this along the road is beside, m; and nearer than that the bomb car needs no name over it. */
const BESIDE_M = 8, NO_NAME_M = 12;
/** Two cars that are inside each other, across and along the road, m. */
const INSIDE_X = 1.6, INSIDE_Z = 4;

const OTHERS = 1, GAVE = 2, MINE = 3;

export class BombNews {
  readonly sign: BombSign = { on: false, wait: false, mine: false, who: '', where: '', mark: '', markFar: '' };
  private run = -1;
  /** Told so far, by run time: the newest pass or draw, the newest end of one, who won, and "too soon". */
  private hold = Number.NEGATIVE_INFINITY;
  private end = Number.NEGATIVE_INFINITY;
  private won = false;
  private soon = Number.NEGATIVE_INFINITY;
  /** The last message is needed until then, and so important it was. */
  private until = Number.NEGATIVE_INFINITY;
  private rank = 0;
  /** The last picture, and the last time without any. */
  private last = 0;
  private hidFrom = 0;
  private hidTo = 0;
  private alone = Number.NaN;
  /** Told that the last minute has begun. */
  private lastMinute = false;
  // What one learns once, for as long as the page is open.
  private knowsCrash = false;
  private knowsHiding = false;
  private knowsLeap = false;
  private knowsDodge = false;
  private knowsChase = false;
  private next = 0;
  private shown = Number.NaN;
  private shownFor = -1;

  /** Where everybody is who can be hit: without the wrecks, as the room has it for R. */
  private readonly zs = new Float64Array(MAX_PLAYERS).fill(Number.NaN);

  constructor(private readonly stage: BombStage) {}

  /** Every picture. */
  frame(s: Readonly<BombSeen>): void {
    const b = s.b;
    if (b === null || !(s.t === s.t)) { this.run = -1; this.sign.on = this.sign.mine = false; this.sign.mark = ''; return; }
    if (s.runId !== this.run) this.begin(s, b);
    if (s.t - this.last > HIDDEN_MS) { this.hidFrom = this.last; this.hidTo = s.t; }
    this.last = s.t;
    if (!this.places(s, s.down | s.away)) this.places(s, s.down);
    if (!this.news(s, b)) this.hints(s, b);
    this.words(s, b);
  }

  /** Where everybody is but those in `without`. False: that leaves nobody but whoever is asked about. */
  private places(s: Readonly<BombSeen>, without: number): boolean {
    let any = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const self = i === s.me || i === s.you;
      this.zs[i] = i < s.z.length && (self || ((without >> i) & 1) === 0) ? s.z[i] : Number.NaN;
      if (!self && this.zs[i] === this.zs[i]) any = true;
    }
    return any;
  }

  private begin(s: Readonly<BombSeen>, b: Readonly<BombState>): void {
    this.run = s.runId;
    this.hold = this.end = this.soon = this.until = Number.NEGATIVE_INFINITY;
    this.last = s.t;
    this.hidFrom = this.hidTo = Number.NEGATIVE_INFINITY;
    this.alone = this.shown = Number.NaN;
    this.rank = 0;
    this.next = 0;
    this.lastMinute = s.t > ROUND_MS - 60_000 + JUST_MS;
    for (const h of b.holds) {
      if (h.ms < s.t - JUST_MS) this.hold = h.ms;
      if (h.end !== undefined && h.end < s.t - JUST_MS) this.end = h.end;
    }
    const h = newest(b, s.t);
    this.won = b.won >= 0 && (h === null || h.end === undefined || h.end < s.t - JUST_MS);
  }

  /** What has happened and is not said yet: said, or waited with. False: nothing. */
  private news(s: Readonly<BombSeen>, b: Readonly<BombState>): boolean {
    const h = newest(b, s.t), ended = h !== null && h.end !== undefined && h.end <= s.t;
    if (h !== null && ended && h.end! > this.end) {
      const mine = h.slot === s.you, gone = ((s.still >> h.slot) & 1) === 0;
      // (The last one left had it still: that is a win, and nobody left with it.)
      if ((mine || s.t - h.end! <= STALE_MS) && (h.bang || (gone && !mine))) {
        if (this.may(s, mine ? MINE : OTHERS)) { this.end = h.end!; this.hold = Math.max(this.hold, h.ms); this.ended(s, b, h, mine); }
        return true;
      }
      this.end = h.end!;
      this.hold = Math.max(this.hold, h.ms);
    }
    if (h !== null && !ended && h.ms > this.hold) {
      const mine = h.slot === s.you;
      if (mine || s.t - h.ms <= STALE_MS) {
        if (this.may(s, mine ? MINE : h.by === s.you ? GAVE : OTHERS)) { this.hold = h.ms; if (mine) this.mine(s, b, h); else this.theirs(s, b, h); }
        return true;
      }
      this.hold = h.ms;
    }
    if (!this.lastMinute && b.won < 0 && s.t >= ROUND_MS - 60_000 && this.may(s, OTHERS)) {
      this.lastMinute = true;
      this.tell(s, 'One minute left', 'Whoever is still in then wins', OTHERS);
      return true;
    }
    if (b.won < 0 || this.won || (h !== null && !ended)) return false;
    if (this.may(s, OTHERS)) {
      const all = b.tied ?? 1 << b.won, mine = ((all >> s.you) & 1) === 1;
      this.won = true;
      if (b.tied !== undefined) {
        const names: string[] = [];
        for (let i = 0; i < MAX_PLAYERS; i++) if (((all >> i) & 1) === 1 && i !== s.you) names.push(s.name(i));
        const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
        this.tell(s, mine ? 'You win!' : 'Time is up', mine ? `Time is up. So ${names.length === 1 ? 'does' : 'do'} ${who}` : `${who} ${names.length === 1 ? 'wins' : 'win'}`, mine ? MINE : OTHERS);
      } else this.tell(s, mine ? 'You win!' : `${s.name(b.won)} wins`, mine ? 'You are the last one left' : 'The last one left', mine ? MINE : OTHERS);
      this.stage.sound('go');
    }
    return true;
  }

  private may(s: Readonly<BombSeen>, rank: number): boolean { return s.now >= this.until || rank > this.rank; }

  private tell(s: Readonly<BombSeen>, big: string, small: string, rank: number): void {
    this.until = s.now + NEED_MS;
    this.rank = rank;
    this.stage.tell(big, small, rank === MINE);
  }

  /** It went off, or somebody left the run with it. */
  private ended(s: Readonly<BombSeen>, b: Readonly<BombState>, h: Readonly<Hold>, mine: boolean): void {
    if (mine) {
      this.tell(s, 'The bomb went off', h.by >= 0 ? `You are out. ${s.name(h.by)} gave it to you` : 'You are out', MINE);
      this.stage.sound('over');
      return;
    }
    const n = b.tied !== undefined ? bits(b.tied) : bits(s.still & ~(1 << h.slot)), left = n === 1 || (b.tied === undefined && b.won >= 0 && b.won !== h.slot) ? 'One is left' : n === 0 ? 'Nobody is left' : `${n} are left`; // (the round is over already as they read it, and nobody has a car any more)
    if (!h.bang) this.tell(s, `${s.name(h.slot)} left with the bomb`, left, OTHERS);
    else this.tell(s, `${s.name(h.slot)} blew up`, h.by < 0 ? left : `The bomb came from ${h.by === s.you ? 'you' : s.name(h.by)}. ${left}`, OTHERS);
  }

  /**
   * We have it now. A hit, or we crashed or hid the page right in front of the bomb car: that passes it on as well, and the room does not say
   * which it was. So the words are true for both; they give the rule to whoever lies there, the first time.
   */
  private mine(s: Readonly<BombSeen>, b: Readonly<BombState>, h: Readonly<Hold>): void {
    const down = ((s.down >> s.you) & 1) === 1, hid = h.ms > this.hidFrom && h.ms <= this.hidTo;
    let small = 'Hit another car to pass it on';
    if (h.by >= 0) {
      if (down && !this.knowsCrash) { this.knowsCrash = true; small = 'A crash in front of it does not save you'; }
      else if (hid && !this.knowsHiding) { this.knowsHiding = true; small = 'Hiding the page does not save you'; }
      else if (!down) small = bits(s.still) <= 2 ? 'You can hit back in 3 s' : 'Hit somebody else. Hitting back only after 3 s';
    }
    if (down && small.startsWith('Hit')) small = 'The timer runs on until you are back';
    this.tell(s, h.by >= 0 ? `${s.name(h.by)} gave you the bomb` : b.n > 1 ? 'The next bomb is yours' : 'You have the bomb!', small, MINE);
  }

  /** Somebody else has it now. */
  private theirs(s: Readonly<BombSeen>, b: Readonly<BombState>, h: Readonly<Hold>): void {
    const name = s.name(h.slot), where = this.place(s, h.slot);
    if (h.by >= 0 && h.by === s.you) {
      let small = bits(s.still) <= 2 ? 'Get away: they can hit back in 3 s' : 'Get away from them';
      if (((s.down >> h.slot) & 1) === 1 && !this.knowsCrash) { this.knowsCrash = true; small = 'Their crash did not save them'; }
      this.tell(s, `You passed it to ${name}`, small, GAVE);
    } else if (h.by >= 0) this.tell(s, `${name} has the bomb now`, `From ${s.name(h.by)}${where === '' ? '' : `, ${where[0].toLowerCase()}${where.slice(1)}`}`, OTHERS);
    else this.tell(s, b.n > 1 ? `${name} gets the next bomb` : `${name} has the bomb`, where, OTHERS);
  }

  /** What helps whoever has never played it, once each, and only while there is nothing else to read. */
  private hints(s: Readonly<BombSeen>, b: Readonly<BombState>): void {
    const h = holdAt(b, s.t), you = s.you;
    if (h === null || s.part !== 'driver' || s.now < this.until || ((s.down >> you) & 1) === 1) { this.alone = Number.NaN; return; }
    const z = s.z[you];
    if (h.slot !== you) {
      const d = z - s.z[h.slot];
      if (this.knowsChase || s.now < this.until + HINT_MS || ((s.down >> h.slot) & 1) === 1 || !(d > BESIDE_M && d < CLOSE_M) || noHitBack(b, you, h.slot, s.t)) return;
      this.knowsChase = true;
      this.tell(s, 'The bomb is behind you', 'Brake or dodge. A crash does not save you', OTHERS);
      return;
    }
    const wait = h.by >= 0 ? h.ms + NO_BACK_MS - s.t : 0;
    if (wait > 500 && this.soon !== h.ms && Math.abs(s.x[h.by] - s.x[you]) < INSIDE_X && Math.abs(s.z[h.by] - z) < INSIDE_Z) {
      this.soon = h.ms;
      this.tell(s, 'Too soon!', `You can hit ${s.name(h.by)} in ${Math.ceil(wait / 1000)} s`, OTHERS);
      return;
    }
    if (s.now < this.until + HINT_MS) return;
    const to = this.knowsLeap || s.leapTo >= 0 ? -1 : leapBehind(z, this.zs, you);
    if (to < 0) this.alone = Number.NaN;
    else if (!(this.alone === this.alone)) this.alone = s.now;
    else if (s.now - this.alone >= ALONE_MS) {
      this.knowsLeap = true;
      this.tell(s, 'Nobody is ahead', `${s.key} puts you behind ${s.name(to)}`, OTHERS);
      return;
    }
    if (this.knowsDodge || wait > 0) return;
    const at = ahead(this.zs, you, -1);
    if (at < 0 || s.z[at] - z > CLOSE_M) return;
    this.knowsDodge = true;
    this.tell(s, 'They will brake or dodge', 'Wait for it, then hit them', OTHERS);
  }

  /** The two lines of the sign. */
  private words(s: Readonly<BombSeen>, b: Readonly<BombState>): void {
    const h = holdAt(b, s.t), g = this.sign, key = h === null ? -1 : h.ms, down = h !== null && ((s.down >> h.slot) & 1) === 1;
    if (s.now < this.next && key === this.shown && s.me === this.shownFor) return;
    this.next = s.now + EVERY_MS;
    this.shown = key;
    this.shownFor = s.me;
    g.mark = g.markFar = '';
    if (h === null) {
      g.mine = false;
      g.on = g.wait = b.won < 0 && b.next !== null && b.next - s.t <= SOON_MS;
      if (g.on) { g.who = b.n === 0 ? 'First bomb' : 'Next bomb'; g.where = 'Anybody can get it'; }
      return;
    }
    const wait = h.by >= 0 ? Math.ceil((h.ms + NO_BACK_MS - s.t) / 1000) : 0;
    g.on = true;
    g.wait = false;
    g.mine = h.slot === s.me && s.part !== 'watcher';
    g.who = h.slot === s.you ? 'You have the bomb' : `${s.name(h.slot)} has the bomb`;
    if (h.slot === s.me) {
      const at = ahead(this.zs, s.me, wait > 0 ? h.by : -1), to = leapBehind(s.z[s.me], this.zs, s.me);
      if (down) g.where = 'Back soon. The timer runs on';
      else if (s.leapTo >= 0 && h.slot === s.you) g.where = `Soon behind ${s.name(s.leapTo)}`;
      else if (at >= 0) g.where = s.z[at] - s.z[s.me] < BESIDE_M ? `${s.name(at)} is right beside you` : `${s.name(at)} is ${s.far(round(s.z[at] - s.z[s.me]))} ahead`;
      else if (to >= 0 && Math.abs(s.z[to] - s.z[s.me]) < BESIDE_M) g.where = `${s.name(to)} is right beside you`;
      else if (to >= 0) g.where = h.slot === s.you && s.part === 'driver' ? `${s.key}: back behind ${s.name(to)}` : 'Nobody is ahead';
      else g.where = wait > 0 ? `No hitting back for ${wait} s` : 'Nobody is on the road';
      return;
    }
    const d = s.me < 0 ? Number.NaN : s.z[h.slot] - s.z[s.me];
    if (wait > 0 && h.by === s.you && s.part === 'driver') g.where = `Safe from them for ${wait} s`;
    else g.where = down ? 'Crashed. The timer runs on' : this.place(s, h.slot);
    if (!(d === d) || down || Math.abs(d) < NO_NAME_M) return; // (so close one sees whose it is, and the name would only be in the way)
    g.mark = s.name(h.slot);
    g.markFar = `${s.far(round(Math.abs(d)))} ${d < 0 ? 'behind' : 'ahead'}`;
  }

  /** "80 m behind you"; empty: not known. */
  private place(s: Readonly<BombSeen>, slot: number): string {
    if (s.me < 0 || slot === s.me) return '';
    const d = s.z[slot] - s.z[s.me], whom = s.part === 'watcher' ? s.name(s.me) : 'you';
    return !(d === d) ? '' : Math.abs(d) < BESIDE_M ? `Right beside ${whom}` : `${s.far(round(Math.abs(d)))} ${d < 0 ? 'behind' : 'ahead of'} ${whom}`;
  }
}

/** The newest hold that has begun at `t`, over or not. */
function newest(b: Readonly<BombState>, t: number): Hold | null {
  for (let i = b.holds.length - 1; i >= 0; i--) if (b.holds[i].ms <= t) return b.holds[i];
  return null;
}

/** The nearest car ahead of that of `me`, but not that of `but`; -1: nobody within reach (then R works). */
function ahead(zs: ArrayLike<number>, me: number, but: number): number {
  let at = -1, least = NOBODY_WITHIN_M;
  for (let i = 0; i < zs.length; i++) {
    const d = zs[i] - zs[me];
    if (i !== me && i !== but && d > 0 && d <= least) { least = d; at = i; }
  }
  return at;
}

function bits(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

/** In steps, or the last digit would never stand still. */
const round = (m: number): number => (m < 100 ? 5 * Math.round(m / 5) : 10 * Math.round(m / 10));
