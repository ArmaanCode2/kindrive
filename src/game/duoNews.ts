// Two Drivers in words: who has which part, what happens to the teams (said once each), the keys that do nothing in a seat, and after a
// crash what each of the two did just before it. The room decides all of it (`play.duo`); this only reads it. Pure, no DOM; it loads with
// the mode, together with the sign that shows it (ui/duoView.ts).
import { MAX_PLAYERS, type Did, type PlayerInfo } from '../net/protocol';
import { hasCar } from '../ui/lobbyState';
import { blindCar, GUIDE_SEAT, guideOf, HEARTS, type TeamCar } from './copilot';
import type { ModeStage } from './modeView';

/** What we are in our car. `back`: no wheel and no pedals. */
export type DuoPart = 'steer' | 'pedals' | 'back';

/** Keys of ours that are down: as bits, for DuoFacts.keys. */
export const DUO_KEYS = { pedals: 1, wheel: 2, gears: 4 } as const;

/** What the page knows. One of these, filled again in every frame. */
export interface DuoFacts {
  runId: number;
  /** Hearts do not run out in this run. */
  endless: boolean;
  /** This page's clock, ms. */
  now: number;
  /** Run time as we see it, ms: a rider sees it later than a driver (NaN: not known yet). */
  t: number;
  /** Run time by the clock of the countdown, ms: below 0 until the start. */
  startMs: number;
  you: number;
  /** The car we drive, ride in or watch (-1: none). */
  car: number;
  players: readonly PlayerInfo[];
  teams: readonly TeamCar[];
  /** Who is gone, and when the game stops for that, run time by the clock of the countdown, ms (Play.stop). */
  stop: Readonly<{ id: number; at: number }> | null;
  /** DUO_KEYS that are down now; 0 while our car lies there after a crash. */
  keys: number;
}

/** What the sign shows (ui/duoView.ts). Everything but the inputs comes from fillDuo. */
export interface DuoShown {
  /** null: we are in no team (watching, or the run is over). */
  part: DuoPart | null;
  hits: number;
  endless: boolean;
  /** Who is gone (empty: nobody), and in how many seconds the game stops for that. */
  gone: string;
  stopsIn: number;
  /** Whoever has the pedals is on the line. */
  here: boolean;
  /** Who steers and who has the pedals, by name (empty: nobody). */
  steers: string;
  pedals: string;
  startMs: number;
  /** The wheel, -1..1, left is positive; the pedals, 0..1. */
  wheel: number;
  gas: number;
  brake: number;
}
export const newDuoShown = (): DuoShown => ({ part: null, hits: 0, endless: false, gone: '', stopsIn: 0, here: true, steers: '', pedals: '', startMs: Number.NaN, wheel: 0, gas: 0, brake: 0 });

/** Somebody who is away for a moment only is no news: it is said once the game stops in less than this, ms. */
const LONG_GONE_MS = 9000;

const playerAt = (players: readonly PlayerInfo[], id: number): PlayerInfo | null => {
  for (const p of players) if (p.id === id) return p;
  return null;
};
const nameAt = (players: readonly PlayerInfo[], id: number): string => playerAt(players, id)?.nickname ?? 'Somebody';

/** What `you` are in the car of this team; null: not in it, or the car is out. */
export function partIn(team: Readonly<TeamCar>, players: readonly PlayerInfo[], you: number): DuoPart | null {
  const me = playerAt(players, you), driver = playerAt(players, team.slot);
  if (!me || !driver || !hasCar(driver)) return null;
  if (you === team.slot) return 'steer';
  if (me.status !== 'riding' || me.seat?.car !== team.slot) return null;
  return me.seat.seat === GUIDE_SEAT ? 'pedals' : 'back';
}

/** The sign for these facts (null: no such run). Every frame, so it makes nothing. */
export function fillDuo(f: Readonly<DuoFacts> | null, out: DuoShown): void {
  const team = f === null ? null : blindCar(f.teams, f.car), part = f === null || team === null ? null : partIn(team, f.players, f.you);
  out.part = part;
  if (f === null || team === null || part === null) return;
  const second = guideOf(f.players, team.slot), left = f.stop === null ? Infinity : f.stop.at - f.startMs, waits = left < LONG_GONE_MS;
  out.hits = team.hits;
  out.endless = f.endless;
  out.gone = waits ? nameAt(f.players, f.stop!.id) : '';
  out.stopsIn = waits ? Math.max(0, Math.ceil(left / 1000)) : 0;
  out.here = second?.connected === true && !(waits && f.stop!.id === second.id);
  out.steers = nameAt(f.players, team.slot);
  out.pedals = second?.nickname ?? '';
  out.startMs = f.startMs;
}

/** The part of each, big and small, before the start. */
export function roleWords(part: DuoPart, steers: string, pedals: string): readonly [big: string, small: string] {
  const second = pedals || 'Nobody';
  if (part === 'steer') return ['You steer', `${second} has gas and brake. Say early what you need`];
  if (part === 'pedals') return ['You have gas and brake', `${steers} steers. The handbrake is yours, too`];
  return ['You sit in the back', `${steers} steers, ${second} has gas and brake`];
}

// ---------------------------------------------------------------- after a crash

/** Less than this is a foot that only rests there, or a wheel that is straight, per cent. */
const TOUCHED = 5;
const FULL = 95;
type Feet = 'full' | 'gas' | 'stop' | 'brake' | 'both' | 'none';
const feetOf = (d: Readonly<Did>): Feet => (d.gas >= TOUCHED && d.brake >= TOUCHED ? 'both' : d.gas >= FULL ? 'full' : d.gas >= TOUCHED ? 'gas' : d.brake >= FULL ? 'stop' : d.brake >= TOUCHED ? 'brake' : 'none');

/** A title over what the two did, wheel straight and wheel turned. It is about both of them, never about one: nobody is told whose fault it was. */
const TITLES: Readonly<Record<Feet, readonly [straight: readonly string[], turned: readonly string[]]>> = {
  full: [['One team, one idea', 'Nobody can say you held back'], ['Full gas, new direction', 'It was worth a try']],
  gas: [['It looked so good until then', 'Nice and steady, and then this'], ['There was a plan', 'You were both busy']],
  stop: [['Everything the brakes had', 'Brakes first, by the book'], ['You both saw it coming', 'A rescue in two parts']],
  brake: [['A careful approach', 'Slowly does it. Almost'], ['You both did something about it', 'Good teamwork, bad timing']],
  both: [['Both feet had an opinion', 'Stop and go, at the same time'], ['Everything the car has, at once', 'Gas, brake and wheel: a full house']],
  none: [['Nobody touched a thing', 'The car did that by itself'], ['Rolling into it, with style', 'No pedals, but a nice bend']],
};

const feetWords = (d: Readonly<Did>, feet: Feet): string => (feet === 'none' ? 'no pedal at all' : feet === 'both' ? `gas ${d.gas} % and brake ${d.brake} %` : feet === 'full' || feet === 'gas' ? `gas ${d.gas} %` : `brake ${d.brake} %`);
function wheelWords(wheel: number): string {
  const much = Math.abs(wheel), side = wheel > 0 ? 'left' : 'right'; // (left is positive: Did in net/protocol.ts)
  return much < TOUCHED ? 'wheel straight' : `wheel ${much < 35 ? 'a little ' : much < FULL ? '' : 'hard '}${side}`;
}

export interface CrashWords { title: string; /** What the one with the pedals did, and what the one at the wheel did. */ lines: readonly [string, string] }
/**
 * What each of them did in the last quarter of a second. `pedals` empty: whoever steered had the pedals, too. `there`: whoever has them was
 * on the line; if not, the car braked by itself, and nobody is told that they did. `runMs`: of the crash; it picks between two titles,
 * the same one on every page.
 */
export function crashWords(did: Readonly<Did>, steers: string, pedals: string, there = true, runMs = 0): CrashWords {
  const feet = feetOf(did), titles = TITLES[feet][Math.abs(did.wheel) < TOUCHED ? 0 : 1];
  return {
    title: pedals === '' || !there ? 'Just before it' : titles[Math.abs(Math.round(runMs)) % titles.length],
    lines: [`${pedals || steers}: ${pedals === '' || there ? feetWords(did, feet) : 'not on the line just then'}`, `${steers}: ${wheelWords(did.wheel)}`],
  };
}

// ---------------------------------------------------------------- the news

/** Looked at this often, ms: nobody reads faster, and nothing is made in between. */
const EVERY_MS = 100;
/** A message stands for 1.7 s (hud.ts): the next one waits for so long, ms. */
export const NEWS_GAP_MS = 1800;
/** Whoever comes in later than this into a run hears nothing of what was. */
const JUST_MS = 3000;
/** So many messages wait at most. */
const WAITING = 4;

interface Message { big: string; small: string; sound: 'go' | 'over' | 'leave' | null; ours: boolean }

export class DuoNews {
  private runId = -1;
  private next = 0;
  /** Per slot of a team: hits, and whether it is out of it, as told so far. */
  private readonly hits = new Int32Array(MAX_PLAYERS);
  private readonly ended = new Uint8Array(MAX_PLAYERS);
  /** Whom the game waits for, as told (empty: nobody). */
  private gone = '';
  private part: DuoPart | null = null;
  /** DUO_KEYS pressed since the last look, and those that were explained in this seat. */
  private pressed = 0;
  private explained = 0;
  private readonly waiting: Message[] = [];
  private quietAt = Number.NEGATIVE_INFINITY;
  /** Our team as it was last: the last crash of a run is seen after the room has gone back to the lobby. */
  private readonly ours = { car: -1, steers: '', pedals: '', there: true };
  private crashMs = Number.NaN;

  constructor(private readonly stage: Pick<ModeStage, 'tell' | 'sound'>) {}

  /** Every frame. null: no run of this mode. */
  frame(f: Readonly<DuoFacts> | null): void {
    if (f === null) {
      if (this.runId === -1) return;
      this.runId = -1; // (another room counts its runs from 1 again)
      this.next = 0;
      this.waiting.length = 0;
      return;
    }
    this.pressed |= f.keys;
    if (f.now < this.next || !Number.isFinite(f.t)) return; // (a page just opened does not know yet how late it is)
    this.next = f.now + EVERY_MS;
    this.look(f);
    this.pressed = 0;
    if (this.waiting.length === 0 || f.now < this.quietAt) return;
    const m = this.waiting.shift()!;
    this.quietAt = f.now + NEWS_GAP_MS;
    this.stage.tell(m.big, m.small);
    if (m.sound !== null) this.stage.sound(m.sound);
  }

  /** The car we are in, or were in when the run ended (-1: none): whose crash the words are about. */
  get car(): number { return this.ours.car; }

  /**
   * The crash of `car` at run time `runMs` is on the screen now, at `t` on our timeline: the words for it, once, however often it is asked.
   * null: not our car, told already, nobody knows what they did, or it was long ago (the room tells a page that comes later all of them again).
   */
  crash(car: number, runMs: number, did: Readonly<Did> | null | undefined, t = runMs): CrashWords | null {
    const o = this.ours;
    if (!did || car < 0 || car !== o.car || runMs === this.crashMs) return null;
    this.crashMs = runMs;
    if (t - runMs > JUST_MS) return null;
    return crashWords(did, o.steers, o.pedals, o.there, runMs);
  }

  private look(f: Readonly<DuoFacts>): void {
    const { players, teams } = f, fresh = f.runId !== this.runId;
    if (fresh) this.begin(f);
    const team = blindCar(teams, f.car), part = team === null ? null : partIn(team, players, f.you);
    // (With the last heart our car is out, and we are in none any more: the news about it is still ours.)
    const mine = part !== null ? f.car : this.part !== null && !hasCar(playerAt(players, this.ours.car)) ? this.ours.car : -1;
    if (!fresh) for (const c of teams) this.teamNews(f, c, c.slot === mine);
    if (team !== null && part !== null) {
      const second = guideOf(players, team.slot), o = this.ours;
      o.car = team.slot;
      o.steers = nameAt(players, team.slot);
      if (second) o.pedals = second.nickname;
      o.there = second?.connected === true && f.stop?.id !== second.id;
      this.goneNews(f);
    }
    if (part !== this.part) { this.part = part; this.explained = 0; }
    if (team !== null && part !== null && f.t >= 0 && this.pressed !== 0) this.keyNews(f, team, part);
  }

  /** A new run: how it stands now is known, not told. */
  private begin(f: Readonly<DuoFacts>): void {
    this.runId = f.runId;
    this.waiting.length = 0;
    this.quietAt = Number.NEGATIVE_INFINITY;
    this.explained = this.pressed = 0;
    this.gone = '';
    this.part = null;
    this.ours.car = -1;
    this.crashMs = Number.NaN;
    this.ended.fill(0);
    for (const c of f.teams) {
      const driver = playerAt(f.players, c.slot);
      this.hits[c.slot] = c.hits;
      this.ended[c.slot] = !driver || !hasCar(driver) ? 1 : 0;
    }
    this.pressed = f.keys;
  }

  private teamNews(f: Readonly<DuoFacts>, c: Readonly<TeamCar>, ours: boolean): void {
    const { players } = f, driver = playerAt(players, c.slot), name = driver?.nickname ?? 'Somebody';
    if (c.hits > this.hits[c.slot]) {
      this.hits[c.slot] = c.hits;
      const left = HEARTS - c.hits;
      if (f.endless) this.say(ours, ours ? `Hit number ${c.hits}` : `${name} had a hit`, ours ? '5 seconds lost. Back on the road in a moment' : `Number ${c.hits}`, ours ? 'over' : 'leave');
      else if (left <= 0) { this.ended[c.slot] = 1; this.say(ours, ours ? 'Out of hearts' : `${name} is out`, ours ? 'That was the last one' : 'No hearts left', ours ? 'over' : 'leave'); }
      else this.say(ours, ours ? 'A heart is gone' : `${name} lost a heart`, ours ? `${left === 1 ? 'One is left' : `${left} are left`}. Back on the road in a moment` : `${left} left`, ours ? 'over' : 'leave');
    }
  }

  /** Somebody is gone, and the game waits for them; or they are back. */
  private goneNews(f: Readonly<DuoFacts>): void {
    const waits = f.stop !== null && f.stop.at - f.startMs < LONG_GONE_MS, name = waits ? nameAt(f.players, f.stop!.id) : '';
    if (name === this.gone) return;
    const back = this.gone;
    this.gone = name;
    if (name !== '') this.say(true, `${name} is gone`, 'The game waits 10 s for them', 'leave');
    else if (f.players.some((p) => p.nickname === back && p.connected)) this.say(true, `${back} is back`, 'Drive on', null);
  }

  /** A key that does nothing in this seat: who has it instead. Said once, and never over other news. */
  private keyNews(f: Readonly<DuoFacts>, team: Readonly<TeamCar>, part: DuoPart): void {
    const driver = playerAt(f.players, team.slot), wrong = part === 'steer' ? DUO_KEYS.pedals | DUO_KEYS.gears : part === 'pedals' ? DUO_KEYS.wheel | DUO_KEYS.gears : DUO_KEYS.pedals | DUO_KEYS.wheel;
    const now = this.pressed & wrong & ~this.explained;
    if (now === 0 || driver?.finish !== undefined || this.waiting.length > 0 || f.now < this.quietAt) return;
    const second = guideOf(f.players, team.slot), steers = driver?.nickname ?? 'Somebody';
    const key = now & DUO_KEYS.pedals ? DUO_KEYS.pedals : now & DUO_KEYS.wheel ? DUO_KEYS.wheel : DUO_KEYS.gears;
    if (key === DUO_KEYS.pedals && !second?.connected) return; // (nobody is there to have them right now)
    this.explained |= key;
    const small = part === 'steer' ? 'You steer. Tell them when to brake' : part === 'pedals' ? 'You have gas and brake. Tell them where to go' : 'You ride along. Tell them what you see';
    if (key === DUO_KEYS.gears) this.say(true, 'The gears change by themselves', 'One thing less to argue about', null);
    else this.say(true, key === DUO_KEYS.pedals ? `${second!.nickname} has gas and brake` : `${steers} has the wheel`, small, null);
  }

  /** Our own car first; of the others the oldest news go when too much waits. */
  private say(ours: boolean, big: string, small: string, sound: Message['sound']): void {
    const w = this.waiting;
    let at = w.length;
    if (ours) for (at = 0; at < w.length && w[at].ours; at++);
    w.splice(at, 0, { big, small, sound, ours });
    if (w.length <= WAITING) return;
    const other = w.findIndex((m) => !m.ours);
    w.splice(other < 0 ? 0 : other, 1);
  }
}
