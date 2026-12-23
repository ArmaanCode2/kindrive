// The KinDrive room server on Cloudflare: a Worker (routing, room creation) and one Durable Object
// per room. The DO is a thin adapter around the pure room logic in ./room.ts: WebSocket Hibernation
// API for the sockets, SQLite-backed storage (synchronous KV) for the room state, per-socket identity
// in the socket attachment, and an alarm only for room.nextDeadline(). No timers: they would keep the
// object from hibernating. Every storage save and every setAlarm is a billed row write (Workers Free:
// 100,000 a day per account), so the room saves sparingly and the alarm only ever moves earlier
// (AlarmPlan); the per-frame path touches neither storage nor the attachment.
//
// One more object of the same class, named GATE_NAME (no room code looks like that), counts for all rooms together what
// they used of the day's free requests and says who is let in (gate.ts). It is not a class of its own, because a new one
// needs a migration, and a version before a migration cannot be brought back quickly.
//
// Only /api/* and /ws/* reach this Worker (assets.run_worker_first); everything else is the static
// single-page app from ./dist.
import { DurableObject } from 'cloudflare:workers';
import {
  API_CREATE_ROOM, API_STATUS, CLOSE_CODES, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_CODE_PATTERN, WS_PATH_PREFIX, type ErrorCode,
} from '../src/net/protocol';
import { dayOf, Gate, isDayOver, NO_PLAYERS, NO_ROOMS, OPEN, THRIFT, Usage, type GateState, type Level } from './gate';
import {
  AlarmPlan, RECONNECT_CLOSE_CODE, Room, type RestoredSocket, type RoomState, type RoomStorage, type RoomTransport,
} from './room';
import { Visitors } from './visitors';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
}

const STATE_KEY = 'room';
const CREATE_ATTEMPTS = 5;
const GATE_NAME = 'gate';
const GATE_KEY = 'gate';
/** The gate's level travels to the room in this header of the forwarded request; the Worker always writes it itself. */
const LEVEL_HEADER = 'x-kindrive-level';
/** A Worker asks the gate again after this long. */
const LEVEL_FRESH_MS = 60_000;

// ---------------------------------------------------------------- helpers

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

/** Generic error response: a fixed message, never an exception's text or stack. `code`: for the game's own words. */
function fail(status: number, error: string, headers?: Record<string, string>, code?: ErrorCode): Response {
  return json(status, code ? { error, code } : { error }, headers);
}

function logError(where: string, err: unknown): void {
  console.error(`${where}: ${err instanceof Error ? err.message : String(err)}`);
}

function randomU32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** A ROOM_CODE_LENGTH code from ROOM_CODE_ALPHABET; unbiased because 256 is a multiple of 32. */
export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  let code = '';
  for (let i = 0; i < bytes.length; i++) code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  return code;
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
}

const transport: RoomTransport<WebSocket> = {
  send(ws, data) {
    try {
      ws.send(data);
    } catch {
      // The socket is closing; its close event follows.
    }
  },
  close(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
  },
  setAttachment(ws, attachment) {
    ws.serializeAttachment(attachment);
  },
};

// ---------------------------------------------------------------- the room Durable Object

export class RoomDO extends DurableObject<Env> {
  private readonly room: Room<WebSocket>;
  private readonly alarms: AlarmPlan;
  /** The setAlarm call made during the current event, if any (awaited by the handler). */
  private alarmOp: Promise<void> | undefined;
  /** What this room used of the day, for the gate. */
  private readonly usage = new Usage();
  /** Set in the one object that is the gate. */
  private gate: Gate | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const kv = ctx.storage.kv;
    const storage: RoomStorage = {
      load: () => kv.get<RoomState>(STATE_KEY),
      save: (state) => kv.put(STATE_KEY, state),
      clear: () => {
        kv.delete(STATE_KEY);
      },
    };
    // After a hibernation wake: the sockets that are still open, with their identities.
    const restored: RestoredSocket<WebSocket>[] = [];
    for (const ws of ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      let attachment: unknown = null;
      try {
        attachment = ws.deserializeAttachment();
      } catch {
        // Unreadable attachment: the room asks this socket to reconnect.
      }
      restored.push({ sock: ws, attachment });
    }
    this.room = new Room<WebSocket>({ now: () => Date.now(), randomU32, transport, storage }, restored);
    this.alarms = new AlarmPlan((at) => {
      this.alarmOp = ctx.storage.setAlarm(at).catch((err: unknown) => {
        this.alarms.failed(at);
        logError('alarm', err);
      });
    });
    void ctx.blockConcurrencyWhile(async () => {
      this.alarms.restore(await ctx.storage.getAlarm());
    });
  }

  // ---- the gate (only in the object named GATE_NAME)

  private theGate(): Gate {
    const kv = this.ctx.storage.kv;
    return (this.gate ??= new Gate({ now: () => Date.now(), load: () => kv.get<GateState>(GATE_KEY), save: (s) => kv.put(GATE_KEY, s) }));
  }
  gateLevel(sent: number): Level { return this.theGate().level(sent); }
  gateCreate(sent: number): { level: Level; ok: boolean } { return this.theGate().create(sent); }
  gateReport(requests: number): Level { return this.theGate().report(requests); }

  // ---- a room

  /** Tell the gate what was used, now and then; it answers how the day stands. `last`: nobody is left here. */
  private settleUp(last = false): void {
    const used = this.usage.due(last);
    if (used === 0) return;
    const asked = dayOf(Date.now());
    this.ctx.waitUntil(this.env.ROOMS.get(this.env.ROOMS.idFromName(GATE_NAME)).gateReport(used).then((level) => {
      if (dayOf(Date.now()) !== asked) return undefined; // an answer about yesterday
      this.heed(level);
      return this.syncAlarm();
    }).catch((err: unknown) => logError('gate', err)));
  }

  private heed(level: Level): void {
    this.guard('day', () => this.room.setDay(level >= THRIFT, level >= NO_PLAYERS));
  }

  /** RPC from the Worker: creates the room. False if this code is taken. */
  async init(code: string): Promise<boolean> {
    let ok = false;
    this.guard('init', () => {
      ok = this.room.create(code);
    });
    await this.syncAlarm();
    return ok;
  }

  async fetch(request: Request): Promise<Response> {
    if (!isWebSocketUpgrade(request)) return fail(426, 'Expected a WebSocket upgrade.');
    this.heed(Number(request.headers.get(LEVEL_HEADER)) as Level); // (also when the day is open again)
    if (!this.room.canAccept()) return fail(503, 'Room busy.');
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    // An unknown room answers in-band (error NOT_FOUND, close 4004): browsers hide upgrade failures.
    this.guard('open', () => this.room.open(server));
    await this.syncAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void | Promise<void> {
    this.usage.message();
    this.guard('message', () => this.room.message(ws, message));
    this.settleUp();
    return this.syncAlarm();
  }

  webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): void | Promise<void> {
    this.guard('close', () => this.room.closed(ws));
    // Complete the closing handshake (a no-op where the runtime already replied).
    transport.close(ws, 1000, '');
    this.settleUp(this.ctx.getWebSockets().every((s) => s === ws || s.readyState !== WebSocket.OPEN));
    return this.syncAlarm();
  }

  webSocketError(ws: WebSocket, _error: unknown): void | Promise<void> {
    this.guard('error', () => this.room.closed(ws));
    return this.syncAlarm();
  }

  async alarm(): Promise<void> {
    this.usage.request();
    this.alarms.fired();
    this.guard('alarm', () => this.room.alarm());
    await this.syncAlarm();
  }

  private guard(where: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      logError(`room ${where}`, err);
    }
  }

  /**
   * After every event: an alarm only when the room's next deadline is earlier than the one scheduled
   * (never deleted or moved later; a stale alarm fires, finds nothing, and re-arms once).
   */
  private syncAlarm(): Promise<void> | undefined {
    this.alarmOp = undefined;
    this.alarms.sync(this.room.nextDeadline());
    return this.alarmOp;
  }
}

// ---------------------------------------------------------------- the Worker

// What this Worker remembers between requests (each data centre may run several of them, each on its own).
const visitors = new Visitors(() => Date.now());
const day: { level: Level; at: number } = { level: OPEN, at: Number.NEGATIVE_INFINITY };
/** Requests this Worker sent to rooms that the gate has not heard of. After so many it asks before its minute is over. */
let unheard = 0;
const TELL_AFTER = 200;

function sentToRooms(): number {
  const n = unheard;
  unheard = 0;
  return n;
}

const gate = (env: Env): DurableObjectStub<RoomDO> => env.ROOMS.get(env.ROOMS.idFromName(GATE_NAME));

function know(level: Level): Level {
  day.level = level;
  day.at = Date.now();
  return level;
}

/** How the day stands, asked at most once a minute. If nobody can say, it is open. */
async function dayLevel(env: Env): Promise<Level> {
  if (Date.now() - day.at < LEVEL_FRESH_MS && unheard < TELL_AFTER) return day.level;
  day.at = Date.now(); // whoever comes while this one asks goes by the last answer
  const sent = sentToRooms();
  try {
    return know(await gate(env).gateLevel(sent));
  } catch (err) {
    if (!isDayOver(err)) logError('gate', err);
    unheard += sent;
    return know(isDayOver(err) ? NO_PLAYERS : OPEN);
  }
}

const visitor = (request: Request): string | null => request.headers.get('CF-Connecting-IP');
const dayFull = (): Response => fail(503, 'KinDrive is full for today.', undefined, 'DAY_FULL');

async function createRoom(request: Request, env: Env): Promise<Response> {
  // First what costs nothing: a refused visitor, or a day known to be over, never reaches an object.
  if (!(await visitors.allow(visitor(request), 'room'))) return fail(429, 'Too many rooms.', undefined, 'RATE_LIMITED');
  if ((await dayLevel(env)) >= NO_ROOMS) return dayFull();
  let answer: { level: Level; ok: boolean };
  try {
    answer = await gate(env).gateCreate(sentToRooms());
  } catch (err) {
    if (isDayOver(err)) throw err;
    logError('gate', err);
    answer = { level: OPEN, ok: true }; // the gate has a problem: that is no reason not to play
  }
  know(answer.level);
  if (!answer.ok) return answer.level >= NO_ROOMS ? dayFull() : fail(429, 'Too many rooms.', undefined, 'RATE_LIMITED');
  for (let i = 0; i < CREATE_ATTEMPTS; i++) {
    const code = newRoomCode();
    unheard++;
    if (await env.ROOMS.get(env.ROOMS.idFromName(code)).init(code)) return json(200, { code });
  }
  return fail(503, 'Try again.');
}

/** Refuses a player in words the game understands: a browser hides why an upgrade failed. No `code`: come back in a moment. */
function refuseSocket(code: ErrorCode | null, message: string): Response {
  const pair = new WebSocketPair();
  pair[1].accept();
  if (code) pair[1].send(JSON.stringify({ t: 'error', code, message }));
  pair[1].close(code ? CLOSE_CODES[code] : RECONNECT_CLOSE_CODE, message);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

async function joinRoom(request: Request, env: Env, code: string): Promise<Response> {
  // (Not for good: somebody in the middle of a run may share this address with whoever tries too often. The game tries again by itself.)
  if (!(await visitors.allow(visitor(request), 'join'))) return refuseSocket(null, 'Too many tries.');
  // (The room itself refuses newcomers on a full day: only it knows who was in it before.)
  const forwarded = new Request(request);
  forwarded.headers.set(LEVEL_HEADER, String(await dayLevel(env)));
  unheard++;
  try {
    return await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(forwarded);
  } catch (err) {
    if (!isDayOver(err)) throw err;
    know(NO_PLAYERS);
    return refuseSocket('DAY_FULL', 'KinDrive is full for today.');
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (path === API_CREATE_ROOM) {
        if (request.method !== 'POST') return fail(405, 'Method not allowed.', { allow: 'POST' });
        return await createRoom(request, env);
      }
      if (path === API_STATUS) {
        if (request.method !== 'GET') return fail(405, 'Method not allowed.', { allow: 'GET' });
        const level = await dayLevel(env);
        return json(200, { open: level < NO_PLAYERS, rooms: level < NO_ROOMS }, { 'cache-control': 'public, max-age=30' });
      }
      if (path.startsWith(WS_PATH_PREFIX)) {
        if (request.method !== 'GET') return fail(405, 'Method not allowed.', { allow: 'GET' });
        const code = path.slice(WS_PATH_PREFIX.length);
        if (!ROOM_CODE_PATTERN.test(code)) return fail(400, 'Bad room code.');
        if (!isWebSocketUpgrade(request)) return fail(426, 'Expected a WebSocket upgrade.');
        return await joinRoom(request, env, code);
      }
      return fail(404, 'Not found.');
    } catch (err) {
      if (isDayOver(err)) {
        know(NO_PLAYERS);
        return dayFull();
      }
      logError('worker', err);
      return fail(500, 'Internal error.');
    }
  },
} satisfies ExportedHandler<Env>;
