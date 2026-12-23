// The Worker around the rooms (P8), with made-up objects, sockets and storage: who is let in on a normal day, on a full one, and
// after Cloudflare itself has said no.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_CODES, PROTOCOL_VERSION } from '../../src/net/protocol';

class FakeSocket {
  static OPEN = 1;
  readyState = 1; sent: string[] = []; closed: number | null = null; attachment: unknown = null;
  accept() {} send(d: string) { this.sent.push(d); } close(code: number) { this.closed ??= code; this.readyState = 3; }
  serializeAttachment(a: unknown) { this.attachment = a; } deserializeAttachment() { return this.attachment; }
}
/** Node's Response refuses 101 and knows no webSocket. */
const RealResponse = globalThis.Response;
class WsResponse extends RealResponse {
  webSocket: unknown = null; private readonly real: number;
  constructor(body: BodyInit | null, init: ResponseInit & { webSocket?: unknown } = {}) { super(body, { ...init, status: init.status === 101 ? 200 : init.status }); this.real = init.status ?? 200; this.webSocket = init.webSocket ?? null; }
  override get status() { return this.real; }
}

/** (By name only: server/worker.ts is checked with Cloudflare's types, by server/tsconfig.json, which do not go with the browser's.) */
const WORKER = '../../server/worker.ts';
interface RoomObject { gateReport(n: number): number; webSocketMessage(ws: unknown, data: string): unknown }
interface Mod { default: { fetch(r: Request, env: unknown): Promise<Response> }; RoomDO: new (ctx: unknown, env: unknown) => RoomObject }
interface World { env: unknown; objects: Map<string, { obj: RoomObject; store: Map<string, unknown>; sockets: FakeSocket[]; calls: number }>; broken: Error | null; pairs: FakeSocket[][]; fetch(path: string, init?: { method?: string; ip?: string; ws?: boolean; level?: string }): Promise<Response & { webSocket?: unknown }> }

async function world(): Promise<World> {
  vi.resetModules(); // a new Worker: nothing remembered
  const mod = (await import(/* @vite-ignore */ WORKER)) as Mod, w = { objects: new Map(), broken: null, pairs: [] } as unknown as World;
  vi.stubGlobal('Response', WsResponse); vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('WebSocketPair', class { 0: FakeSocket; 1: FakeSocket; constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); w.pairs.push([this[0], this[1]]); } });
  const make = (name: string) => {
    let o = w.objects.get(name);
    if (!o) {
      const store = new Map<string, unknown>(), sockets: FakeSocket[] = [], waits: Promise<unknown>[] = [];
      const kv = { get: (k: string) => structuredClone(store.get(k)), put: (k: string, v: unknown) => { store.set(k, structuredClone(v)); }, delete: (k: string) => store.delete(k) };
      const ctx = { storage: { kv, setAlarm: async () => {}, getAlarm: async () => null }, getWebSockets: () => sockets, acceptWebSocket: (s: FakeSocket) => { sockets.push(s); }, blockConcurrencyWhile: (f: () => Promise<void>) => f(), waitUntil: (p: Promise<unknown>) => { waits.push(p); } };
      o = { obj: new mod.RoomDO(ctx as never, w.env), store, sockets, calls: 0 };
      w.objects.set(name, o);
    }
    return o;
  };
  w.env = { ROOMS: { idFromName: (n: string) => n, get: (n: string) => new Proxy({}, { get: (_t, key) => async (...args: unknown[]) => { if (w.broken) throw w.broken; const o = make(n); o.calls++; return (o.obj as unknown as Record<string, (...a: unknown[]) => unknown>)[key as string](...args); } }) } } as never;
  w.fetch = (path, init = {}) => mod.default.fetch(new Request(`https://x.test${path}`, { method: init.method ?? 'GET', headers: { ...(init.ip ? { 'CF-Connecting-IP': init.ip } : {}), ...(init.ws ? { Upgrade: 'websocket' } : {}), ...(init.level ? { 'x-kindrive-level': init.level } : {}) } }), w.env) as never;
  return w;
}
const used = async (w: World, n: number): Promise<void> => { await w.fetch('/api/status'); const g = w.objects.get('gate')!.obj; for (let i = 0; i < n; i += 2500) g.gateReport(2500); };
const later = (ms: number): void => { vi.setSystemTime(Date.now() + ms); };
const create = (w: World, ip = '203.0.113.1') => w.fetch('/api/rooms', { method: 'POST', ip });
const hello = (id: string) => JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, nickname: id, clientId: `cid-${id}`, build: 'b1' });

describe('the Worker', () => {
  let w: World;
  beforeEach(async () => { vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 5, 12) }); w = await world(); vi.spyOn(console, 'error').mockImplementation(() => {}); return () => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); }; });

  it('makes a room and lets players in', async () => {
    const res = await create(w), { code } = await res.json() as { code: string };
    expect(res.status).toBe(200); expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect((await w.fetch(`/ws/${code}`, { ws: true })).status).toBe(101);
    const room = w.objects.get(code)!; await room.obj.webSocketMessage(room.sockets[0] as never, hello('ann'));
    expect(JSON.parse(room.sockets[0].sent[0]).t).toBe('welcome');
    expect(await (await w.fetch('/api/status')).json()).toEqual({ open: true, rooms: true });
  });

  it('85 %: no new rooms, but players join the ones there are; 95 %: nobody new, and who was in comes back; midnight: open', async () => {
    const { code } = await (await create(w)).json() as { code: string }, room = () => w.objects.get(code)!;
    const enter = async (id: string) => { await w.fetch(`/ws/${code}`, { ws: true }); const s = room().sockets.at(-1)!; await room().obj.webSocketMessage(s as never, hello(id)); return s; };
    await enter('ann');
    await used(w, 86_000); later(61_000);
    const full = await create(w); expect(full.status).toBe(503); expect(await full.json()).toMatchObject({ code: 'DAY_FULL' });
    expect(await (await w.fetch('/api/status')).json()).toEqual({ open: true, rooms: false });
    expect(JSON.parse((await enter('ben')).sent[0]).t).toBe('welcome');
    await used(w, 10_000); later(61_000);
    const late = await enter('cy'); expect(JSON.parse(late.sent[0])).toMatchObject({ t: 'error', code: 'DAY_FULL' }); expect(late.closed).toBe(CLOSE_CODES.DAY_FULL);
    expect(JSON.parse((await enter('ben')).sent[0]).t).toBe('welcome');
    later(12 * 3_600_000); expect(JSON.parse((await enter('dee')).sent[0]).t).toBe('welcome'); // the old room too, awake all the time
    expect((await create(w)).status).toBe(200);
  });

  it('a visitor who makes room after room is refused before any object is asked, and others are not', async () => {
    for (let i = 0; i < 20; i++) expect((await create(w)).status).toBe(200);
    const calls = [...w.objects.values()].reduce((n, o) => n + o.calls, 0);
    const res = await create(w); expect(res.status).toBe(429); expect(await res.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect([...w.objects.values()].reduce((n, o) => n + o.calls, 0)).toBe(calls);
    expect((await create(w, '203.0.113.2')).status).toBe(200);
  });

  it('a visitor who joins without end has to wait, but is not thrown out: the game tries again by itself', async () => {
    let last: FakeSocket | null = null;
    for (let i = 0; i < 125; i++) { await w.fetch('/ws/ABC234', { ws: true, ip: '203.0.113.9' }); last = w.pairs.at(-1)![1]; }
    expect(last!.sent).toEqual([]); expect(last!.closed).toBe(4000); expect(Object.values(CLOSE_CODES)).not.toContain(4000);
    later(5000); await w.fetch('/ws/ABC234', { ws: true, ip: '203.0.113.9' }); expect(w.objects.get('ABC234')!.sockets.at(-1)!.closed).toBe(CLOSE_CODES.NOT_FOUND); // let through, to a room that is not there
  });

  it('joins to rooms that do not exist count as well: the gate hears of every request to a room', async () => {
    await w.fetch('/api/status');
    for (let i = 0; i < 100; i++) for (let k = 0; k < 10; k++) await w.fetch(`/ws/AAAA${'ABCDEFGHJK'[k]}${'ABCDEFGHJK'[i % 10]}`, { ws: true, ip: `198.51.${i}.${k}` });
    later(61_000); await w.fetch('/api/status');
    expect((w.objects.get('gate')!.store.get('gate') as { used: number }).used).toBeGreaterThanOrEqual(1000);
  });

  it('a gate that has a problem keeps nobody from playing, and a room that ran out of memory does not end the day', async () => {
    const g = (await w.fetch('/api/status'), w.objects.get('gate')!.obj) as unknown as Record<string, unknown>;
    g.gateCreate = () => { throw new Error('Durable Object reset because its code was updated.'); };
    expect((await create(w)).status).toBe(200);
    w.broken = new Error("Durable Object's isolate exceeded its memory limit and was reset."); await w.fetch('/ws/ABC234', { ws: true, ip: '203.0.113.3' });
    w.broken = null; expect((await create(w)).status).toBe(200);
  });

  it('Cloudflare says the day is used up: full for today, everywhere, and no more questions for a minute', async () => {
    const { code } = await (await create(w)).json() as { code: string };
    later(61_000); w.broken = new Error('Exceeded allowed volume of requests in Durable Objects free tier.');
    expect(await (await create(w)).json()).toMatchObject({ code: 'DAY_FULL' });
    await w.fetch(`/ws/${code}`, { ws: true }); expect(w.pairs.at(-1)![1].closed).toBe(CLOSE_CODES.DAY_FULL);
    expect(await (await w.fetch('/api/status')).json()).toEqual({ open: false, rooms: false });
  });

  it('the first to hear it is somebody who wants a room: the menu of everybody else knows it at once', async () => {
    await create(w);
    w.broken = new Error('Exceeded allowed volume of requests in Durable Objects free tier.');
    expect(await (await create(w)).json()).toMatchObject({ code: 'DAY_FULL' });
    expect(await (await w.fetch('/api/status')).json()).toEqual({ open: false, rooms: false });
  });

  it('many who come at the same moment ask the gate once', async () => {
    await w.fetch('/api/status'); later(61_000);
    const before = w.objects.get('gate')!.calls;
    await Promise.all(Array.from({ length: 20 }, () => w.fetch('/api/status')));
    expect(w.objects.get('gate')!.calls - before).toBe(1);
  });

  it('nobody can pretend how the day stands', async () => {
    const { code } = await (await create(w)).json() as { code: string };
    await w.fetch(`/ws/${code}`, { ws: true, level: '3' });
    const room = w.objects.get(code)!; await room.obj.webSocketMessage(room.sockets[0] as never, hello('ann'));
    expect(JSON.parse(room.sockets[0].sent[0]).t).toBe('welcome');
  });

  it('writes no address into its log', async () => {
    w.broken = new Error('something else'); await create(w, '203.0.113.77'); await w.fetch('/ws/ABC234', { ws: true, ip: '203.0.113.77' });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('203.0.113');
  });
});
