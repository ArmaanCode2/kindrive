// Direct links to the other players' pages (P5): one WebRTC connection per pair, introduced through the room.
//
// - Two channels, agreed in advance (negotiated ids, so both sides create them): `state` for positions and
//   heartbeats (unordered, never re-sent) and `events` for what must arrive (reliable, in order).
// - The lower slot always offers, so the two sides never offer at once. Every try is a fresh connection with the
//   next attempt number; answers and candidates of another attempt are ignored. A try that is not open after
//   ATTEMPT_TIMEOUT_MS (introductions through the room can take seconds each way), a closed channel, or a link
//   silent for LINK_SILENT_MS ends the try, and the offering side starts the next one after a growing pause.
// - A link belongs to a page (its link id in the player list), not to a slot: a reload or somebody else in the
//   slot replaces it, leaving the room closes it. It outlives a lost room connection.
// - Everything that arrives is another player's word: who sent it is known from the link alone, messages beyond
//   MAX_LINK_MESSAGES a second are dropped, and a page that floods is not connected to again.
//
// Heartbeats (every HEARTBEAT_MS) keep the round trip, the difference between the two session clocks, and whether
// the other side hears us directly. No address is ever logged or handed out.
//
// The RTCPeerConnection is made by the caller (the browser's, or werift's for the bots). Nothing here allocates per
// message sent.
import type { SessionClock } from './contracts';
import { HEARS_YOU, LINK_PING, LINK_PING_BYTES, LINK_PONG, LINK_PONG_BYTES } from './linkFrames';
import {
  MAX_PLAYERS, MAX_SIGNAL_BYTES, MAX_SIGNAL_CANDIDATES, type PlayerInfo, type SignalCandidate, type SignalData,
} from './protocol';

/** Free, no account: they only tell a browser its public address. Both are listed; one answer is enough. */
export const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
export const ATTEMPT_TIMEOUT_MS = 20_000;
export const HEARTBEAT_MS = 500;
/** Nothing at all heard for this long (heartbeats come twice a second, once from a hidden tab): the link is dead. */
export const LINK_SILENT_MS = 6000;
/** Pause before the next try, by how many failed in a row (the last one repeats). */
export const RETRY_PAUSES_MS = [500, 5000, 15_000, 30_000, 60_000];
/** Open this long: the next failure counts as the first again. */
const STABLE_MS = 15_000;
/** Candidates found within this long go into one message. */
export const CANDIDATE_BATCH_MS = 100;
/** Remote candidates kept for a connection that has no remote description yet. */
const MAX_CANDIDATES = 32;
/** 20 positions, 10 heads, 4 heartbeats and answers a second, with room for a burst after a stall. */
export const MAX_LINK_MESSAGES = 120;
/** More than this in one second is no accident: closed, and that page is not connected to again. */
export const FLOOD_MESSAGES = 2000;
/** No message of ours comes near this size: a bigger one closes the link for good too. */
const MAX_MESSAGE_BYTES = 2048;
/** So many `events` messages a second count apart from the positions: after a hang, those pile up in front of them. */
const SURE_MESSAGES = 10;
/** Tries with whoever is in a slot, their offers included: this many at once, then one per TRY_REFILL_MS. */
const TRY_BURST = 5;
const TRY_REFILL_MS = 5000;
/** Longest `events` text accepted. */
export const MAX_LINK_TEXT = 1024;
/** Positions are dropped rather than queued once this much waits in a channel. */
const MAX_BUFFERED = 16 * 1024;
/** Heartbeats remembered for matching answers; the best of them gives the round trip and the clock difference. */
const PINGS = 16;

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void };

export interface LinkEvents {
  /** A binary message that is not a heartbeat, from either channel. */
  onState(slot: number, view: DataView): void;
  /** A text on the reliable `events` channel. */
  onText(slot: number, text: string): void;
  /** The link to `slot` opened, closed, or started or stopped being tried. */
  onChange(slot: number): void;
  /** Every HEARTBEAT_MS while there is anybody to connect to. */
  onBeat?(): void;
}

export interface LinkOptions {
  createPeer: () => RTCPeerConnection;
  localNow: () => number;
  clock: SessionClock;
  timers: Timers;
  sendSignal: (to: number, link: number, d: SignalData) => void;
  /** Whether we get `slot`'s frames directly right now (told to them in every heartbeat). */
  hears: (slot: number) => boolean;
  events: LinkEvents;
}

/** idle: not connected (waiting for the next try, or for the other side's offer); blocked: it flooded us. */
export type LinkPhase = 'idle' | 'connecting' | 'open' | 'blocked';

/** One other page. */
class Peer {
  phase: LinkPhase = 'idle';
  /** Connected to the room, so introductions can reach it. */
  present = false;
  pc: RTCPeerConnection | null = null;
  state: RTCDataChannel | null = null;
  events: RTCDataChannel | null = null;
  /** Attempt number; and when this phase began. */
  n = 0;
  since = 0;
  retryAt = 0;
  failures = 0;
  remoteSet = false;
  /** Their answer is being applied: another one for this try is ignored. */
  answered = false;
  readonly waiting: SignalCandidate[] = [];
  /** Candidates of theirs taken in this try. */
  taken = 0;
  readonly found: SignalCandidate[] = [];
  batch: unknown = null;
  heardAt = Number.NEGATIVE_INFINITY;
  /** They said they hear us directly, and when. */
  hearsUsAt = Number.NEGATIVE_INFINITY;
  // Heartbeats: when each was sent (local, NaN: answered or never sent), and the results of the last PINGS.
  readonly sentAt = new Float64Array(PINGS).fill(Number.NaN);
  readonly rtts = new Float64Array(PINGS).fill(Number.NaN);
  readonly diffs = new Float64Array(PINGS).fill(Number.NaN);
  pingNo = 0;
  // Messages in the current second.
  winStart = Number.NEGATIVE_INFINITY;
  winCount = 0;
  winSure = 0;

  constructor(readonly slot: number, readonly link: number, readonly offers: boolean) {}
}

export class LinkMesh {
  private readonly peers: (Peer | null)[] = new Array<Peer | null>(MAX_PLAYERS).fill(null);
  private you = -1;
  private roomOpen = false;
  private closed = false;
  private timer: unknown = null;
  /** Number of our latest offer, to anybody: grows for the life of this page's link id, so a newer one is always higher. */
  private offers = 0;
  /** Per slot, whoever sits in it: tries left, and when that was worked out. */
  private readonly tries = new Float64Array(MAX_PLAYERS).fill(TRY_BURST);
  private readonly triesAt = new Float64Array(MAX_PLAYERS);
  private readonly pingView = new DataView(new ArrayBuffer(LINK_PING_BYTES));
  private readonly pongView = new DataView(new ArrayBuffer(LINK_PONG_BYTES));

  constructor(private readonly o: LinkOptions) {}

  // ------------------------------------------------------------- what the room says

  /** The player list (every snapshot). Starts, replaces and closes links to match it. */
  update(you: number, players: readonly PlayerInfo[]): void {
    if (this.closed) return;
    const moved = you !== this.you;
    this.you = you;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      let info: PlayerInfo | null = null;
      for (let i = 0; i < players.length; i++) if (players[i].id === slot) info = players[i];
      const link = slot === you ? undefined : info?.link;
      const old = this.peers[slot];
      if (old && (moved || old.link !== link)) {
        this.peers[slot] = null;
        this.drop(old);
        this.o.events.onChange(slot);
      }
      if (link === undefined || !info) continue;
      let p = this.peers[slot];
      if (!p) {
        p = this.peers[slot] = new Peer(slot, link, you < slot);
        p.since = this.o.localNow();
      }
      if (info.connected && !p.present) p.retryAt = Math.min(p.retryAt, this.o.localNow()); // back: try at once
      p.present = info.connected;
    }
    this.schedule();
    this.retry();
  }

  /** The room connection opened or was lost. Links stay; a try whose introductions may be lost starts over. */
  setRoomOpen(open: boolean): void {
    if (open === this.roomOpen || this.closed) return;
    this.roomOpen = open;
    if (!open) return;
    for (const p of this.peers) {
      if (!p || !p.offers || p.phase === 'open' || p.phase === 'blocked') continue;
      if (p.phase === 'connecting') this.drop(p);
      p.retryAt = 0;
    }
    this.retry();
  }

  onSignal(from: number, link: number, d: SignalData): void {
    const p = this.peers[from];
    if (this.closed || !p || p.link !== link || p.phase === 'blocked') return;
    if (d.k === 'offer') {
      if (!p.offers && d.n > p.n && dataOnly(d.sdp) && this.mayTry(from)) void this.answer(p, d.n, d.sdp);
    } else if (d.k === 'answer') {
      if (p.offers && d.n === p.n && p.phase === 'connecting' && !p.answered && dataOnly(d.sdp)) void this.accept(p, d.sdp);
    } else if (d.k === 'ice' && d.n === p.n && p.phase === 'connecting') {
      for (const c of d.c) {
        if (p.taken >= MAX_CANDIDATES) return;
        p.taken++;
        if (p.remoteSet) this.addCandidate(p, c);
        else p.waiting.push(c);
      }
    }
  }

  /** Leave: every link closes and nothing starts again. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.timer !== null) this.o.timers.clear(this.timer);
    this.timer = null;
    for (const p of this.peers) if (p) this.drop(p);
    this.peers.fill(null);
  }

  // ------------------------------------------------------------- using the links

  /** Send a frame to `slot`; false if there is no open link or it is backed up. */
  sendState(slot: number, frame: ArrayBuffer): boolean {
    const p = this.peers[slot];
    if (!p || p.phase !== 'open' || !p.state) return false;
    return this.send(p.state, frame);
  }

  /** Send a frame that must arrive (over the reliable channel). */
  sendSure(slot: number, frame: ArrayBuffer): boolean {
    const p = this.peers[slot];
    return !!p && p.phase === 'open' && p.events !== null && this.send(p.events, frame);
  }

  sendText(slot: number, text: string): boolean {
    const p = this.peers[slot];
    if (!p || p.phase !== 'open' || !p.events) return false;
    return this.send(p.events, text);
  }

  /** null: that player's page makes no direct connections (or nobody is there). */
  phase(slot: number): LinkPhase | null {
    return this.peers[slot]?.phase ?? null;
  }

  /** Tries that failed in a row (0 once the link has been stable). */
  failures(slot: number): number {
    return this.peers[slot]?.failures ?? 0;
  }

  /** Local time anything was last heard from `slot` over an open link. */
  heardAt(slot: number): number {
    const p = this.peers[slot];
    return p && p.phase === 'open' ? p.heardAt : Number.NEGATIVE_INFINITY;
  }

  /** Local time `slot` last said that it gets our frames directly. */
  hearsUsAt(slot: number): number {
    const p = this.peers[slot];
    return p && p.phase === 'open' ? p.hearsUsAt : Number.NEGATIVE_INFINITY;
  }

  /** They said through the room that our frames do not reach them directly any more. */
  deaf(slot: number): void {
    const p = this.peers[slot];
    if (p) p.hearsUsAt = Number.NEGATIVE_INFINITY;
  }

  /** Lowest round trip of the last heartbeats, ms (NaN: none yet). */
  rttMs(slot: number): number {
    const p = this.peers[slot];
    const i = p ? best(p) : -1;
    return p && i >= 0 ? p.rtts[i] : Number.NaN;
  }

  /** Their session clock minus ours, from that same heartbeat, ms (NaN: not known). */
  clockDiffMs(slot: number): number {
    const p = this.peers[slot];
    const i = p ? best(p) : -1;
    return p && i >= 0 ? p.diffs[i] : Number.NaN;
  }

  /** The connection to ask for statistics, or null while it is not open. */
  connection(slot: number): RTCPeerConnection | null {
    const p = this.peers[slot];
    return p && p.phase === 'open' ? p.pc : null;
  }

  // ------------------------------------------------------------- one try

  /**
   * Every try costs a connection and some of our introductions (the room limits those). So neither a flood of offers
   * nor somebody who keeps coming back as a new page may start as many as they like.
   */
  private mayTry(slot: number): boolean {
    const now = this.o.localNow();
    this.tries[slot] = Math.min(TRY_BURST, this.tries[slot] + (now - this.triesAt[slot]) / TRY_REFILL_MS);
    this.triesAt[slot] = now;
    if (this.tries[slot] < 1) return false;
    this.tries[slot]--;
    return true;
  }

  private async offer(p: Peer): Promise<void> {
    const pc = this.begin(p, ++this.offers);
    if (!pc) return;
    try {
      const d = await pc.createOffer();
      if (p.pc !== pc) return;
      await pc.setLocalDescription(d);
      if (p.pc !== pc) return;
      this.describe(p, pc, 'offer', d.sdp);
    } catch {
      this.fail(p, pc);
    }
  }

  private async answer(p: Peer, n: number, sdp: string): Promise<void> {
    const pc = this.begin(p, n);
    if (!pc) return;
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      if (p.pc !== pc) return;
      this.remoteReady(p);
      const d = await pc.createAnswer();
      if (p.pc !== pc) return;
      await pc.setLocalDescription(d);
      if (p.pc !== pc) return;
      this.describe(p, pc, 'answer', d.sdp);
    } catch {
      this.fail(p, pc);
    }
  }

  private async accept(p: Peer, sdp: string): Promise<void> {
    const pc = p.pc;
    if (!pc) return;
    p.answered = true;
    try {
      await pc.setRemoteDescription({ type: 'answer', sdp });
      if (p.pc === pc) this.remoteReady(p);
    } catch {
      this.fail(p, pc);
    }
  }

  /** Our description goes out first; candidates found meanwhile follow it. */
  private describe(p: Peer, pc: RTCPeerConnection, k: 'offer' | 'answer', made: string | undefined): void {
    const sdp = pc.localDescription?.sdp || made || '';
    if (sdp.length > MAX_SIGNAL_BYTES - 200) return this.fail(p, pc); // the room would drop it
    this.o.sendSignal(p.slot, p.link, { k, n: p.n, sdp });
    this.flushFound(p);
  }

  private begin(p: Peer, n: number): RTCPeerConnection | null {
    this.drop(p);
    p.n = n;
    p.phase = 'connecting';
    p.since = this.o.localNow();
    let pc: RTCPeerConnection;
    try {
      pc = this.o.createPeer();
      p.pc = pc;
      p.state = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0, negotiated: true, id: 0 });
      p.events = pc.createDataChannel('events', { negotiated: true, id: 1 });
    } catch {
      this.fail(p, p.pc);
      return null;
    }
    pc.onicecandidate = (e) => {
      const c = e.candidate;
      // TCP candidates only lead to servers; between two browsers they are dead weight.
      if (p.pc !== pc || !c || !c.candidate || / tcp /i.test(c.candidate)) return;
      p.found.push({ s: c.candidate, mid: c.sdpMid ?? null, line: c.sdpMLineIndex ?? null });
      if (p.batch === null) p.batch = this.o.timers.set(() => { p.batch = null; this.flushFound(p); }, CANDIDATE_BATCH_MS);
    };
    pc.onconnectionstatechange = () => {
      if (p.pc === pc && pc.connectionState === 'failed') this.fail(p, pc);
    };
    p.state.binaryType = p.events.binaryType = 'arraybuffer';
    for (const ch of [p.state, p.events]) {
      ch.onopen = () => { if (p.pc === pc) this.opened(p); };
      ch.onclose = () => { if (p.pc === pc) this.fail(p, pc); };
    }
    p.state.onmessage = (e) => { if (p.pc === pc) this.stateMessage(p, e.data); };
    p.events.onmessage = (e) => { if (p.pc === pc) this.eventsMessage(p, e.data); };
    this.o.events.onChange(p.slot);
    return pc;
  }

  private remoteReady(p: Peer): void {
    p.remoteSet = true;
    for (const c of p.waiting) this.addCandidate(p, c);
    p.waiting.length = 0;
  }

  private addCandidate(p: Peer, c: SignalCandidate): void {
    // One that this browser cannot use is no reason to give up on the others.
    try {
      p.pc?.addIceCandidate({ candidate: c.s, sdpMid: c.mid, sdpMLineIndex: c.line }).catch(() => {});
    } catch { /* the same, thrown at once */ }
  }

  private flushFound(p: Peer): void {
    // Not before our description went out: the other side would not know the attempt.
    if (p.phase !== 'connecting' && p.phase !== 'open') { p.found.length = 0; return; }
    if (!p.pc?.localDescription) return;
    while (p.found.length > 0) this.o.sendSignal(p.slot, p.link, { k: 'ice', n: p.n, c: p.found.splice(0, MAX_SIGNAL_CANDIDATES) });
  }

  private opened(p: Peer): void {
    if (p.phase !== 'connecting' || p.state?.readyState !== 'open' || p.events?.readyState !== 'open') return;
    p.phase = 'open';
    p.since = p.heardAt = this.o.localNow();
    this.ping(p);
    this.o.events.onChange(p.slot);
  }

  /** This try, or this link, is over. The offering side tries again after a pause. */
  private fail(p: Peer, pc: RTCPeerConnection | null): void {
    if (p.pc !== pc) return;
    const now = this.o.localNow();
    if (p.phase === 'open' && now - p.since >= STABLE_MS) p.failures = 0;
    this.drop(p);
    p.retryAt = now + RETRY_PAUSES_MS[Math.min(p.failures, RETRY_PAUSES_MS.length - 1)];
    p.failures++;
    this.o.events.onChange(p.slot);
  }

  /** Close whatever connection `p` has, and forget what belonged to it. */
  private drop(p: Peer): void {
    const { pc, state, events } = p;
    p.pc = p.state = p.events = null;
    p.phase = 'idle';
    p.remoteSet = p.answered = false;
    p.waiting.length = p.found.length = p.taken = 0;
    if (p.batch !== null) this.o.timers.clear(p.batch);
    p.batch = null;
    p.heardAt = p.hearsUsAt = Number.NEGATIVE_INFINITY;
    p.sentAt.fill(Number.NaN);
    p.rtts.fill(Number.NaN);
    p.diffs.fill(Number.NaN);
    for (const ch of [state, events]) if (ch) ch.onopen = ch.onclose = ch.onmessage = null;
    if (!pc) return;
    pc.onicecandidate = pc.onconnectionstatechange = null;
    try { pc.close(); } catch { /* gone either way */ }
  }

  // ------------------------------------------------------------- time

  private schedule(): void {
    if (this.timer === null && !this.closed) this.timer = this.o.timers.set(() => this.tick(), HEARTBEAT_MS);
  }

  private tick(): void {
    this.timer = null;
    const now = this.o.localNow();
    let any = false;
    for (const p of this.peers) {
      if (!p) continue;
      any = true;
      if (p.phase === 'connecting' && now - p.since >= ATTEMPT_TIMEOUT_MS) this.fail(p, p.pc);
      else if (p.phase === 'open' && now - p.heardAt >= LINK_SILENT_MS) this.fail(p, p.pc);
      else if (p.phase === 'open') this.ping(p);
      else if (p.phase === 'idle' && !p.offers && p.failures === 0 && now - p.since >= ATTEMPT_TIMEOUT_MS) {
        p.failures = 1; // their offer never came
        this.o.events.onChange(p.slot);
      }
    }
    this.retry();
    this.o.events.onBeat?.();
    if (any) this.schedule();
  }

  private retry(): void {
    if (!this.roomOpen || this.closed) return;
    const now = this.o.localNow();
    for (const p of this.peers) if (p && p.offers && p.present && p.phase === 'idle' && now >= p.retryAt && this.mayTry(p.slot)) void this.offer(p);
  }

  // ------------------------------------------------------------- messages

  private send(ch: RTCDataChannel, data: ArrayBuffer | string): boolean {
    if (ch.readyState !== 'open' || ch.bufferedAmount > MAX_BUFFERED) return false;
    try {
      ch.send(data as string);
      return true;
    } catch {
      return false; // closing: its close event follows
    }
  }

  /** Tell `slot` now, not at the next heartbeat, whether we hear them directly. */
  heartbeat(slot: number): void {
    const p = this.peers[slot];
    if (p && p.phase === 'open') this.ping(p);
  }

  private ping(p: Peer): void {
    const v = this.pingView;
    p.pingNo = (p.pingNo + 1) & 0xffff;
    v.setUint8(0, LINK_PING);
    v.setUint8(1, this.o.hears(p.slot) ? HEARS_YOU : 0);
    v.setUint16(2, p.pingNo, true);
    const i = p.pingNo % PINGS;
    p.sentAt[i] = this.o.localNow();
    p.rtts[i] = p.diffs[i] = Number.NaN;
    if (p.state) this.send(p.state, v.buffer as ArrayBuffer);
  }

  /** False beyond the message rate. Closes for good on a flood or a huge message. */
  private take(p: Peer, data: unknown, sure: boolean): boolean {
    const now = this.o.localNow();
    if (now - p.winStart >= 1000) {
      p.winStart = now;
      p.winCount = p.winSure = 0;
    }
    if (sure) p.winSure++;
    if (++p.winCount > FLOOD_MESSAGES || size(data) > MAX_MESSAGE_BYTES) {
      this.drop(p);
      p.phase = 'blocked';
      this.o.events.onChange(p.slot);
      return false;
    }
    if (p.winCount > MAX_LINK_MESSAGES && !(sure && p.winSure <= SURE_MESSAGES)) return false;
    p.heardAt = now;
    return true;
  }

  private stateMessage(p: Peer, data: unknown): void {
    if (!this.take(p, data, false)) return;
    const view = binary(data);
    if (!view || view.byteLength < 1) return;
    const type = view.getUint8(0);
    if (type === LINK_PING) {
      if (view.byteLength !== LINK_PING_BYTES) return;
      this.noteHears(p, view.getUint8(1));
      const v = this.pongView;
      v.setUint8(0, LINK_PONG);
      v.setUint8(1, this.o.hears(p.slot) ? HEARS_YOU : 0);
      v.setUint16(2, view.getUint16(2, true), true);
      v.setFloat64(4, this.o.clock.synced ? this.o.clock.now() : Number.NaN, true);
      if (p.state) this.send(p.state, v.buffer as ArrayBuffer);
    } else if (type === LINK_PONG) {
      if (view.byteLength !== LINK_PONG_BYTES) return;
      this.noteHears(p, view.getUint8(1));
      this.pong(p, view.getUint16(2, true), view.getFloat64(4, true));
    } else {
      this.o.events.onState(p.slot, view);
    }
  }

  private noteHears(p: Peer, flags: number): void {
    p.hearsUsAt = (flags & HEARS_YOU) !== 0 ? this.o.localNow() : Number.NEGATIVE_INFINITY;
  }

  private pong(p: Peer, no: number, theirClock: number): void {
    const i = no % PINGS;
    const now = this.o.localNow();
    const rtt = now - p.sentAt[i];
    if (((p.pingNo - no) & 0xffff) >= PINGS || !(rtt >= 0)) return; // never sent, or answered already
    p.sentAt[i] = Number.NaN;
    p.rtts[i] = rtt;
    // Their clock when they answered, against ours halfway through the round trip.
    p.diffs[i] = this.o.clock.synced ? theirClock - (this.o.clock.now() - rtt / 2) : Number.NaN;
  }

  private eventsMessage(p: Peer, data: unknown): void {
    if (!this.take(p, data, true)) return;
    if (typeof data !== 'string') {
      const view = binary(data);
      if (view && view.byteLength > 0) this.o.events.onState(p.slot, view);
    } else if (data.length <= MAX_LINK_TEXT) this.o.events.onText(p.slot, data);
  }
}

/** The heartbeat with the lowest round trip, or -1. */
function best(p: Peer): number {
  let b = -1;
  for (let i = 0; i < PINGS; i++) if (p.rtts[i] >= 0 && (b < 0 || p.rtts[i] < p.rtts[b])) b = i;
  return b;
}

/** One section, for data channels: nobody can make this browser set up audio or video. */
function dataOnly(sdp: string): boolean {
  const media = sdp.match(/^m=.*/gm);
  return media !== null && media.length === 1 && media[0].startsWith('m=application ');
}

function size(data: unknown): number {
  if (typeof data === 'string') return data.length;
  return data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? data.byteLength : 0;
}

function binary(data: unknown): DataView | null {
  if (data instanceof ArrayBuffer) return new DataView(data);
  if (ArrayBuffer.isView(data)) return new DataView(data.buffer, data.byteOffset, data.byteLength);
  return null;
}
