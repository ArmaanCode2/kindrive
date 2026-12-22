// The connection the game uses (P5): the room's WebSocket (connection.ts) plus direct links to the other players'
// pages (links.ts), behind the one RoomConnection interface. The room stays the judge of everything and the way
// round for pairs that cannot connect directly. Where there is no WebRTC at all, this is the room connection alone.
import type { CarStateRecord, ConnectionState, HeadStateRecord, RoomConnection, RoomConnectionOptions, SessionClock } from './contracts';
import { createRoomConnection } from './connection';
import { ICE_SERVERS, LinkMesh } from './links';
import type { ClientMessage, RoomSnapshot, ServerMessage } from './protocol';

const defaultTimers: NonNullable<RoomConnectionOptions['timers']> = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** The browser's own WebRTC, or null (Node, or a browser with it switched off). */
function browserPeers(): (() => RTCPeerConnection) | null {
  const Impl = (globalThis as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
  return typeof Impl === 'function' ? () => new Impl({ iceServers: ICE_SERVERS }) : null;
}

/** This page's link id for one session: random, so a reload or another player in our slot never has the same. */
function newLinkId(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

class MeshConnection implements RoomConnection {
  private readonly room_: RoomConnection;
  readonly mesh: LinkMesh | null;

  constructor(opts: RoomConnectionOptions) {
    const ev = opts.events;
    const createPeer = opts.createPeer === undefined ? browserPeers() : opts.createPeer;
    this.room_ = createRoomConnection({
      ...opts,
      hello: createPeer ? { ...opts.hello, link: newLinkId() } : opts.hello,
      events: {
        onMessage: (msg) => this.fromRoom(msg, ev.onMessage),
        onCarState: (rec) => ev.onCarState(rec),
        onHeadState: (rec) => ev.onHeadState(rec),
        onStateChange: (state) => {
          this.mesh?.setRoomOpen(state === 'open');
          if (state === 'closed') this.mesh?.close();
          ev.onStateChange(state);
        },
        onFatal: (code, message) => {
          this.mesh?.close();
          ev.onFatal(code, message);
        },
      },
    });
    this.mesh = createPeer && new LinkMesh({
      createPeer,
      localNow: opts.localNow,
      clock: this.room_.clock,
      timers: opts.timers ?? defaultTimers,
      sendSignal: (to, link, d) => this.room_.sendControl({ t: 'signal', to, link, d }),
      hears: () => false,
      events: { onState: () => {}, onText: () => {}, onChange: () => {} },
    });
  }

  get state(): ConnectionState { return this.room_.state; }
  get clock(): SessionClock { return this.room_.clock; }
  get room(): RoomSnapshot | null { return this.room_.room; }
  get you(): number { return this.room_.you; }

  connect(): void { this.room_.connect(); }

  close(): void {
    this.mesh?.close();
    this.room_.close();
  }

  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void { this.room_.sendControl(msg); }
  sendCarState(rec: CarStateRecord): void { this.room_.sendCarState(rec); }
  sendHeadState(rec: HeadStateRecord): void { this.room_.sendHeadState(rec); }

  private fromRoom(msg: ServerMessage, next: (msg: ServerMessage) => void): void {
    if (msg.t === 'signal') {
      this.mesh?.onSignal(msg.from, msg.link, msg.d);
      return;
    }
    if (msg.t === 'welcome' || msg.t === 'room') this.mesh?.update(this.room_.you, msg.room.players);
    next(msg);
  }
}

/** One room session with direct links to the other players (see RoomConnection in contracts.ts). */
export function createMeshConnection(opts: RoomConnectionOptions): RoomConnection {
  return new MeshConnection(opts);
}
