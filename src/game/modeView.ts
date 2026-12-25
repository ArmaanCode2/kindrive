// What a mode with rules of its own shows and says while it is played: places, clocks, warnings, who went out. The room
// decides all of it (RoomSnapshot.play); here it only becomes words, sounds and colours. One frame at a time, no DOM.
import { MAX_PLAYERS, type Play, type PlayerInfo, type RunInfo } from '../net/protocol';
import { CATCH_MS, HEAD_START_MS, isPolice, TOOK_OVER, type ChaseState } from './chase';
import { blindCar, guideOf, HEARTS, type BlindCar } from './copilot';
import { lies } from './spikes';
import { gateZ, modeOf } from './race';
import { findPlayer, hasCar } from '../ui/lobbyState';
import type { Alarm } from '../ui/modeHud';
import type { RaceShown } from '../ui/runHud';
import type { MultiplayerSession } from './multiplayer';
import type { RaceRun } from './raceRun';

/** Nobody is warned before the cars have found their places, run time, ms. */
const WARN_FROM_MS = 15_000;
/** The clock of the last seconds is heard by whoever is last from here on, by the others only at the end, s. */
const BEEP_LAST = 10;
const BEEP_ALL = 3;

/** What the game lends it. */
export interface ModeStage {
  /** The top line and the list of places. */
  race(shown: RaceShown): void;
  /** The warning in the middle and the edges of the picture. */
  alarm(alarm: Alarm, hurry?: boolean, big?: string, small?: string, share?: number): void;
  /** A short message over the road. */
  tell(big: string, small: string): void;
  sound(name: 'count' | 'go' | 'over' | 'leave'): void;
  /** Distances as the player reads them. */
  far(metres: number): string;
  /** The car of this slot is taken off the road now. */
  vanish(slot: number): void;
  /** Police chase: our car has slipped out of a clock that was nearly full: its boost is, now. Returns the words for it. */
  slipped(): string;
}

/** Where the cars are, for the places: ours in the simulation, the others as drawn. */
export interface Ground {
  /** Riding, watching, or out: not our own car. */
  viewing: boolean;
  /** Our own car lies there as a wreck. */
  crashed: boolean;
  /** World z of the car the camera is with. */
  ownZ: number;
  watched: number;
  /** The key that brings police back to the chase. */
  key: string;
}

/** Words change this often, ms: nobody reads faster, and nothing is made in between. */
const EVERY_MS = 100;

/** Police chase: the sign comes after a moment (whoever only drives past is no danger), and is louder for the last seconds. */
const SHOWN_FROM_MS = 400;
const HURRY_S = 3;
/** Shaken off is worth a word from here on, and from here on a full boost. */
const LOST_FROM_MS = 2000;
const SLIPPED_FROM_MS = CATCH_MS / 2;
/** Police hear of a colleague behind a runner no more often than this. */
const CALL_EVERY_MS = 12_000;
/** Whoever comes in later than this into a run hears nothing of what was. */
const JUST_MS = 3000;
/** The end is announced this long before. */
const CHASE_NOTE_MS = 60_000;
const POLICE_TAG = 'P';
/** The lanes as one sees them, the outer one first. */
const LANES = ['Right lane', 'Middle lane', 'Left lane'];

const nameIn = (players: readonly PlayerInfo[], id: number): string => players.find((p) => p.id === id)?.nickname ?? 'Somebody';
const metres = (m: number): string => `${Math.max(0, Math.round(m))} m`;

export class ModeView {
  private runId = -1;
  private cuts = 0;
  private won = -1;
  private duelTold = false;
  private beeped = -1;
  private next = 0;
  // Police chase: joins and escapes told so far, how long the police were behind us, and where our car is.
  private joined = 0;
  private away = 0;
  private behindMs = 0;
  /** The runner a colleague was behind when it was said, and when (this page's clock). */
  private called = -1;
  private calledAt = Number.NEGATIVE_INFINITY;
  private over = false;
  private toldStart = false;
  private ownZ = 0;
  private readonly tags: string[] = new Array<string>(MAX_PLAYERS).fill('');

  constructor(private readonly stage: ModeStage, private readonly places: RaceRun, private readonly shown: RaceShown) {}

  /** Every frame. False: no run in a room, or its mode has nothing of its own to show. */
  frame(session: MultiplayerSession | null, ground: Readonly<Ground>, now: number): boolean {
    const room = session?.state.room, run = room?.run;
    const mode = run ? modeOf(run.race) : 'cruise', chase = session?.chase ?? null;
    if (session && room && run && session.blind) {
      // (Places, way and time are those of a race.)
      if (now >= this.next) { this.next = now + EVERY_MS; this.blindNews(session, room.players, session.blind, run); }
      this.stage.alarm('');
      return false;
    }
    if (!session || !room || !run || room.phase !== 'running' || (mode !== 'last' && !(mode === 'chase' && chase !== null))) {
      this.stage.alarm('');
      this.next = 0;
      this.runId = -1; // (another room counts its runs from 1 again)
      return false;
    }
    if (now < this.next) return true;
    this.next = now + EVERY_MS;
    const play = session.play;
    if (chase) {
      this.ownZ = ground.ownZ;
      this.chaseNews(session, room.players, chase, run.runId);
      this.chase(session, room.players, chase, ground, run.race.km);
      return true;
    }
    this.news(session, room.players, play, run.runId);
    this.lastOut(session, room.players, play, ground);
    return true;
  }

  private lastOut(session: MultiplayerSession, players: readonly PlayerInfo[], play: Readonly<Play> | null, g: Readonly<Ground>): void {
    const { places, shown } = this, me = g.viewing ? g.watched : session.you;
    places.begin();
    for (const p of players) {
      if (p.role !== 'driver' || !hasCar(p)) continue;
      const own = p.id === session.you && !g.viewing, r = session.remotes[p.id];
      places.addAt(p.id, own ? g.ownZ : r.visible ? r.pose.pz : Number.NaN);
    }
    places.end();
    const n = places.count, runMs = session.runMs(), left = session.cutInMs();
    shown.count = n;
    shown.me = me;
    shown.length = 1000; // (places are in km here)
    shown.timeMs = g.viewing ? session.playbackMs : runMs;
    shown.endsInMs = Number.NaN;
    const at = places.placeOf(me), last = n >= 2 ? places.order[n - 1] : null, ahead = n >= 2 ? places.order[n - 2] : null;
    const clock = Number.isFinite(left) && last !== null;
    shown.left = clock ? `Cut in ${Math.ceil(left / 1000)} s` : play?.cut && play.cut.won < 0 ? '' : ' ';
    const nameOf = (id: number): string => players.find((p) => p.id === id)?.nickname ?? '';
    let gap = 0;
    if (last && ahead && at > 0) {
      const mine = places.order[at - 1];
      gap = at === n ? 1000 * (ahead.share - mine.share) : 1000 * (mine.share - last.share);
      shown.right = at === n ? `${metres(gap)} behind` : `${metres(gap)} safe`;
    } else shown.right = ' ';
    shown.note = shown.place = shown.of = '';
    shown.tags = null;
    this.stage.race(shown);

    const inDanger = clock && !g.viewing && at === n && runMs > WARN_FROM_MS && ahead !== null, seconds = Math.ceil(left / 1000);
    if (inDanger) this.stage.alarm('last', seconds <= BEEP_LAST, 'You are last', `Pass ${nameOf(ahead!.id)}: ${metres(gap)}. You go out in ${seconds} s`);
    else this.stage.alarm('');
    if (clock && seconds !== this.beeped) {
      this.beeped = seconds;
      if (seconds > 0 && seconds <= (inDanger ? BEEP_LAST : BEEP_ALL) && !g.viewing) this.stage.sound('count');
    }
  }

  /** Who went out, who won: said once, when it happens. Whoever comes into a run under way hears only what is new. */
  private news(session: MultiplayerSession, players: readonly PlayerInfo[], play: Readonly<Play> | null, runId: number): void {
    const cut = play?.cut;
    if (runId !== this.runId) {
      this.runId = runId;
      this.cuts = cut?.n ?? 0;
      this.won = cut?.won ?? -1;
      this.duelTold = false;
      this.beeped = -1;
    }
    if (!cut) return;
    let left = 0, gone = 0;
    for (const p of players) if (p.role === 'driver') { if (hasCar(p)) left++; else if (p.status === 'out') gone++; }
    const nameOf = (id: number): string => players.find((p) => p.id === id)?.nickname ?? 'Somebody';
    if (cut.n !== this.cuts) {
      this.cuts = cut.n;
      this.stage.vanish(cut.out);
      const mine = cut.out === session.you;
      if (left === 2) this.duelTold = true;
      this.stage.tell(mine ? 'You are out' : `${nameOf(cut.out)} is out`, mine ? 'You were in last place' : left === 2 ? 'Final two: the next cut decides' : left === 1 ? 'One car is left' : `${left} cars left`);
      this.stage.sound(mine ? 'over' : 'leave');
    } else if (left === 2 && cut.at !== null && !this.duelTold && gone > 0) {
      this.duelTold = true; // (somebody crashed)
      this.stage.tell('Final two', 'The next cut decides');
      this.stage.sound('go');
    }
    if (cut.won !== this.won) {
      this.won = cut.won;
      if (cut.won < 0) return;
      this.stage.tell(cut.won === session.you ? 'You win!' : `${nameOf(cut.won)} wins`, cut.won === session.you ? 'You are the last one left' : 'The last one left');
      this.stage.sound('go');
    }
  }

  // ---------------------------------------------------------------- co-pilot

  /** Per slot: hearts lost, who guides (-1: nobody), and whether the team is out of it, as told so far. */
  private readonly hits = new Int8Array(MAX_PLAYERS);
  private readonly guide = new Int8Array(MAX_PLAYERS).fill(-1);
  private readonly ended = new Uint8Array(MAX_PLAYERS);

  /** What happens to the teams, said once. */
  private blindNews(session: MultiplayerSession, players: readonly PlayerInfo[], teams: readonly BlindCar[], run: Readonly<RunInfo>): void {
    const { stage } = this, mine = session.myCar(), t = session.timelineMs(), fresh = run.runId !== this.runId;
    if (fresh) {
      this.runId = run.runId;
      this.toldStart = t > JUST_MS;
      this.ended.fill(0);
    }
    for (const c of teams) {
      const guide = guideOf(players, c.slot), at = guide?.id ?? -1, here = players.some((p) => p.id === c.slot && hasCar(p));
      if (fresh) { this.hits[c.slot] = c.hits; this.guide[c.slot] = at; this.ended[c.slot] = c.alone || !here ? 1 : 0; continue; }
      const names = nameIn(players, c.slot), ours = c.slot === mine;
      if (c.hits > this.hits[c.slot]) {
        this.hits[c.slot] = c.hits;
        const left = HEARTS - c.hits;
        if (run.endless) stage.tell(ours ? `Hit number ${c.hits}` : `${names} had a hit`, ours ? '5 seconds lost. Back on the road in a moment' : `Number ${c.hits}`);
        else if (left <= 0) { this.ended[c.slot] = 1; stage.tell(ours ? 'Out of hearts' : `${names} is out`, ours ? 'That was the last one' : 'No hearts left'); }
        else stage.tell(ours ? 'A heart is gone' : `${names} lost a heart`, ours ? `${left === 1 ? 'One is left' : `${left} are left`}. Back on the road in a moment` : `${left} left`);
        stage.sound(ours ? 'over' : 'leave');
      }
      if (this.ended[c.slot] === 1) continue;
      if (c.alone || !here) {
        this.ended[c.slot] = 1;
        if (c.alone) stage.tell(ours ? 'Nobody is left to guide' : `${names} has no guide any more`, ours ? 'You can see again, but this run does not count' : 'Their run does not count');
      } else if (at >= 0 && at !== this.guide[c.slot]) {
        if (this.guide[c.slot] >= 0) stage.tell(at === session.you ? 'You guide now' : `${nameIn(players, at)} guides now`, ours ? 'Sees the road and says where to go' : names);
        this.guide[c.slot] = at;
      }
    }
    const team = blindCar(teams, mine);
    if (this.toldStart || !(t >= -2500) || !team) return;
    this.toldStart = true;
    const guide = guideOf(players, mine), driver = nameIn(players, mine);
    if (mine === session.you && session.driving) stage.tell('You drive blind', `${guide?.nickname ?? 'Your guide'} tells you where to go`);
    else if (session.guiding) stage.tell('You are the guide', `${driver} sees nothing. Say it early!`);
    else stage.tell(`${driver} drives blind`, `${guide?.nickname ?? 'The guide'} says where to go`);
  }

  // ---------------------------------------------------------------- police chase

  private chase(session: MultiplayerSession, players: readonly PlayerInfo[], c: Readonly<ChaseState>, g: Readonly<Ground>, km: number): void {
    const { places, shown, tags } = this, me = g.viewing ? g.watched : session.you, t = session.timelineMs();
    const police = me >= 0 && isPolice(c, me, t);
    let runners = 0, ahead = Infinity, near = Infinity, behind = Infinity, next = '';
    places.begin();
    for (const p of players) {
      if (p.role !== 'driver' || !hasCar(p)) continue;
      const own = p.id === session.you && !g.viewing, r = session.remotes[p.id], theirs = isPolice(c, p.id, t), z = own ? g.ownZ : r.visible ? r.pose.pz : Number.NaN;
      places.addAt(p.id, z);
      tags[p.id] = theirs ? POLICE_TAG : p.finish !== undefined ? 'OK' : '';
      if (!theirs && p.finish === undefined) {
        runners++;
        if (p.id !== me && z >= g.ownZ && z - g.ownZ < ahead) ahead = z - g.ownZ;
        else if (g.ownZ - z < behind) { behind = g.ownZ - z; next = p.nickname; }
      } else if (theirs && p.id !== me && Math.abs(z - g.ownZ) < Math.abs(near)) near = z - g.ownZ;
    }
    places.end();
    const through = players.some((p) => p.id === me && p.finish !== undefined), run = session.runMs(), left = gateZ(km) - g.ownZ, ends = session.raceEndsInMs();
    shown.count = places.count;
    shown.me = me;
    shown.length = 1000;
    shown.timeMs = g.viewing ? session.playbackMs : run;
    shown.endsInMs = Number.NaN;
    shown.tags = tags;
    shown.place = police ? 'Police' : 'Runner';
    shown.of = '';
    if (police) {
      shown.left = runners === 1 ? '1 runner left' : `${runners} runners left`;
      shown.right = ahead < Infinity ? `next ${this.stage.far(ahead)} ahead` : ' ';
    } else {
      shown.left = through ? 'you got away' : `${this.stage.far(Math.max(0, left))} to the gate`;
      shown.right = near < Infinity ? `police ${this.stage.far(Math.abs(near))} ${near < 0 ? 'behind' : 'ahead'}` : ' ';
    }
    // (A police car that has overtaken everybody has nobody to stay behind.)
    shown.note = !g.viewing && session.farBehind ? `${g.key}: back to the chase` : police && ahead === Infinity && behind < Infinity && !g.crashed ? `${next} ${this.stage.far(behind)} behind you: let them pass` : runners > 0 && ends < CHASE_NOTE_MS ? `The chase ends in ${Math.ceil(ends / 1000)} s` : '';
    this.stage.race(shown);
    this.warnings(session, players, g, police, through, run);
  }

  /** The big sign: the police behind a runner, the runner in front of the police, or the start that is still to come. */
  private warnings(session: MultiplayerSession, players: readonly PlayerInfo[], g: Readonly<Ground>, police: boolean, through: boolean, run: number): void {
    const { stage } = this, me = g.viewing ? g.watched : session.you, sight = session.sight;
    const held = g.viewing ? 0 : session.heldMs();
    if (me < 0 || g.crashed) { this.behindMs = 0; return stage.alarm(''); }
    if (held > 0 && run > -HEAD_START_MS) {
      const s = Math.ceil(held / 1000);
      stage.alarm('police', false, 'You are the police', `They get a head start. You go in ${s}`);
      if (s <= BEEP_ALL && s !== this.beeped && run > 0) { this.beeped = s; stage.sound('count'); }
      return;
    }
    if (police) {
      const own = g.viewing ? undefined : findPlayer(session.state.room, me)?.back, soon = own?.with === undefined ? 0 : own.ms - run, lost = g.viewing ? -1 : session.lostRunner;
      if (soon > 0) return stage.alarm('chase', false, `Back behind ${nameIn(players, own!.with!)} in ${Math.ceil(soon / 1000)}`, 'The clock goes on where it was', sight.share(own!.with!));
      if (lost >= 0) return stage.alarm('chase', false, `${nameIn(players, lost)}'s clock waits at ${sight.secondsLeft(lost)}`, `${g.key}: back behind them`, sight.share(lost));
      const at = sight.catching(me);
      if (at < 0 || sight.clock(at) < SHOWN_FROM_MS) {
        if (!g.viewing) this.radio(session, players, me, run);
        return stage.alarm('');
      }
      const s = sight.secondsLeft(at), wait = sight.waits(at);
      if (wait > 0) return stage.alarm('chase', false, `${nameIn(players, at)}'s clock waits at ${s}`, sight.stands(at) ? 'It goes on when they have passed you' : `It goes on if you are behind them within ${Math.ceil(wait / 1000)} s`, sight.share(at));
      return stage.alarm('chase', s <= HURRY_S, `Stay behind ${nameIn(players, at)}: ${s}`, 'Then they are police too', sight.share(at));
    }
    const ms = through ? 0 : sight.clock(me);
    if (ms < SHOWN_FROM_MS) {
      if (this.behindMs >= LOST_FROM_MS && !through && !g.viewing) { stage.tell('You lost them!', this.behindMs >= SLIPPED_FROM_MS ? stage.slipped() : 'Keep going'); stage.sound('leave'); }
      this.behindMs = 0;
      return stage.alarm('');
    }
    // (They crashed on the way: no way out, and no boost for it.)
    const s = sight.secondsLeft(me), hurry = s <= HURRY_S, wait = sight.waits(me);
    if (wait > 0) { this.behindMs = 0; return stage.alarm('police', false, `The clock waits at ${s}`, sight.stands(me) ? 'Until you have passed the police' : `Keep the police off for ${Math.ceil(wait / 1000)} s`, sight.share(me)); }
    this.behindMs = ms;
    stage.alarm('police', hurry, hurry ? 'SHAKE THEM OFF!' : 'POLICE BEHIND YOU', g.viewing ? `${nameIn(players, me)} joins them in ${s}` : `You join them in ${s}`, sight.share(me));
    if (s !== this.beeped && !g.viewing) { this.beeped = s; stage.sound('count'); }
  }

  /** A colleague is right behind a runner: those who are elsewhere hear where. */
  private radio(session: MultiplayerSession, players: readonly PlayerInfo[], me: number, run: number): void {
    const at = session.sight.helped(me);
    if (at < 0 || !session.remotes[at].visible || (at === this.called && run - this.calledAt < CALL_EVERY_MS) || run - this.calledAt < CALL_EVERY_MS / 3) return;
    this.called = at;
    this.calledAt = run;
    const gap = session.remotes[at].pose.pz - this.ownZ;
    this.stage.tell(`${nameIn(players, session.sight.behind(at))} is on ${nameIn(players, at)}`, `${this.stage.far(Math.abs(gap))} ${gap < 0 ? 'behind' : 'ahead of'} you`);
  }

  /** Who joined the police, who got away, how it ended: said once, when it happens on our timeline. */
  private chaseNews(session: MultiplayerSession, players: readonly PlayerInfo[], c: Readonly<ChaseState>, runId: number): void {
    const t = session.timelineMs(), you = session.you;
    if (!Number.isFinite(t)) return; // (a page just opened does not know yet how late it is)
    let away = 0; // a bit per slot
    for (const p of players) if (p.finish !== undefined) away |= 1 << p.id;
    if (runId !== this.runId) {
      this.runId = runId;
      this.joined = 0;
      // (Whoever comes into a chase under way hears only what is new.)
      while (t > JUST_MS && this.joined < c.joined.length && c.joined[this.joined].ms <= t) this.joined++;
      this.away = t > JUST_MS ? away : 0;
      this.beeped = -1;
      this.behindMs = 0;
      this.called = -1;
      this.calledAt = Number.NEGATIVE_INFINITY;
      this.over = false;
      this.toldStart = t > JUST_MS;
      this.laid = c.spikes && c.spikes.ms <= t ? c.spikes.ms : -1;
    }
    if (!this.toldStart && t >= 0) {
      this.toldStart = true;
      const first = players.filter((p) => isPolice(c, p.id, 0));
      if (!first.some((p) => p.id === you)) this.stage.tell('Run!', `${first.map((p) => p.nickname).join(' and ')} ${first.length === 1 ? 'is' : 'are'} the police`);
    }
    if (this.joined < c.joined.length && c.joined[this.joined].ms <= t) {
      const j = c.joined[this.joined++], took = j.by === TOOK_OVER, left = this.runnersLeft(players, c, t), rest = left === 0 ? 'Nobody is left to catch' : left === 1 ? '1 runner left' : `${left} runners left`;
      if (j.slot === you) {
        const next = this.nextRunner(session, players, c, t);
        this.stage.tell('You are police now', took ? 'The police have left' : left === 0 ? rest : `Your car is faster now. ${next >= 0 ? `Catch ${nameIn(players, next)}!` : rest}`);
        this.stage.sound('go');
      } else {
        this.stage.tell(j.by === you ? `You caught ${nameIn(players, j.slot)}!` : `${nameIn(players, j.slot)} ${took ? 'is the police now' : 'joined the police'}`, rest);
        this.stage.sound(j.by === you ? 'go' : 'leave');
      }
      return;
    }
    if (c.spikes && c.spikes.ms !== this.laid && c.spikes.ms <= t) {
      this.laid = c.spikes.ms;
      if (lies(c.spikes, t)) {
        const mine = c.spikes.by === you, police = isPolice(c, this.shown.me, t), where = `${LANES[c.spikes.lane]}, ${this.stage.far(Math.max(0, c.spikes.z - this.ownZ))} ahead`;
        this.stage.tell(mine ? 'Spikes are down' : police ? `${nameIn(players, c.spikes.by)} laid spikes` : 'Spikes on the road!', where);
        this.stage.sound(police ? 'go' : 'over');
        return;
      }
    }
    const news = away & ~this.away;
    this.away &= away; // (caught just before the gate after all: known a moment later)
    if (news !== 0) {
      const last = players.find((p) => ((news >> p.id) & 1) === 1)!;
      this.away |= 1 << last.id;
      if (last.id === you) { this.stage.tell('You got away!', 'Through the gate'); this.stage.sound('go'); } else this.stage.tell(`${last.nickname} got away`, 'Through the gate');
      return;
    }
    if (!this.over && this.joined === c.joined.length && this.runnersLeft(players, c, t) === 0) {
      this.over = true;
      if (away === 0) this.stage.tell('The police win', 'Nobody got away');
    }
  }

  /** The strip of spikes that was told last: its run time. */
  private laid = -1;

  private runnersLeft(players: readonly PlayerInfo[], c: Readonly<ChaseState>, t: number): number {
    let n = 0;
    for (const p of players) if (p.role === 'driver' && hasCar(p) && p.finish === undefined && !isPolice(c, p.id, t)) n++;
    return n;
  }

  /** The runner nearest to our car, whom a new police car goes after. */
  private nextRunner(session: MultiplayerSession, players: readonly PlayerInfo[], c: Readonly<ChaseState>, t: number): number {
    const own = this.shown.me;
    let at = -1, least = Infinity;
    for (const p of players) {
      if (p.id === own || !hasCar(p) || p.finish !== undefined || isPolice(c, p.id, t) || !session.remotes[p.id].visible) continue;
      const d = Math.abs(session.remotes[p.id].pose.pz - this.ownZ);
      if (d < least) { least = d; at = p.id; }
    }
    return at;
  }
}
