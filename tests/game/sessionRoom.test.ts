// A real MultiplayerSession against the real room logic (the server test harness), without a network:
// what the client tells the room, and what the room makes of it (away rule, rate limits, removal).
import { beforeEach, describe, expect, it } from 'vitest';
import { MultiplayerSession, type RunHost } from '../../src/game/multiplayer';
import { createSnapshot } from '../../src/game/snapshot';
import type { ConnectionState, RoomConnection, RoomConnectionOptions } from '../../src/net/contracts';
import { AWAY_AFTER_MS, BUILD_ID, PING_INTERVAL_MS, type ClientMessage } from '../../src/net/protocol';
import { lobbyView } from '../../src/ui/lobbyState';
import { Harness, type Sock } from '../server/harness';

let h: Harness;

/** The session's connection, wired straight to the room. */
class Link implements RoomConnection {
  state: ConnectionState = 'connecting';
  readonly clock = { synced: true, rttMs: 0, now: () => h.t, addSample: () => {} };
  room = null;
  you = -1;
  sock!: Sock;
  readonly controls: ClientMessage[] = [];
  private read = 0;

  constructor(readonly opts: RoomConnectionOptions) {}

  connect(): void {
    this.sock = h.connect('me');
    this.read = 0;
    h.send(this.sock, this.opts.hello);
    this.pump();
  }
  close(): void {}
  sendCarState(): void {}
  sendHeadState(): void {}
  sendControl(msg: ClientMessage): void {
    this.controls.push(msg);
    h.send(this.sock, msg);
    this.pump();
  }
  /** Hands the session everything the room sent (as connection.ts does: open first, then the welcome). */
  pump(): void {
    while (this.read < this.sock.sent.length) {
      const d = this.sock.sent[this.read++];
      if (typeof d !== 'string') continue;
      const msg = JSON.parse(d);
      if (msg.t === 'welcome' && this.state !== 'open') {
        this.state = 'open';
        this.opts.events.onStateChange('open');
      }
      this.opts.events.onMessage(msg);
    }
  }
  /** The link breaks and comes back. */
  reconnect(): void {
    h.drop(this.sock);
    this.state = 'reconnecting';
    this.opts.events.onStateChange('reconnecting');
    this.connect();
  }
}

const host: RunHost = {
  snapshot: createSnapshot(new Set()), startRun() {}, setClockFrozen() {}, syncRunTime() {}, setPaused() {},
};

let link: Link;
let pingedAt = 0;
let me: MultiplayerSession;

function join(hidden = false): void {
  me = new MultiplayerSession({
    code: 'ABC234', url: 'ws://x', nickname: 'Me', clientId: 'cid-me', host, localNow: () => h.t,
    createConnection: (o) => (link = new Link(o)),
  });
  me.setHidden(hidden);
  me.connect();
}

/** Time passes with the others driving; the session sees every message. */
function pass(ms: number, talkers: Sock[] = []): void {
  if (talkers.length > 0) h.drive(ms, talkers);
  else h.idle(h.t + ms);
  if (h.t - pingedAt >= PING_INTERVAL_MS) {
    pingedAt = h.t;
    h.send(link.sock, { t: 'ping', t1: 1 }); // the page's own
  }
  link.pump();
}

const mine = () => h.player(me.state.you);
const other = (name: string) => h.join(name, { build: BUILD_ID });

beforeEach(() => {
  h = new Harness();
  pingedAt = 0;
});

describe('session and room: hidden tabs and the away rule', () => {
  it('a tab hidden in the lobby stops blocking the start after AWAY_AFTER_MS, and counts again when it is back', () => {
    const b = other('b');
    join();
    me.setHidden(true);
    h.send(b, { t: 'ready', ready: true });
    pass(AWAY_AFTER_MS - 1000);
    expect(h.room.snapshot()?.phase).toBe('lobby');
    pass(2000);
    expect(h.room.snapshot()?.phase).toBe('running');
    expect(mine()).toMatchObject({ away: true, status: 'waiting' });
    me.setHidden(false);
    expect(mine()?.away).toBe(false);
  });

  it('a page that opens in a background tab says so', () => {
    other('b');
    join(true);
    pass(AWAY_AFTER_MS + 1000);
    expect(mine()?.away).toBe(true);
  });

  it('says it again after a reconnect: the room forgets it with the old socket', () => {
    other('b');
    join();
    me.setHidden(true);
    link.reconnect();
    pass(AWAY_AFTER_MS + 1000);
    expect(mine()?.away).toBe(true);
  });

  it('a hidden rider counts as away too', () => {
    const b = other('b');
    join();
    me.chooseRole('passenger', { car: 0, seat: 1 });
    me.toggleReady();
    h.send(b, { t: 'ready', ready: true });
    link.pump();
    expect(mine()?.status).toBe('riding');
    h.toT0();
    me.setHidden(true);
    pass(AWAY_AFTER_MS + 1000, [b]);
    expect(mine()?.away).toBe(true);
  });

  it('a driver who was hidden too long, comes back and votes is not marked away, and drives the next run', () => {
    const b = other('b');
    join();
    me.toggleReady();
    h.send(b, { t: 'ready', ready: true });
    h.toT0();
    link.pump();
    me.setHidden(true);
    pass(20_000, [b]);
    expect(mine()?.status).toBe('out');
    me.setHidden(false);
    me.toggleRestart();
    pass(AWAY_AFTER_MS + 20_000, [b]);
    expect(mine()).toMatchObject({ away: false, restart: true });
    h.send(b, { t: 'restart', press: true });
    expect(mine()?.status).toBe('driving');
  });

  it('someone out who watches and touches the controls now and then is not away; one who does nothing is', () => {
    const b = other('b');
    join();
    me.toggleReady();
    h.send(b, { t: 'ready', ready: true });
    h.toT0();
    link.pump();
    pass(1000, [b]);
    me.leaveCar();
    const sent = link.controls.length;
    for (let i = 0; i < 100; i++) {
      pass(1000, [b]);
      me.noteActivity(); // e.g. the mouse moves
    }
    expect(mine()).toMatchObject({ status: 'out', away: false });
    expect(link.controls.length - sent).toBeLessThanOrEqual(5); // not one message per movement
    pass(AWAY_AFTER_MS + 30_000, [b]);
    expect(mine()?.away).toBe(true);
    me.noteActivity();
    expect(mine()?.away).toBe(false); // back at once
  });

  it('a leader who walked off with the lobby on screen loses the lead; one who moves the mouse keeps it', () => {
    join(); // first in: the leader
    const b = other('b');
    h.send(b, { t: 'ready', ready: true });
    link.pump();
    for (let i = 0; i < 90; i++) {
      pass(1000);
      me.noteActivity();
    }
    expect(mine()).toMatchObject({ away: false, leader: true });
    pass(AWAY_AFTER_MS + 26_000);
    expect(mine()).toMatchObject({ away: false, leader: false });
    expect(h.room.snapshot()?.phase).toBe('lobby'); // still counted: nobody is left out
  });

  it('a dropped connection does not make an idle player present again', () => {
    const b = other('b');
    join();
    me.toggleReady();
    h.send(b, { t: 'ready', ready: true });
    h.toT0();
    link.pump();
    pass(1000, [b]);
    me.leaveCar();
    pass(AWAY_AFTER_MS + 1000, [b]);
    expect(mine()?.away).toBe(true);
    link.reconnect();
    expect(mine()?.away).toBe(true);
  });
});

describe('session and room: fast tapping', () => {
  /** Ten taps a second for ten seconds. */
  function mash(tap: (i: number) => void, talkers: Sock[]): void {
    for (let i = 0; i < 100; i++) {
      tap(i);
      pass(100, talkers);
    }
  }

  it('hammering Ready, or clicking through the roles, never gets you thrown out', () => {
    other('b');
    join();
    mash(() => me.toggleReady(), []);
    expect(link.sock.closed).toBeNull();
    mash((i) => me.chooseRole(i % 2 ? 'driver' : 'spectator'), []);
    expect(link.sock.closed).toBeNull();
    pass(2000);
    me.toggleReady();
    expect(mine()?.ready).toBe(link.controls.at(-1)?.t === 'ready' && (link.controls.at(-1) as { ready: boolean }).ready);
  });

  it('hammering G and R together in a run does not either, and hiding the tab still gets through', () => {
    const b = other('b');
    join();
    me.toggleReady();
    h.send(b, { t: 'ready', ready: true });
    h.toT0();
    link.pump();
    const drive = [b, link.sock];
    mash((i) => (i % 3 ? me.toggleHazards() : me.toggleRestart()), drive);
    expect(link.sock.closed).toBeNull();
    me.setHidden(true);
    expect(mine()?.status).toBe('paused');
  });

  it('the first taps act at once', () => {
    other('b');
    join();
    me.toggleReady();
    expect(mine()?.ready).toBe(true);
    me.toggleReady();
    expect(mine()?.ready).toBe(false);
    me.toggleReady();
    expect(mine()?.ready).toBe(true);
  });
});

describe('session and room: removed by the leader', () => {
  it('ends the session with its own screen, and does not reconnect by itself', () => {
    const b = other('b');
    join();
    h.send(b, { t: 'remove', id: me.state.you });
    link.pump();
    expect(me.state.failure?.kind).toBe('REMOVED');
    expect(lobbyView(me.state).error).toMatchObject({ title: 'You were removed from the room', action: 'menu' });
  });

  it('the leader removes through the session; nobody else can', () => {
    join();
    other('b');
    link.pump();
    expect(lobbyView(me.state).canRemove).toBe(true);
    me.removePlayer(1);
    expect(h.room.snapshot()?.players).toHaveLength(1);
    h = new Harness();
    other('b');
    join();
    expect(lobbyView(me.state).canRemove).toBe(false);
    me.removePlayer(0);
    expect(link.controls).toHaveLength(0);
  });
});
