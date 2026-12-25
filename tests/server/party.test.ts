// Party night in the room: the modes come in turn by themselves, everybody has a car again after Co-pilot, and the results carry what the awards need.
import { describe, expect, it } from 'vitest';
import { PARTY } from '../../src/game/party';
import { choiceOf, modeOf } from '../../src/game/race';
import { Harness, type Sock } from './harness';

class Night {
  readonly h = new Harness();
  readonly socks: Sock[];
  constructor(n: number) { this.socks = Array.from({ length: n }, () => this.h.join()); this.h.send(this.socks[0], { t: 'race', race: PARTY[0] }); }
  get room() { return this.h.room.snapshot()!; }
  /** One round: everybody ready, the drivers leave their cars again after a second or two. */
  round(during: () => void = () => {}): void {
    this.h.advance(11_000); for (const s of this.socks) if (!s.closed) this.h.send(s, { t: 'ready', ready: true }); expect(this.room.phase).toBe('running'); this.h.toT0(); this.h.advance(1500); during();
    for (const q of this.room.players) if (this.room.phase === 'running' && q.status === 'driving') this.h.send(this.socks[q.id], { t: 'leaveCar' }); expect(this.room.phase).toBe('lobby');
  }
}

describe('party night', () => {
  it('goes on to the next mode after each round, bumping as each of them has it, and everybody drives again after Co-pilot', () => {
    const n = new Night(4), seen: string[] = [], bumping: boolean[] = [];
    for (let i = 0; i < 5; i++) { n.round(() => { seen.push(modeOf(n.room.run!.race)); bumping.push(n.room.run!.bumping === true); if (seen[i] === 'copilot') expect(n.room.play!.blind!.map((b) => b.crew)).toEqual([[0, 1], [2, 3]]); }); expect(n.room.race.party).toBe(true); expect(modeOf(n.room.raced!)).toBe(seen[i]); }
    expect(seen).toEqual(['race', 'last', 'chase', 'copilot', 'race']); expect(bumping).toEqual([false, false, true, false, false]); expect(n.room.players.every((q) => q.role === 'driver')).toBe(true);
    for (let i = 0; i < 3; i++) n.round(() => { if (n.room.play?.blind) expect(n.room.play.blind.map((b) => b.crew)).toEqual([[1, 0], [3, 2]]); }); // (whoever guided drives this time)
  });
  it('a restart stays with the mode, and the leader can stop it at any time', () => {
    const n = new Night(2); n.round(() => { n.h.toRestartable(); for (const s of n.socks) n.h.send(s, { t: 'restart', press: true }); n.h.sync(); expect(n.room.run!.runId).toBe(2); expect(modeOf(n.room.run!.race)).toBe('race'); n.h.toT0(); n.h.advance(1000); }); expect(modeOf(n.room.race)).toBe('last');
    n.h.advance(1000); n.h.send(n.socks[0], { t: 'race', race: choiceOf('chase', 5) }); n.round(); expect(n.room.race).toEqual(choiceOf('chase', 5));
    const m = new Night(3); m.round(() => m.h.send(m.socks[0], { t: 'race', race: { ...choiceOf('chase', 5), party: true } })); expect(modeOf(m.room.race)).toBe('chase'); // (picked while the race was on: that one is next, it is not skipped)
  });
  it('picked during an ordinary race it begins with its first round, which is a race too', () => {
    const n = new Night(3); n.h.send(n.socks[0], { t: 'race', race: choiceOf('race', 5) });
    n.round(() => { n.h.advance(1000); n.h.send(n.socks[0], { t: 'race', race: PARTY[0] }); }); expect(n.room.race).toEqual(PARTY[0]);
    n.round(); expect(modeOf(n.room.race)).toBe('last');
  });
  it('alone it stays with the race', () => { const n = new Night(1); n.round(); expect(n.room.race).toEqual(PARTY[0]); });
  it('the closest pass of each driver stands in the results of that run, and in no other', () => {
    const n = new Night(2); n.round(() => { for (const cm of [60, 14, 30]) n.h.send(n.socks[1], { t: 'pass', cm }); }); expect(n.room.results!.map((r) => [r.id, r.pass]).sort()).toEqual([[0, undefined], [1, 14]]);
    n.round(); expect(n.room.results!.every((r) => r.pass === undefined)).toBe(true); n.h.send(n.socks[1], { t: 'pass', cm: 1.5 }); expect(n.socks[1].last('error')?.code).toBe('BAD_MESSAGE');
  });
});
