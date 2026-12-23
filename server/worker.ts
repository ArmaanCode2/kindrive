// The KinDrive room server on Cloudflare: a Worker (routing, room creation) and one Durable Object
// per room. The DO is a thin adapter around the pure room logic in ./room.ts: WebSocket Hibernation
// API for the sockets, SQLite-backed storage (synchronous KV) for the room state, per-socket identity
// in the socket attachment, and an alarm only for room.nextDeadline(). No timers: they would keep the
// object from hibernating. Every storage save and every setAlarm is a billed row write (Workers Free:
// 100,000 a day per account), so the room saves sparingly and the alarm only ever moves earlier
// (AlarmPlan); the per-frame path touches neither storage nor the attachment.
//
// Only /api/* and /ws/* reach this Worker (assets.run_worker_first); everything else is the static
// single-page app from ./dist.
import { DurableObject } from 'cloudflare:workers';
import {
  API_CREATE_ROOM, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_CODE_PATTERN, WS_PATH_PREFIX,
} from '../src/net/protocol';
import {
  AlarmPlan, Room, type RestoredSocket, type RoomState, type RoomStorage, type RoomTransport,
} from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
}

const STATE_KEY = 'room';
const CREATE_ATTEMPTS = 5;

// ---------------------------------------------------------------- helpers

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

/** Generic error response: a fixed message, never an exception's text or stack. */
function fail(status: number, error: string, headers?: Record<string, string>): Response {
  return json(status, { error }, headers);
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
    this.guard('message', () => this.room.message(ws, message));
    return this.syncAlarm();
  }

  webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): void | Promise<void> {
    this.guard('close', () => this.room.closed(ws));
    // Complete the closing handshake (a no-op where the runtime already replied).
    transport.close(ws, 1000, '');
    return this.syncAlarm();
  }

  webSocketError(ws: WebSocket, _error: unknown): void | Promise<void> {
    this.guard('error', () => this.room.closed(ws));
    return this.syncAlarm();
  }

  async alarm(): Promise<void> {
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

async function createRoom(env: Env): Promise<Response> {
  for (let i = 0; i < CREATE_ATTEMPTS; i++) {
    const code = newRoomCode();
    if (await env.ROOMS.get(env.ROOMS.idFromName(code)).init(code)) return json(200, { code });
  }
  return fail(503, 'Try again.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (path === API_CREATE_ROOM) {
        if (request.method !== 'POST') return fail(405, 'Method not allowed.', { allow: 'POST' });
        return await createRoom(env);
      }
      if (path.startsWith(WS_PATH_PREFIX)) {
        if (request.method !== 'GET') return fail(405, 'Method not allowed.', { allow: 'GET' });
        const code = path.slice(WS_PATH_PREFIX.length);
        if (!ROOM_CODE_PATTERN.test(code)) return fail(400, 'Bad room code.');
        if (!isWebSocketUpgrade(request)) return fail(426, 'Expected a WebSocket upgrade.');
        return await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
      }
      return fail(404, 'Not found.');
    } catch (err) {
      logError('worker', err);
      return fail(500, 'Internal error.');
    }
  },
} satisfies ExportedHandler<Env>;
