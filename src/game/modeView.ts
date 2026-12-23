// What a mode with rules of its own shows and says while it is played: places, clocks, warnings, who went out. The room
// decides all of it (RoomSnapshot.play); here it only becomes words, sounds and colours. One frame at a time, no DOM.
import type { Play, PlayerInfo } from '../net/protocol';
import { hasCar } from '../ui/lobbyState';
import type { Alarm } from '../ui/modeHud';
import type { RaceShown } from '../ui/runHud';
import type { MultiplayerSession } from './multiplayer';
import { modeOf } from './race';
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
  alarm(alarm: Alarm, hurry?: boolean, big?: string, small?: string): void;
  /** A short message over the road. */
  tell(big: string, small: string): void;
  sound(name: 'count' | 'go' | 'over' | 'leave'): void;
  /** The car of this slot is taken off the road now. */
  vanish(slot: number): void;
}

/** Where the cars are, for the places: ours in the simulation, the others as drawn. */
export interface Ground {
  /** Riding, watching, or out: not our own car. */
  viewing: boolean;
  /** World z of the car the camera is with. */
  ownZ: number;
  watched: number;
}

/** Words change this often, ms: nobody reads faster, and nothing is made in between. */
const EVERY_MS = 100;

const metres = (m: number): string => `${Math.max(0, Math.round(m))} m`;

export class ModeView {
  private runId = -1;
  private cuts = 0;
  private won = -1;
  private duelTold = false;
  private beeped = -1;
  private next = 0;

  constructor(private readonly stage: ModeStage, private readonly places: RaceRun, private readonly shown: RaceShown) {}

  /** Every frame. False: no run in a room, or its mode has nothing of its own to show. */
  frame(session: MultiplayerSession | null, ground: Readonly<Ground>, now: number): boolean {
    const room = session?.state.room, run = room?.run;
    if (!session || !room || !run || room.phase !== 'running' || modeOf(run.race) !== 'last') {
      this.stage.alarm('');
      this.next = 0;
      return false;
    }
    if (now < this.next) return true;
    this.next = now + EVERY_MS;
    const play = session.play;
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
    shown.left = clock ? `Next cut in ${Math.ceil(left / 1000)} s` : play?.cut && play.cut.won < 0 ? '' : ' ';
    const nameOf = (id: number): string => players.find((p) => p.id === id)?.nickname ?? '';
    let gap = 0;
    if (last && ahead && at > 0) {
      const mine = places.order[at - 1];
      gap = at === n ? 1000 * (ahead.share - mine.share) : 1000 * (mine.share - last.share);
      shown.right = at === n ? `${metres(gap)} to ${nameOf(ahead.id)}` : `${metres(gap)} safe`;
    } else shown.right = ' ';
    shown.note = clock && n === 2 ? 'Final two: the next cut decides' : '';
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
}
