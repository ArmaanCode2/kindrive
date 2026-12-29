// The connection the game uses (P5): the room's WebSocket (connection.ts) plus direct links to the other players'
// pages (links.ts), behind the one RoomConnection interface. The room stays the judge of everything and the way
// round for pairs that cannot connect directly. Where there is no WebRTC at all, this is the room connection alone.
//
// Positions and heads:
// - Our own go to everybody we have an open link to, every time the game sends them, and to the room: every time
//   while anybody depends on its copies, else ROOM_GAP_MS apart (the room needs them for its own rules: silent
//   drivers, crash checks, distances, late joiners). At once, whatever the pace: a frame in which PAUSED or GHOST
//   changes, and the newest one before `crash` and `leaveCar`. A hidden tab's PAUSED frame also goes over the
//   reliable channel: nothing would repeat it.
// - Every message to the room costs the same, however long (P8). So positions wait and go together: for a second
//   while all is direct (ROOM_EVERY_MS; less with a slow way to the room), for two positions when somebody needs the copies and the day runs low (RELAY_THRIFT_MS). The head's direction rides along.
// - "Depends on its copies" is what the others say in their heartbeats: each of them tells us whether our frames
//   reach it directly right now. A player who does not say so, or has only just come, counts as depending. Whoever
//   stops hearing us says it through the room too (`deaf`): the link is what broke.
// - The room keeps copying everything to everyone (what it sends is free), so when a link dies the copies are on
//   their way already. Of a direct frame and its copy only the first counts (arrivals.ts).
// - Our own crash goes to the others directly too, once, as a text on the reliable channel ({"k":"crash", run, runMs,
//   state, after}). It is news for a second or so, until the room has judged it (see DirectCrash).
// - Where the cars can bump into each other, "your car touched mine" goes the same way ({"k":"bump", run, and bumpMessage.ts}),
//   to that one player only. The room never hears of it.
// - What the room would have filtered is filtered here: frames of another run, of somebody the room does not show
//   in a car, or with the wrong shape. Who sent a direct frame is known from the link, never from the frame.
import { blindCar, GUIDE_SEAT, TAPS, TAPS_A_SECOND, type Tap } from '../game/copilot';
import { ArrivalFilter } from './arrivals';
import { pickBump, type BumpMessage } from './bumpMessage';
import { decodeCarState, encodeCarState, newCarStateRecord } from './codec';
import type {
  CarStateRecord, ConnectionState, HeadStateRecord, LinkInfo, RoomConnection, RoomConnectionEvents, RoomConnectionOptions, SessionClock,
} from './contracts';
import { createRoomConnection } from './connection';
import { PEDALS_GAP_MS, PEDALS_HZ, PEDALS_ROOM_MS, type Pedals } from '../game/pedals';
import { DelayStats } from './delayStats';
import { decodeHeadState, encodeHeadState, newHeadStateRecord } from './headState';
import { LINK_CAR, LINK_CAR_AT, LINK_CAR_BYTES, LINK_HEAD, LINK_HEAD_AT, LINK_HEAD_BYTES, seqAfter } from './linkFrames';
import { linkLine, routeStats, runLine, type LinkRow } from './linkReport';
import { ICE_SERVERS, LinkMesh } from './links';
import { decodePedals, encodePedals, newPedalFrame, PEDALS_BYTES, PEDALS_TYPE, type PedalFrame } from './pedalFrames';
import {
  CAR_FLAG, CAR_STATE_BYTES, HEAD_STATE_BYTES, MAX_BUNDLE_BYTES, MAX_BUNDLE_CARS, MAX_PLAYERS, isBodyMotion, isCrashReport, pickBodyMotion, pickCrashReport, pickDid, type ClientMessage, type PlayerInfo, type RoomSnapshot, type RunInfo, type ServerMessage,
} from './protocol';

/** A pair without a direct link measures its round trip through the room this often. */
const ECHO_EVERY_MS = 10_000;
/** An echo is given up after this long. */
const ECHO_LOST_MS = 15_000;
/** Echoes of one player are answered at most this often (they use up our allowance of introductions). */
const ECHO_ANSWER_GAP_MS = 2000;
/** The console line: this long after the last change (every first try finished), and then this often. */
const REPORT_AFTER_MS = 2500;
const REPORT_EVERY_MS = 60_000;

/** Our positions to the room while nobody depends on its copies: 5 a second (frames come every 50 ms), in one message. */
export const ROOM_GAP_MS = 200;
export const ROOM_EVERY_MS = 1000;
/**
 * The same for somebody with a slow way to the room (a round trip over SLOW_ROOM_MS). Should a direct link break, the
 * friends draw our car from the room's copies until we send faster; what the way takes and what waiting takes add up,
 * and after about a second and a half the car would fall behind and then jump.
 */
export const ROOM_EVERY_SLOW_MS = 400;
export const SLOW_ROOM_MS = 300;
/**
 * A message to the room while somebody depends on its copies: every position at once, and in pairs when the day's free
 * requests run low. (Pairs all the time cost half, but bots with a bad connection saw cars twice as far from their place.)
 */
export const RELAY_EVERY_MS = 50;
export const RELAY_THRIFT_MS = 100;
/** The room's copies are never taken for older than this. */
const RELAY_AGE_MAX_MS = 2500;
/** Somebody whose own car has sent no position for this long (a passenger) sends the head by itself. */
const NO_CAR_MS = 300;
/** A heartbeat saying "I hear you directly" counts this long (they come twice a second, from a hidden tab once). */
export const HEARS_FRESH_MS = 1300;
/** A driver's frames count as reaching us directly while the last one is no older than this. */
export const DIRECT_FRESH_MS = 700;
/** Somebody who sends no frames (not driving) is heard directly while anything came over the link this recently. */
const LINK_FRESH_MS = 2500;
/** Heads repeat every 2 s when still: the room's copies of a head are old news while direct ones come. */
const HEAD_FRESH_MS = 2500;
const ROOM_AT_ONCE = CAR_FLAG.PAUSED | CAR_FLAG.GHOST;
/** A crash told directly must have happened near where we last saw that car, about as fast, and about now (the room checks alike). */
const CRASH_NEAR_M = 30;
const CRASH_SPEED_MARGIN = 25;
/** After the impact it may also move as fast as what hit it (traffic, m/s), and spin no faster than this (rad/s). */
const TRAFFIC_TOP_SPEED = 40;
const CRASH_SPIN_MAX = 15;
/** The car's speed that counts for this: its highest over about the last half second (hitting something slows it). */
const TOP_SPEED_MS = 500;
const CRASH_AHEAD_MS = 2000;
const CRASH_LATE_MS = 10_000;
/**
 * A touch told by a friend is news for less than a second, and hardly from the future. So many a second count from one
 * friend: two cars that rub touch a few times a second, and each message can push our car a little (bumpCars.ts).
 */
const BUMP_AHEAD_MS = 250;
const BUMP_LATE_MS = 1000;
export const BUMPS_A_SECOND = 4;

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
  private readonly ev: RoomConnectionEvents;
  // ---- our own frames
  private readonly carBuffer = new ArrayBuffer(LINK_CAR_BYTES);
  private readonly carHeader = new DataView(this.carBuffer, 0, LINK_CAR_AT);
  private readonly carBody = new DataView(this.carBuffer, LINK_CAR_AT, CAR_STATE_BYTES);
  private readonly headBuffer = new ArrayBuffer(LINK_HEAD_BYTES);
  private readonly headHeader = new DataView(this.headBuffer, 0, LINK_HEAD_AT);
  private readonly headBody = new DataView(this.headBuffer, LINK_HEAD_AT, HEAD_STATE_BYTES);
  private carSeq = 0;
  private headSeq = 0;
  /** The message to the room being filled: `packed` positions, the newest of them from `packedAt`, and maybe a head. */
  private readonly pack = new Uint8Array(MAX_BUNDLE_BYTES);
  private readonly packCars = Array.from({ length: MAX_BUNDLE_CARS }, (_, i) => new DataView(this.pack.buffer, i * CAR_STATE_BYTES, CAR_STATE_BYTES));
  /** The first so many bytes of it, for every length it can have: [positions][head or not]. */
  private readonly packs = Array.from({ length: MAX_BUNDLE_CARS + 1 }, (_, n) => [0, HEAD_STATE_BYTES].map((head) => new Uint8Array(this.pack.buffer, 0, n * CAR_STATE_BYTES + head)));
  private readonly packHead = new Uint8Array(HEAD_STATE_BYTES);
  private readonly packHeadView = new DataView(this.packHead.buffer);
  private packed = 0;
  private hasHead = false;
  private packedAt = Number.NEGATIVE_INFINITY;
  /** When a message last went to the room, the PAUSED and GHOST flags it had, and the newest position held back since. */
  private roomAt = Number.NEGATIVE_INFINITY;
  private roomFlags = 0;
  private readonly held = newCarStateRecord();
  private hasHeld = false;
  /** Our car crashed in this run, in this life of it: its frames no longer go to the others directly until it has another one. */
  private crashedRun = -1;
  private crashedLife = -1;
  // ---- theirs
  private readonly arrivals = new ArrivalFilter();
  private readonly delays = new DelayStats();
  private readonly rec = newCarStateRecord();
  private readonly headRec = newHeadStateRecord();
  /** Per slot: local time of the last direct position and head, the last head's sequence number, the page they belong to. */
  private readonly directCarAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly directHeadAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
  private readonly directHeadSeq = new Int32Array(MAX_PLAYERS);
  private readonly page = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  /** Per slot: what we last told them about hearing them. */
  private readonly toldHears = new Uint8Array(MAX_PLAYERS);
  private runId = -1;
  /** Per slot: where that car was last (world coordinates; NaN: no position this run), how fast, and up to which life its crash was told directly. */
  private readonly lastX = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly lastY = new Float64Array(MAX_PLAYERS);
  private readonly topSpeed = new Float64Array(MAX_PLAYERS);
  private readonly topSpeedAt = new Float64Array(MAX_PLAYERS);
  /** Per slot: how old the room's copies of a position get before newer ones come, ms (0: none yet). */
  private readonly relayAge = new Float64Array(MAX_PLAYERS);
  /** Per slot: run time of the room's latest copy. */
  private readonly relayRun = new Float64Array(MAX_PLAYERS);
  private readonly lastZ = new Float64Array(MAX_PLAYERS).fill(Number.NaN);
  private readonly crashTold = new Int32Array(MAX_PLAYERS);
  // Two Drivers: our pedals on their way to whoever steers. What went over the link last, and when; and when through the room.
  private readonly pedalBytes = new Uint8Array(PEDALS_BYTES);
  private readonly pedalView = new DataView(this.pedalBytes.buffer);
  private readonly pedalSent: Pedals = { throttle: 0, brake: 0, handbrake: false };
  private pedalSeq = 0;
  private pedalsAt = Number.NEGATIVE_INFINITY;
  private pedalsRoomAt = Number.NEGATIVE_INFINITY;
  /** And theirs, as they come over the link. */
  private readonly pedalRec = newPedalFrame();
  /** Per slot: touches told in the second that began at `bumpsAt`. */
  /** When our guide last tapped our shoulder. */
  private tappedAt = Number.NEGATIVE_INFINITY;
  private readonly bumps = new Uint16Array(MAX_PLAYERS);
  private readonly bumpsAt = new Float64Array(MAX_PLAYERS).fill(Number.NEGATIVE_INFINITY);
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
    this.ev = ev;
    const createPeer = opts.createPeer === undefined ? browserPeers() : opts.createPeer;
    this.room_ = createRoomConnection({
      ...opts,
      hello: createPeer ? { ...opts.hello, link: newLinkId() } : opts.hello,
      events: {
        onMessage: (msg) => this.fromRoom(msg, ev.onMessage),
        onCarState: (rec) => this.roomCar(rec),
        onHeadState: (rec) => this.roomHead(rec),
        onPedals: (p) => this.pedals(p, false), // (the room has looked whose they are)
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
      hears: (slot) => this.hears(slot),
      events: { onState: (slot, view) => this.linkFrame(slot, view), onText: (slot, text) => this.linkText(slot, text), onChange: () => this.reportSoon(), onBeat: () => this.beat() },
    });
  }

  get state(): ConnectionState { return this.room_.state; }
  get clock(): SessionClock { return this.room_.clock; }
  get room(): RoomSnapshot | null { return this.room_.room; }
  get you(): number { return this.room_.you; }

  connect(): void { this.room_.connect(); }

  close(): void {
    this.packHeld();
    this.toRoom(this.localNow()); // how far we came counts to the last metre
    this.mesh?.close();
    this.room_.close();
  }

  pingEvery(ms: number): void { this.room_.pingEvery?.(ms); }

  sendControl(msg: Exclude<ClientMessage, { t: 'hello' } | { t: 'ping' }>): void {
    if (msg.t === 'crash' || msg.t === 'leaveCar' || msg.t === 'claim' || msg.t === 'finish' || msg.t === 'touch' || msg.t === 'catchUp' || msg.t === 'spikes' || msg.t === 'hit') {
      // The room takes the distance from our last frame, and checks a crash, a car we hit and a finish against it.
      this.packHeld();
      this.toRoom(this.localNow());
      const life = msg.t === 'crash' ? msg.life ?? 0 : 0;
      if (msg.t === 'crash' && this.running && (this.crashedRun !== this.runId || this.crashedLife < life)) {
        this.crashedRun = this.runId;
        this.crashedLife = life; // (the game repeats it to the room until the room has us out)
        const text = JSON.stringify({ k: 'crash', run: this.runId, runMs: msg.runMs, state: msg.state, after: msg.after, life: msg.life, did: msg.did });
        for (let slot = 0; slot < MAX_PLAYERS; slot++) this.mesh?.sendText(slot, text);
      }
    }
    this.room_.sendControl(msg);
  }

  sendBump(bump: Readonly<BumpMessage>): void {
    if (this.running) this.mesh?.sendText(bump.car, JSON.stringify({ k: 'bump', run: this.runId, ...bump }));
  }

  sendTap(car: number, way: Tap): boolean {
    return this.running && this.mesh?.phase(car) === 'open' && this.mesh.sendText(car, JSON.stringify({ k: 'tap', run: this.runId, way }));
  }

  sendPedals(car: number, p: Readonly<Pedals>, atOnce = false): void {
    if (!this.running) return;
    const now = this.localNow(), mesh = this.mesh, was = this.pedalSent, gap = now - this.pedalsAt;
    const changed = p.throttle !== was.throttle || p.brake !== was.brake || p.handbrake !== was.handbrake;
    // (A little early is on time, as pictures come when they like.)
    const link = atOnce || gap >= (changed ? PEDALS_GAP_MS : 1000 / PEDALS_HZ - 5);
    // A link that stands but does not get through is none: they say in their heartbeats whether they hear us.
    const heard = mesh !== null && now - mesh.hearsUsAt(car) <= HEARS_FRESH_MS;
    const room = !heard && (atOnce || now - this.pedalsRoomAt >= PEDALS_ROOM_MS - 5);
    if (!link && !room) return;
    this.pedalSeq = (this.pedalSeq + 1) & 0xffff;
    encodePedals(this.pedalSeq, this.runId, p, this.pedalView);
    if (link) {
      mesh?.sendState(car, this.pedalView.buffer as ArrayBuffer);
      this.pedalsAt = now;
      was.throttle = p.throttle;
      was.brake = p.brake;
      was.handbrake = p.handbrake;
    }
    if (room) {
      this.room_.sendFrames!(this.pedalBytes);
      this.pedalsRoomAt = now;
    }
  }

  sendCarState(rec: CarStateRecord): void {
    const now = this.localNow();
    const atOnce = ((rec.flags ^ this.roomFlags) & ROOM_AT_ONCE) !== 0;
    this.toLinks(rec, atOnce && (rec.flags & CAR_FLAG.PAUSED) !== 0);
    const direct = this.everybodyHears(now);
    if (direct) this.hasHead = false; // nobody needs the room's copy of it any more
    // (a little early is on time: frames come every 50 ms, give or take)
    if (atOnce || !direct || now - this.packedAt >= ROOM_GAP_MS - 10) this.packCar(rec, now);
    else {
      Object.assign(this.held, rec);
      this.hasHeld = true;
    }
    // Whoever needs the room's copies gets every position as it comes: at 30 fps they come 33 and 67 ms apart, and one that waited would be late.
    if (atOnce || this.packed === MAX_BUNDLE_CARS || (!direct && !this.room_.room?.thrift) || now - this.roomAt >= this.pace(direct) - 10) {
      this.packHeld(); // the newest there is
      this.toRoom(now);
    }
  }

  flush(): void {
    this.packHeld();
    this.toRoom(this.localNow());
  }

  /** How long a message to the room is filled. */
  private pace(direct: boolean): number {
    if (direct) return this.room_.clock.rttMs > SLOW_ROOM_MS ? ROOM_EVERY_SLOW_MS : ROOM_EVERY_MS;
    return this.room_.room?.thrift ? RELAY_THRIFT_MS : RELAY_EVERY_MS;
  }

  sendHeadState(rec: HeadStateRecord): void {
    if (this.mesh && this.running) {
      const h = this.headHeader;
      this.headSeq = (this.headSeq + 1) & 0xffff;
      h.setUint8(0, LINK_HEAD);
      h.setUint16(2, this.headSeq, true);
      encodeHeadState(rec, this.headBody);
      for (let slot = 0; slot < MAX_PLAYERS; slot++) this.mesh.sendState(slot, this.headBuffer);
    }
    const now = this.localNow();
    if (this.everybodyHears(now)) { this.hasHead = false; return; }
    encodeHeadState(rec, this.packHeadView);
    this.hasHead = true;
    if (now - this.packedAt > NO_CAR_MS && now - this.roomAt >= this.pace(false) - 10) this.toRoom(now);
  }

  private packCar(rec: CarStateRecord, now: number): void {
    if (this.packed === MAX_BUNDLE_CARS) this.toRoom(now); // (full: the older ones go first)
    this.hasHeld = false;
    this.packedAt = now;
    this.roomFlags = rec.flags; // (also with the room away: the links go on, and only a change goes the sure way)
    encodeCarState(rec, this.packCars[this.packed++]);
  }

  /** The newest position goes along even if its turn had not come. */
  private packHeld(): void {
    if (this.hasHeld) this.packCar(this.held, this.localNow());
  }

  /** What is waiting goes to the room as one message. While the room is away it is dropped. */
  private toRoom(now: number): void {
    const n = this.packed, head = this.hasHead;
    this.packed = 0;
    this.hasHead = false;
    if ((n === 0 && !head) || this.room_.state !== 'open') return;
    this.roomAt = now;
    if (head) this.pack.set(this.packHead, n * CAR_STATE_BYTES);
    this.room_.sendFrames!(this.packs[n][head ? 1 : 0]);
  }

  private toLinks(rec: CarStateRecord, sure: boolean): void {
    const mesh = this.mesh;
    if (!mesh || !this.running || (this.crashedRun === this.runId && (this.player(this.room_.you)?.back?.life ?? 0) <= this.crashedLife)) return;
    const h = this.carHeader;
    this.carSeq = (this.carSeq + 1) & 0xffff;
    h.setUint8(0, LINK_CAR);
    h.setUint16(2, this.carSeq, true);
    h.setUint16(4, this.runId & 0xffff, true);
    encodeCarState(rec, this.carBody);
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      mesh.sendState(slot, this.carBuffer);
      if (sure) mesh.sendSure(slot, this.carBuffer);
    }
  }

  /** Whether nobody in the room depends on its copies of our frames. */
  private everybodyHears(now: number): boolean {
    const players = this.room_.room?.players;
    if (!players) return false;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.connected && p.id !== this.room_.you && (!this.mesh || now - this.mesh.hearsUsAt(p.id) > HEARS_FRESH_MS)) return false;
    }
    return true;
  }

  // ------------------------------------------------------------- other players' frames

  private get running(): boolean {
    return this.runId >= 0;
  }

  /** Whether `slot`'s frames reach us directly right now (we tell them; see everybodyHears). */
  private hears(slot: number): boolean {
    const now = this.localNow();
    const driving = this.running && this.player(slot)?.status === 'driving';
    return driving ? now - this.directCarAt[slot] <= DIRECT_FRESH_MS : now - this.mesh!.heardAt(slot) <= LINK_FRESH_MS;
  }

  /** Tell `slot` at once when that has changed, not at the next heartbeat. */
  private tellHears(slot: number): void {
    const h = this.hears(slot) ? 1 : 0;
    if (h === this.toldHears[slot]) return;
    if (h === 0 && this.room_.state !== 'open') return; // said when the room is back (the heartbeats say it too, if they arrive)
    this.toldHears[slot] = h;
    this.mesh!.heartbeat(slot);
    const link = this.player(slot)?.link;
    if (h === 0 && link !== undefined) this.room_.sendControl({ t: 'signal', to: slot, link, d: { k: 'deaf', n: 0 } });
  }

  /** A binary frame over a link, from the player in `slot`. */
  private linkFrame(slot: number, view: DataView): void {
    const type = view.getUint8(0);
    const p = this.player(slot);
    const run = this.room_.room?.run;
    if (!p || !run || !this.running) return;
    const now = this.localNow();
    if (type === LINK_CAR) {
      if (view.byteLength !== LINK_CAR_BYTES || view.getUint16(4, true) !== (run.runId & 0xffff)) return;
      if (p.status !== 'driving' && p.status !== 'paused') return;
      const rec = this.rec;
      if (!decodeCarState(view, rec, LINK_CAR_AT)) return;
      rec.playerId = slot;
      this.delays.seq(slot, view.getUint16(2, true));
      this.directCarAt[slot] = now;
      this.tellHears(slot);
      this.arrived(rec, run, now, true);
    } else if (type === LINK_HEAD) {
      if (view.byteLength !== LINK_HEAD_BYTES) return;
      if (p.status !== 'driving' && p.status !== 'paused' && p.status !== 'riding') return;
      const seq = view.getUint16(2, true);
      if (now - this.directHeadAt[slot] < HEAD_FRESH_MS && !seqAfter(seq, this.directHeadSeq[slot])) return; // overtaken
      if (!decodeHeadState(view, this.headRec, LINK_HEAD_AT)) return;
      this.headRec.playerId = slot;
      this.directHeadAt[slot] = now;
      this.directHeadSeq[slot] = seq;
      this.ev.onHeadState(this.headRec);
    } else if (type === PEDALS_TYPE) {
      // Only whoever sits in the front seat of our own car has them.
      if (p.status !== 'riding' || p.seat?.car !== this.room_.you || p.seat.seat !== GUIDE_SEAT || !decodePedals(view, this.pedalRec)) return;
      this.pedals(this.pedalRec, true);
    }
  }

  /** Pedals for our car, if there is somebody else to press them in this run. */
  private pedals(p: PedalFrame, direct: boolean): void {
    const room = this.room_.room, run = room?.run, you = this.room_.you;
    if (!this.running || !run || p.run !== (run.runId & 0xffff)) return;
    const team = blindCar(room!.play?.duo, you);
    if (team !== null && !team.alone) this.ev.onPedals?.(p, direct);
  }

  bothDirect(slot: number): boolean {
    const mesh = this.mesh;
    return mesh !== null && mesh.phase(slot) === 'open' && this.hears(slot) && this.localNow() - mesh.hearsUsAt(slot) <= LINK_FRESH_MS;
  }

  /** A text over a link, from the player in `slot`: their crash, that their car touched ours, or a tap on our shoulder. */
  private linkText(slot: number, text: string): void {
    const run = this.room_.room?.run;
    const p = this.player(slot);
    if (!run || !this.running || !p || (p.status !== 'driving' && p.status !== 'paused' && p.status !== 'riding')) return;
    let v: Record<string, unknown>;
    try {
      v = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof v !== 'object' || v === null || v.run !== run.runId) return;
    if (p.status === 'riding') { // (only the front seat can: nobody else uses up the guide's taps; and only in Co-pilot)
      if (this.room_.room?.play?.blind === undefined) return;
      const way = v.k === 'tap' ? TAPS.find((x) => x === v.way) : undefined, now = this.localNow();
      if (way === undefined || p.seat?.car !== this.room_.you || p.seat.seat !== GUIDE_SEAT || now - this.tappedAt < 1000 / TAPS_A_SECOND / 2) return;
      this.tappedAt = now;
      return this.ev.onTap?.(slot, way);
    }
    if (v.k === 'bump') return this.bumped(slot, run, v);
    // (Of the life the room has that car in: another one is over, or a made-up one.)
    const life = p.back?.life ?? 0;
    if (v.k !== 'crash' || (v.life ?? 0) !== life || this.crashTold[slot] > life) return;
    const { runMs, state, after } = v, did = v.did === undefined || this.room_.room?.play?.duo === undefined ? undefined : pickDid(v.did);
    if (typeof runMs !== 'number' || !Number.isInteger(runMs) || runMs < 0 || !isCrashReport(state)) return;
    if ((after !== undefined && !isBodyMotion(after)) || did === null) return;
    const present = this.clock.now() - run.t0;
    if (!this.clock.synced || runMs > present + CRASH_AHEAD_MS || runMs < present - CRASH_LATE_MS) return;
    if (!(Math.hypot(state.px - this.lastX[slot], state.pz - this.lastZ[slot]) <= CRASH_NEAR_M && Math.abs(state.py - this.lastY[slot]) <= CRASH_NEAR_M)) return;
    const top = this.topSpeed[slot];
    if (Math.hypot(state.vx, state.vy, state.vz) > top + CRASH_SPEED_MARGIN) return;
    if (after !== undefined && (Math.hypot(after.vx, after.vz) > Math.max(TRAFFIC_TOP_SPEED, top) + CRASH_SPEED_MARGIN
      || Math.abs(after.vy) > CRASH_SPEED_MARGIN || Math.abs(after.wy) > CRASH_SPIN_MAX)) return;
    this.crashTold[slot] = life + 1;
    this.ev.onDirectCrash?.({ car: slot, ...(life > 0 ? { life } : {}), runMs, state: pickCrashReport(state), ...(after === undefined ? {} : { after: pickBodyMotion(after) }), ...(did === undefined ? {} : { did }) });
  }

  /** The player in `slot` says that their car touched ours. */
  private bumped(slot: number, run: RunInfo, v: Record<string, unknown>): void {
    if (run.bumping !== true || !this.clock.synced) return;
    const bump = pickBump(v), now = this.localNow();
    if (!bump || bump.car !== this.room_.you) return;
    const age = this.clock.now() - run.t0 - bump.runMs;
    if (age < -BUMP_AHEAD_MS || age > BUMP_LATE_MS) return;
    if (now - this.bumpsAt[slot] >= 1000) {
      this.bumpsAt[slot] = now;
      this.bumps[slot] = 0;
    }
    if (this.bumps[slot] >= BUMPS_A_SECOND) return;
    this.bumps[slot]++;
    this.ev.onBump?.(slot, bump);
  }

  /** The room's copy of a position (or, right after a welcome, the last one it has of every car, ours included). */
  private roomCar(rec: CarStateRecord): void {
    const slot = rec.playerId;
    const run = this.room_.room?.run;
    // A page without a link id sends through the room only: its frames are in order as they come.
    if (slot === this.room_.you || !run || slot >= MAX_PLAYERS || this.player(slot)?.link === undefined) this.ev.onCarState(rec);
    else {
      // How old the copy before this one had become. (They come several at a time, so not just how old one is as it comes.)
      // A car that paused says nothing for a while: that is no wait for a message.
      const before = this.relayRun[slot], age = Math.min(RELAY_AGE_MAX_MS, this.clock.now() - run.t0 - before);
      if (this.clock.synced && before > 0 && rec.runMs > before && age >= 0) this.relayAge[slot] += (age - this.relayAge[slot]) * (age > this.relayAge[slot] ? 1 : 0.05);
      if ((rec.flags & CAR_FLAG.PAUSED) !== 0) this.relayRun[slot] = 0;
      else if (rec.runMs > before) this.relayRun[slot] = rec.runMs;
      this.arrived(rec, run, this.localNow(), false);
    }
  }

  private arrived(rec: CarStateRecord, run: RunInfo, now: number, direct: boolean): void {
    if (!this.arrivals.accept(rec.playerId, rec.tick, rec.runMs, rec.flags, now)) return;
    this.lastX[rec.playerId] = rec.px;
    this.lastY[rec.playerId] = rec.py;
    this.lastZ[rec.playerId] = rec.pz;
    const speed = Math.sqrt(rec.vx * rec.vx + rec.vy * rec.vy + rec.vz * rec.vz);
    if (speed >= this.topSpeed[rec.playerId] || now - this.topSpeedAt[rec.playerId] > TOP_SPEED_MS) {
      this.topSpeed[rec.playerId] = speed;
      this.topSpeedAt[rec.playerId] = now;
    }
    if (this.clock.synced && rec.runMs > 0) this.delays.add(rec.playerId, this.clock.now() - run.t0 - rec.runMs, direct);
    this.ev.onCarState(rec);
  }

  private roomHead(rec: HeadStateRecord): void {
    const slot = rec.playerId;
    if (slot < MAX_PLAYERS && this.localNow() - this.directHeadAt[slot] < HEAD_FRESH_MS) return;
    this.ev.onHeadState(rec);
  }

  /** A snapshot: a new run, or a new page in a slot, starts that stream over. */
  private follow(room: RoomSnapshot): void {
    const runId = room.phase === 'running' && room.run ? room.run.runId : -1;
    if (runId !== this.runId) {
      if (this.running) {
        const line = runLine(this.runId, room.players.map((p) => ({ slot: p.id, name: p.nickname })), this.delays, (slot) => this.ev.correctionM?.(slot) ?? Number.NaN);
        if (line) console.info(line);
      }
      this.runId = runId;
      this.arrivals.resetAll();
      this.lastX.fill(Number.NaN);
      this.topSpeed.fill(0);
      this.relayRun.fill(0);
      this.relayAge.fill(0);
      this.crashTold.fill(0);
      this.delays.reset();
      this.directCarAt.fill(Number.NEGATIVE_INFINITY);
      this.roomAt = this.packedAt = Number.NEGATIVE_INFINITY;
      this.hasHeld = this.hasHead = false;
      this.packed = 0;
    }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      let link = Number.NaN;
      for (let i = 0; i < room.players.length; i++) if (room.players[i].id === slot) link = room.players[i].link ?? Number.NaN;
      if (Object.is(link, this.page[slot])) continue;
      this.page[slot] = link;
      this.toldHears[slot] = 0;
      // Whoever has only just come takes the oldest position they get for the delay of the way: so no old ones, only the newest.
      if (link === link && slot !== this.room_.you) this.packed = 0;
      this.arrivals.reset(slot);
      this.lastX[slot] = Number.NaN;
      this.topSpeed[slot] = this.relayAge[slot] = this.relayRun[slot] = 0;
      this.directCarAt[slot] = this.directHeadAt[slot] = Number.NEGATIVE_INFINITY;
    }
  }

  private fromRoom(msg: ServerMessage, next: (msg: ServerMessage) => void): void {
    if (msg.t === 'signal') {
      if (msg.d.k === 'deaf') { if (this.player(msg.from)?.link === msg.link) this.mesh?.deaf(msg.from); }
      else if (msg.d.k === 'echo' || msg.d.k === 'back') this.echo(msg.from, msg.link, msg.d.k, msg.d.n);
      else this.mesh?.onSignal(msg.from, msg.link, msg.d);
      return;
    }
    if (msg.t === 'welcome' || msg.t === 'room') {
      this.follow(msg.room);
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

  relayAgeMs(slot: number): number {
    return this.relayAge[slot] ?? 0;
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
    for (let slot = 0; slot < MAX_PLAYERS; slot++) if (this.mesh!.phase(slot) === 'open') this.tellHears(slot);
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
