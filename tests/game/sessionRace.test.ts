// Race mode between this page's session and the real room logic: the leader's choice, the time at the gate, the touch.
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import { gateZ, type RaceChoice } from '../../src/game/race';
import { createSnapshot } from '../../src/game/snapshot';
import { encodeCarState } from '../../src/net/codec';
import type { CarStateRecord, ConnectionState, RoomConnection, RoomConnectionOptions } from '../../src/net/contracts';
import { BUILD_ID, CAR_STATE_BYTES, type ClientMessage } from '../../src/net/protocol';
import { frame as still, Harness, type Sock } from '../server/harness';

let h: Harness, link: Link, me: MultiplayerSession, races: RaceChoice[];
const snapshot = createSnapshot(new Set());
const host: RunHost = { snapshot, startRun: (_seed, _slot, _car, _sky, race) => { races.push(race); }, setClockFrozen() {}, syncRunTime: (s) => { snapshot.runTime = s; }, setPaused() {} };

class Link implements RoomConnection {
  state: ConnectionState = 'connecting';
  readonly clock = { synced: true, rttMs: 0, now: () => h.t, addSample: () => {} };
  room = null; you = -1; sock!: Sock; deaf = false;
  readonly controls: ClientMessage[] = [];
  private read = 0;
  constructor(readonly opts: RoomConnectionOptions) {}
  connect(): void { this.sock = h.connect('me'); h.send(this.sock, this.opts.hello); this.pump(); }
  close(): void {}
  sendHeadState(): void {}
  sendCarState(rec: CarStateRecord): void { const b = new ArrayBuffer(CAR_STATE_BYTES); encodeCarState(rec, new DataView(b)); h.frameFrom(this.sock, b); }
  sendControl(msg: ClientMessage): void { this.controls.push(msg); if (this.deaf) return; h.send(this.sock, msg); this.pump(); }
  pump(): void {
    while (this.read < this.sock.sent.length) {
      const d = this.sock.sent[this.read++];
      if (typeof d !== 'string') continue;
      const msg = JSON.parse(d);
      if (msg.t === 'welcome' && this.state !== 'open') { this.state = 'open'; this.opts.events.onStateChange('open'); }
      this.opts.events.onMessage(msg);
    }
  }
}

const frame = (ms = 16) => { h.advance(ms); h.sync(); link.pump(); me.beforeSteps(true); me.afterSteps(snapshot.runTime); };
const at = (z: number) => { snapshot.originZ = 0; snapshot.carCurr.z = snapshot.carPrev.z = z; };
const told = (t: ClientMessage['t']) => link.controls.filter((m) => m.t === t).length;

/** Me (the leader) and one friend, a race of 5 km under way. */
function racing(strict = false): Sock {
  me = new MultiplayerSession({ code: 'ABC234', url: 'ws://x', nickname: 'Me', clientId: 'cid-me', host, localNow: () => h.t, createConnection: (o) => (link = new Link(o)) });
  me.connect();
  const b = h.join('b', { build: BUILD_ID });
  link.pump();
  me.chooseRace({ km: 5, strict });
  expect(me.race).toEqual({ km: 5, strict }); expect(h.room.snapshot()?.race).toEqual({ km: 5, strict });
  me.toggleReady(); h.send(b, { t: 'ready', ready: true }); link.pump();
  frame(); h.toT0(); at(20); frame();
  return b;
}

/** So many seconds on the road, up to the gate for us: both cars go on telling where they are. */
function drive(friend: Sock, seconds: number): void {
  for (let i = 1; i <= seconds; i++) {
    h.advance(1000); h.frameFrom(friend, still());
    const f = still(); new DataView(f).setInt32(13, Math.round((20 + ((gateZ(5) - 20) * i) / seconds) * 100), true);
    h.frameFrom(link.sock, f);
  }
}

beforeEach(() => { h = new Harness(); races = []; });

describe('a race through the session', () => {
  it('starts the run as the race the leader picked', () => {
    racing();
    expect(races).toEqual([{ km: 5, strict: false }]); expect(me.timelineRace.km).toBe(5); expect(me.raceEndsInMs()).toBeNaN();
  });

  it('tells the time at the gate with the newest position first, again after a lost message, and no more once the room has it', () => {
    drive(racing(), 90); at(gateZ(5) + 1);
    link.deaf = true; me.reportFinish(snapshot.runTime * 1000 + 90_000);
    expect(told('finish')).toBe(1); expect(h.player(0)?.finish).toBeUndefined();
    link.deaf = false; frame(500); expect(told('finish')).toBe(1);
    frame(600); expect(told('finish')).toBe(2);
    expect(h.player(0)?.finish).toBeGreaterThan(80_000); expect(h.player(0)?.status).toBe('driving');
    expect(me.raceEndsInMs()).toBeGreaterThan(50_000);
    for (let i = 0; i < 10; i++) frame(500);
    expect(told('finish')).toBe(2);
    me.reportFinish(99_000); expect(told('finish')).toBe(2);
  });

  it('through the gate and then a crash, with the connection away for both: the finish is told first and counts', () => {
    drive(racing(), 90); at(gateZ(5) + 1); link.deaf = true;
    me.reportFinish(snapshot.runTime * 1000 + 90_000); frame(100); at(gateZ(5) + 30);
    const s = { px: 0, py: 0, pz: gateZ(5) + 30, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 20, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: -1 };
    me.reportCrash(snapshot.runTime * 1000, s); link.deaf = false; frame(1200);
    expect(h.player(0)).toMatchObject({ status: 'out' }); expect(h.player(0)?.finish).toBeGreaterThan(80_000);
  });

  it('a touch puts us out in a strict race only', () => {
    racing(true); h.advance(5000); me.reportTouch();
    expect(told('touch')).toBe(1); expect(h.player(0)?.status).toBe('out');
    for (let i = 0; i < 4; i++) frame(600);
    expect(told('touch')).toBe(1);
  });
  it('and does nothing in an open one', () => { racing(false); h.advance(5000); me.reportTouch(); expect(told('touch')).toBe(0); expect(h.player(0)?.status).toBe('driving'); });

  it('somebody else picks: ours is not sent', () => {
    const b = h.join('b', { build: BUILD_ID });
    me = new MultiplayerSession({ code: 'ABC234', url: 'ws://x', nickname: 'Me', clientId: 'cid-me', host, localNow: () => h.t, createConnection: (o) => (link = new Link(o)) });
    me.connect(); me.chooseRace({ km: 20, strict: false }); expect(told('race')).toBe(0);
    h.send(b, { t: 'race', race: { km: 10, strict: true } }); link.pump(); expect(me.race).toEqual({ km: 10, strict: true });
  });
});
