// The connection the game uses (P5): the room's WebSocket (connection.ts) plus direct links to the other players'
// pages (links.ts), behind the one RoomConnection interface. The room stays the judge of everything and the way
// round for pairs that cannot connect directly. Where there is no WebRTC at all, this is the room connection alone.
import type { CarStateRecord, ConnectionState, HeadStateRecord, LinkInfo, RoomConnection, RoomConnectionOptions, SessionClock } from './contracts';
import { createRoomConnection } from './connection';
import { linkLine, routeStats, type LinkRow } from './linkReport';
import { ICE_SERVERS, LinkMesh } from './links';
import { MAX_PLAYERS, type ClientMessage, type PlayerInfo, type RoomSnapshot, type ServerMessage } from './protocol';

/** A pair without a direct link measures its round trip through the room this often. */
const ECHO_EVERY_MS = 10_000;
/** An echo is given up after this long. */
const ECHO_LOST_MS = 15_000;
/** Echoes of one player are answered at most this often (they use up our allowance of introductions). */
const ECHO_ANSWER_GAP_MS = 2000;
/** The console line: this long after the last change (every first try finished), and then this often. */
const REPORT_AFTER_MS = 2500;
const REPORT_EVERY_MS = 60_000;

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
  private readonly localNow: () => number;
  // Round trips through the room, per slot: number and time of the last echo sent (NaN: answered), the result.
  private echoNo = 0;
  private readonly echoId = new Float64Array(MAX_PLAYERS);
  private readonly echoAt = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly echoDue = new Float64Array(MAX_PLAYERS);
  private readonly echoRtt = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly echoAnswered = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  /** The link ids the numbers above belong to. */
  private readonly echoLink = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private reportDue = Number.POSITIVE_INFINITY;
  /** Who was here at the last snapshot (their pages, connected or not). */
  private roster = '';

  constructor(opts: RoomConnectionOptions) {
    const ev = opts.events;
    this.localNow = opts.localNow;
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
      events: { onState: () => {}, onText: () => {}, onChange: () => this.reportSoon(), onBeat: () => this.beat() },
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
      if (msg.d.k === 'echo' || msg.d.k === 'back') this.echo(msg.from, msg.link, msg.d.k, msg.d.n);
      else this.mesh?.onSignal(msg.from, msg.link, msg.d);
      return;
    }
    if (msg.t === 'welcome' || msg.t === 'room') {
      this.mesh?.update(this.room_.you, msg.room.players);
      const roster = msg.room.players.map((p) => `${p.id}:${p.link}:${p.connected}`).join();
      if (roster !== this.roster) this.reportSoon();
      this.roster = roster;
    }
    next(msg);
  }

  // ------------------------------------------------------------- how each player is reached

  private player(slot: number): PlayerInfo | null {
    const players = this.room_.room?.players;
    if (players) for (let i = 0; i < players.length; i++) if (players[i].id === slot) return players[i];
    return null;
  }

  linkInfo(slot: number): LinkInfo | null {
    const p = this.player(slot);
    if (!p || slot === this.room_.you) return null;
    if (!p.connected) return { path: 'offline', delayMs: Number.NaN };
    const phase = this.mesh?.phase(slot) ?? null;
    if (phase === 'open') return { path: 'direct', delayMs: this.mesh!.rttMs(slot) / 2 };
    if ((phase === 'idle' || phase === 'connecting') && this.mesh!.failures(slot) === 0) return { path: 'connecting', delayMs: Number.NaN };
    return { path: 'relayed', delayMs: this.echoLink[slot] === p.link ? this.echoRtt[slot] / 2 : Number.NaN };
  }

  private beat(): void {
    const now = this.localNow();
    if (this.room_.state === 'open') {
      for (let slot = 0; slot < MAX_PLAYERS; slot++) {
        const p = this.player(slot);
        if (!p || p.link === undefined || this.linkInfo(slot)?.path !== 'relayed') continue;
        if (this.echoLink[slot] !== p.link) {
          this.echoLink[slot] = p.link;
          this.echoRtt[slot] = this.echoAt[slot] = Number.NaN;
          this.echoDue[slot] = 0;
        }
        if (now < this.echoDue[slot]) continue;
        this.echoDue[slot] = now + (this.echoAt[slot] >= 0 ? ECHO_LOST_MS : ECHO_EVERY_MS);
        this.echoAt[slot] = now;
        this.echoId[slot] = ++this.echoNo;
        this.room_.sendControl({ t: 'signal', to: slot, link: p.link, d: { k: 'echo', n: this.echoNo } });
      }
    }
    if (now >= this.reportDue) void this.report();
  }

  private echo(from: number, link: number, k: 'echo' | 'back', n: number): void {
    const now = this.localNow();
    if (this.player(from)?.link !== link) return;
    if (k === 'back') {
      if (this.echoLink[from] !== link || this.echoId[from] !== n || !(this.echoAt[from] >= 0)) return;
      this.echoRtt[from] = now - this.echoAt[from];
      this.echoAt[from] = Number.NaN;
    } else if (now - this.echoAnswered[from] >= ECHO_ANSWER_GAP_MS) {
      this.echoAnswered[from] = now;
      this.room_.sendControl({ t: 'signal', to: from, link, d: { k: 'back', n } });
    }
  }

  private reportSoon(): void {
    this.reportDue = this.localNow() + REPORT_AFTER_MS;
  }

  /** One console line about every other player, with the browser's statistics. */
  private async report(): Promise<void> {
    const rows: LinkRow[] = [];
    this.reportDue = this.localNow() + REPORT_EVERY_MS;
    for (const p of this.room_.room?.players ?? []) {
      const info = this.linkInfo(p.id);
      if (!info || info.path === 'offline') continue;
      if (info.path === 'connecting') return this.reportSoon(); // not decided yet
      const pc = this.mesh?.connection(p.id) ?? null;
      rows.push({ name: p.nickname, info, stats: pc ? await routeStats(pc) : null, clockDiffMs: this.mesh?.clockDiffMs(p.id) ?? Number.NaN });
    }
    if (rows.length > 0) console.info(linkLine(rows));
  }
}

/** One room session with direct links to the other players (see RoomConnection in contracts.ts). */
export function createMeshConnection(opts: RoomConnectionOptions): RoomConnection {
  return new MeshConnection(opts);
}
