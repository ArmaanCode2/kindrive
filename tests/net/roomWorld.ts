// Test helpers: the game's connection (createMeshConnection) against the REAL room rules (server/room.ts, through
// the server test harness), with a delay in between and a fake RTCPeerConnection, all on hand-driven time.
import type { BumpMessage } from '../../src/net/bumpMessage';
import type { CarStateRecord, DirectCrash, RoomConnection } from '../../src/net/contracts';
import { createMeshConnection } from '../../src/net/index';
import type { PedalFrame } from '../../src/net/pedalFrames';
import type { LinkMesh } from '../../src/net/links';
import { PROTOCOL_VERSION, type ServerMessage } from '../../src/net/protocol';
import { Harness, type Sock } from '../server/harness';
import { AsyncTimers, FakeRtc } from './fakeRtc';

/** A room with real rules, and WebSockets to it with a delay each way. */
export class RoomWorld {
  readonly timers = new AsyncTimers();
  readonly rtc = new FakeRtc(this.timers);
  readonly hub = new Harness();
  /** One-way delay to the room, ms. */
  roomMs = 50;
  /** More delay from the room to one player (by name). */
  readonly slower = new Map<string, number>();
  readonly sockets: { sock: Sock; ws: RoomSocket }[] = [];
  private readonly t0 = this.hub.t;
  /** Everything clients sent to the room, as text or 'binary'. */
  sent: { name: string; data: string | ArrayBuffer }[] = [];

  /** The room's clock follows the timers. */
  sync(): void { this.hub.t = this.t0 + this.timers.now; }

  async advance(ms: number): Promise<void> {
    // The harness runs the room's alarms when synced; do it now and then.
    for (let left = ms; left > 0; left -= 250) {
      await this.timers.advance(Math.min(250, left));
      this.sync();
      this.hub.sync();
      this.flush();
    }
  }

  /** What the room put on its sockets goes out, in order, after the delay. */
  flush(): void {
    for (const { sock, ws } of this.sockets) {
      for (const data of sock.sent.splice(0)) {
        this.timers.set(() => ws.deliver(typeof data === 'string' ? data : data.slice(0)), this.roomMs + (this.slower.get(sock.name) ?? 0));
      }
      if (sock.closed && !ws.closing) {
        ws.closing = true;
        const { code, reason } = sock.closed;
        this.timers.set(() => ws.shut(code, reason), this.roomMs);
      }
    }
  }

  socketImpl(name: string): typeof WebSocket {
    const world = this;
    return class { constructor() { return new RoomSocket(world, name) as never; } } as unknown as typeof WebSocket;
  }
}

class RoomSocket {
  readyState = 0;
  binaryType = 'blob';
  bufferedAmount = 0;
  closing = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  private sock: Sock | null = null;
  constructor(private readonly world: RoomWorld, private readonly name: string) {
    world.timers.set(() => {
      world.sync();
      this.sock = world.hub.connect(name);
      world.sockets.push({ sock: this.sock, ws: this });
      this.readyState = 1;
      this.onopen?.();
    }, 2 * world.roomMs);
  }
  send(data: string | ArrayBuffer | Uint8Array): void {
    const copy = typeof data === 'string' ? data : ArrayBuffer.isView(data) ? new Uint8Array(data).buffer : data.slice(0);
    this.world.sent.push({ name: this.name, data: copy });
    this.world.timers.set(() => {
      if (!this.sock || this.sock.closed || this.closing) return;
      this.world.sync();
      this.world.hub.room.message(this.sock, copy);
      this.world.hub.sync();
      this.world.flush();
    }, this.world.roomMs);
  }
  deliver(data: unknown): void { if (this.readyState === 1) this.onmessage?.({ data }); }
  shut(code: number, reason: string): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closing = true;
    const sock = this.sock;
    if (sock) this.world.timers.set(() => { this.world.sync(); this.world.hub.drop(sock); this.world.flush(); }, this.world.roomMs);
  }
  /** The network between this player and the room breaks: the client hears a close, the room too. */
  cut(): void {
    const sock = this.sock;
    this.shut(1006, '');
    if (sock) { this.world.sync(); this.world.hub.drop(sock); this.world.flush(); }
  }
}

export interface Client {
  conn: RoomConnection & { mesh: LinkMesh | null };
  messages: ServerMessage[];
  cars: CarStateRecord[];
  heads: { playerId: number; yaw: number; pitch: number }[];
  crashes: DirectCrash[];
  bumps: { from: number; bump: BumpMessage }[];
  /** Two Drivers: `at`, this world's time; `direct`, over the link. */
  pedals: (PedalFrame & { direct: boolean; at: number })[];
  taps: number;
}

export function client(w: RoomWorld, name: string, links = true): Client {
  const c: Client = { conn: null as never, messages: [], cars: [], heads: [], crashes: [], bumps: [], pedals: [], taps: 0 };
  c.conn = createMeshConnection({
    url: 'ws://room', localNow: () => w.timers.now, timers: w.timers, WebSocketImpl: w.socketImpl(name),
    createPeer: links ? w.rtc.create : null,
    hello: { t: 'hello', v: PROTOCOL_VERSION, nickname: name, clientId: `cid-${name}`, build: 'b1' },
    events: {
      onMessage: (m) => c.messages.push(m),
      onCarState: (r) => c.cars.push({ ...r }),
      onHeadState: (r) => c.heads.push({ ...r }),
      onStateChange: () => {},
      onFatal: () => {},
      correctionM: () => 0.42,
      onDirectCrash: (d) => c.crashes.push(d),
      onBump: (from, bump) => c.bumps.push({ from, bump }),
      onPedals: (p, direct) => c.pedals.push({ ...p, direct, at: w.timers.now }),
      onTap: () => { c.taps++; },
    },
  }) as Client['conn'];
  c.conn.connect();
  return c;
}
