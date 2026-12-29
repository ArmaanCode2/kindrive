// What the folded groups of the lobby say while they are closed, when one opens by itself, and which button is the next step.
// Pure, no DOM: lobbyScreen.ts draws it. A group is closed because most people never need it, so its line must say what is set,
// and it opens when it holds something only the player can answer.
import { GUIDE_SEAT } from '../game/copilot';
import { hasTeams, type Mode } from '../game/race';
import type { TrafficLevel } from '../traffic/conveyor';
import type { SkyChoice } from '../world/conditions';
import { findPlayer, type LobbyView } from './lobbyState';
import { TIME_NAMES, TRAFFIC_NAMES, WEATHER_NAMES } from './skyPicker';

const SEAT_WORDS = ['', 'front seat', 'rear left', 'rear right'] as const;

/** How many are here now (somebody who has lost the connection is not). */
export const hereIn = (v: Readonly<LobbyView>): number => v.players.reduce((n, p) => n + (p.connected ? 1 : 0), 0);

/** Who sits in front beside the driver `id`. (Perhaps without a connection: they keep the seat, but the run would start without them.) */
const guideFor = (v: Readonly<LobbyView>, id: number) => v.players.find((p) => p.role === 'passenger' && p.seat?.car === id && p.seat.seat === GUIDE_SEAT);

/** "Driving my own car", "Riding with Ann, front seat": the line of the group with the seats. */
export function seatLine(v: Readonly<LobbyView>, mode: Mode): string {
  const me = v.me, teams = hasTeams(mode);
  if (!me) return '';
  if (me.role === 'spectator') return 'Watching';
  if (me.role === 'driver') {
    if (!teams || v.players.length < 2) return 'Driving my own car';
    const guide = guideFor(v, me.id);
    if (mode === 'duo') return !guide ? 'Steering, nobody has the pedals yet' : guide.connected ? `Steering, ${guide.nickname} has the pedals` : `Steering, ${guide.nickname} is offline`;
    return !guide ? 'Driving, nobody guides me yet' : guide.connected ? `Driving, ${guide.nickname} guides me` : `Driving, ${guide.nickname} is offline`;
  }
  const driver = me.seat && findPlayer(v.room, me.seat.car);
  if (!me.seat || !driver) return 'Riding along';
  if (mode === 'duo' && me.seat.seat === GUIDE_SEAT) return `Gas and brake for ${driver.nickname}, front seat`;
  return teams && me.seat.seat === GUIDE_SEAT ? `Guiding ${driver.nickname}, front seat` : `Riding with ${driver.nickname}, ${SEAT_WORDS[me.seat.seat]}`;
}

/** "Rain, sunset, normal traffic, no bumping": the line of the group with the weather. `traffic` null: the mode has its own. `more`: what else is switched on, in a few words each. */
export function roadLine(sky: Readonly<SkyChoice>, traffic: TrafficLevel | null, bumping: boolean, mode: Mode, more: readonly string[] = []): string {
  const time = TIME_NAMES[sky.time].toLowerCase(), any = sky.time === 'random';
  // (Last one out without a weather picked: it starts fine and gets worse, see RISING in world/conditions.ts.)
  const said = sky.weather !== 'random' ? [WEATHER_NAMES[sky.weather as keyof typeof WEATHER_NAMES], any ? 'random time' : time]
    : mode === 'last' ? ['Weather gets worse', any ? 'random time' : time] : any ? ['Random weather and time'] : ['Random weather', time];
  if (traffic !== null) said.push(traffic === 'packed' ? 'rush hour' : `${TRAFFIC_NAMES[traffic].toLowerCase()} traffic`);
  return [...said, bumping ? 'bumping' : 'no bumping', ...more].join(', ');
}

/** The questions about the seat that only this player can answer. `lost`: they had one, and it is gone without their doing. */
export type Question = 'denied' | 'lost' | 'nobody drives' | 'no guide';
export function seatAsks(v: Readonly<LobbyView>, mode: Mode, lost: boolean): Question[] {
  const all: Question[] = [];
  if (v.denied) all.push('denied');
  if (lost) all.push('lost');
  if (v.ready?.blocked) all.push('nobody drives');
  if (hasTeams(mode) && v.me?.role === 'driver' && hereIn(v) > 1 && !guideFor(v, v.me.id)?.connected) all.push('no guide');
  return all;
}

/**
 * Whether a group is open. The player's own click decides, and nothing closes it under their hands: once they have opened it or done
 * something in it, only they close it. It opens by itself when a new question comes up (once for each: whoever closes it again has
 * seen it), and in a mode where the group is the point of it; if they left it alone, it closes again after that mode.
 */
export class Fold {
  open = false;
  private asked: readonly Question[] = [];
  private point = false;
  /** Opened, closed or used by the player since it last opened by itself. */
  private touched = false;

  toggle(): void {
    this.open = !this.open;
    this.touched = true;
  }

  /** The player does something in it. */
  use(): void {
    this.touched = true;
  }

  /** After every change in the room. `asks`: the questions in it now; `point`: the mode is about this group. */
  look(asks: readonly Question[], point: boolean): void {
    if (point !== this.point) {
      this.point = point;
      if (!point) this.open &&= this.touched || asks.length > 0;
      else if (!this.open) { this.open = true; this.touched = false; }
    }
    if (asks.some((q) => !this.asked.includes(q))) this.open = true;
    this.asked = asks;
  }
}

/** The one button that is the next step for this player; null: there is nothing to do but wait. */
export type Step = 'copy' | 'ready' | 'drive' | 'retry' | 'reload' | 'menu';
export function nextStep(v: Readonly<LobbyView>): Step | null {
  if (v.error) return v.error.action;
  if (v.screen !== 'lobby' || !v.me) return null;
  if (v.ready?.blocked) return 'drive'; // (everybody is ready, and nobody drives)
  if (v.me.ready) return null;
  return hereIn(v) < 2 ? 'copy' : 'ready';
}
