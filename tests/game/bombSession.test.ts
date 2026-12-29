// The session of a page and the engine of its car: a pass of the bomb changes it as it is, a catch in a police chase makes the car a ghost as ever, and
// what goes to the room as the page is hidden. Without a simulation, on hand-driven time.
import { beforeEach, describe, expect, it } from 'vitest';
import { draw, endHold, newBomb, pass } from '../../src/game/bomb';
import { MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import { createSnapshot } from '../../src/game/snapshot';
import type { ConnectionState, RoomConnection, RoomConnectionOptions } from '../../src/net/contracts';
import { BUILD_ID, type Play, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';

const T0 = 1_000_000;
let now = 0;
/** What went out, in its order. */
let out: string[] = [];
let calls: unknown[][] = [];
let session: MultiplayerSession;
let conn: Conn;

class Conn implements RoomConnection {
  state: ConnectionState = 'connecting';
  readonly clock = { synced: true, rttMs: 40, now: () => now, addSample: () => {} };
  room: RoomSnapshot | null = null;
  you = -1;
  constructor(readonly opts: RoomConnectionOptions) {}
  connect(): void {}
  close(): void {}
  sendControl(msg: { t: string }): void { out.push(msg.t); }
  sendCarState(): void { out.push('place'); }
  flush(): void { out.push('flush'); }
  sendHeadState(): void {}
}

const player = (id: number): PlayerInfo => ({ id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'driving', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'brz' });
const room = (play?: Play): RoomSnapshot => ({
  code: 'ABC234', phase: 'running', players: [player(0), player(1)], build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE,
  run: { runId: 1, seed: 7, t0: T0, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE }, ...(play ? { play } : {}),
});
/** The room says so, and a picture goes by at run time `ms`. */
function at(ms: number, play?: Play): void {
  now = T0 + ms;
  conn.opts.events.onMessage({ t: 'room', room: room(play) });
  session.beforeSteps(true);
  session.afterStep();
  session.afterSteps(ms / 1000);
}

beforeEach(() => {
  now = T0; out = []; calls = [];
  const snapshot = createSnapshot(new Set());
  const host: RunHost = { snapshot, startRun: (...how) => { calls.push(['start', how[5]]); }, retune: (...how) => { calls.push(how); }, blowUp: () => { calls.push(['blowUp']); }, setClockFrozen() {}, syncRunTime: (s) => { snapshot.runTime = s; }, setPaused() {} };
  session = new MultiplayerSession({ code: 'ABC234', url: 'ws://x', nickname: 'Ann', clientId: 'cid', host, localNow: () => now, createConnection: (o) => (conn = new Conn(o)) });
  session.connect();
  conn.state = 'open';
  conn.opts.events.onStateChange('open');
  conn.opts.events.onMessage({ t: 'welcome', you: 0, room: { ...room(), phase: 'lobby', run: null }, now });
});

describe('the engine of our car', () => {
  it('Pass the Bomb: from the run time of the pass on, and never a ghost for it', () => {
    const bomb = newBomb(2);
    at(100, { bomb });
    draw(bomb, 0, 5000);
    at(4600, { bomb }); at(4990, { bomb });
    expect(calls).toEqual([['start', 'runner']]); // (known, but not yet)
    at(5010, { bomb });
    pass(bomb, 1, 9000);
    at(9100, { bomb }); at(9200, { bomb });
    expect(calls).toEqual([['start', 'runner'], ['police', false], ['runner', false]]);
  });

  it('a police chase asks for it as before', () => {
    const chase = { first: 2, runners: 1, joined: [] as { slot: number; ms: number; by: number }[] };
    at(100, { chase });
    at(12_000, { chase: { ...chase, joined: [{ slot: 0, ms: 11_900, by: 1 }] } });
    expect(calls).toEqual([['start', 'runner'], ['police']]);
  });

  it('and a plain drive never', () => {
    at(100); at(9000);
    expect(calls).toEqual([['start', 'own']]);
  });
});

describe('the bang in our own car', () => {
  const crash = { px: 0, py: 0.6, pz: 100, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1 };
  /** We have the bomb, and its time was up at 9000. */
  const due = (): ReturnType<typeof newBomb> => { const bomb = newBomb(2); at(100, { bomb }); draw(bomb, 0, 5000); bomb.holds[0].zero = 9000; at(8900, { bomb }); at(9100, { bomb }); calls = []; return bomb; };

  it('once, as soon as the room says so', () => {
    const bomb = due();
    endHold(bomb, 9150, true);
    at(9200, { bomb }); at(9250, { bomb });
    expect(calls).toEqual([['blowUp'], ['runner', false]]);
  });

  it('also if how it ended is here before the news that it did, and then not again', () => {
    const bomb = due();
    conn.opts.events.onMessage({ t: 'event', kind: 'crash', car: 0, at: T0 + 9150, runMs: 9150, state: crash, seed: 1, occupants: [0], seats: [0], life: 1 });
    at(9200, { bomb });
    expect(calls).toEqual([['blowUp']]);
    endHold(bomb, 9150, true); at(9250, { bomb });
    expect(calls.filter((c) => c[0] === 'blowUp')).toHaveLength(1);
  });

  it('not when it went off long ago, while the page was hidden', () => {
    const bomb = due();
    endHold(bomb, 9150, true);
    at(14_000, { bomb }); at(14_100, { bomb });
    expect(calls.filter((c) => c[0] === 'blowUp')).toEqual([]);
  });
});

describe('as the page is hidden', () => {
  it('Pass the Bomb: the newest place is at the room before the news', () => {
    const bomb = newBomb(2);
    at(3000, { bomb }); out = [];
    session.setHidden(true);
    expect(out).toEqual(['place', 'flush', 'pause', 'place']);
  });

  it('in the other modes it is as it was', () => {
    at(3000); out = [];
    session.setHidden(true);
    expect(out).toEqual(['pause', 'place']);
  });
});
