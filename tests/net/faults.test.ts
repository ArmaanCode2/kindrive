import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withFaults } from '../../src/net/faults';
import type { FaultOptions } from '../../src/net/contracts';
import { FakeWebSocket, FakeWebSocketImpl } from './fakeWebSocket';

const NO_FAULTS: FaultOptions = { delayMs: 0, jitterMs: 0, stallEveryMs: 0, stallMs: 0, seed: 1 };

function open(opts: Partial<FaultOptions>) {
  const Faulty = withFaults(FakeWebSocketImpl, { ...NO_FAULTS, ...opts });
  const ws = new Faulty('ws://example.test/ws/ABCDEF');
  const inner = FakeWebSocket.last();
  const received: { at: number; data: unknown }[] = [];
  ws.onmessage = (ev) => received.push({ at: performance.now(), data: ev.data });
  return { ws, inner, received };
}

describe('withFaults', () => {
  beforeEach(() => {
    FakeWebSocket.reset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('wraps the given constructor and forwards url, binaryType and the WebSocket constants', () => {
    const { ws, inner } = open({});
    expect(inner.url).toBe('ws://example.test/ws/ABCDEF');
    expect(ws.url).toBe('ws://example.test/ws/ABCDEF');
    ws.binaryType = 'arraybuffer';
    expect(inner.binaryType).toBe('arraybuffer');
    expect(ws.binaryType).toBe('arraybuffer');
    const Faulty = withFaults(FakeWebSocketImpl, NO_FAULTS);
    expect(Faulty.OPEN).toBe(1);
    expect(ws.CLOSED).toBe(3);
    expect(ws.readyState).toBe(0);
  });

  it('delays incoming frames by delay +- jitter and keeps their order', () => {
    const { ws, inner, received } = open({ delayMs: 100, jitterMs: 30, seed: 42 });
    let openedAt = -1;
    ws.onopen = () => { openedAt = performance.now(); };
    inner.serverOpen();
    expect(ws.readyState).toBe(0);
    vi.advanceTimersByTime(69);
    expect(openedAt).toBe(-1);
    vi.advanceTimersByTime(61);
    expect(openedAt).toBeGreaterThanOrEqual(70);
    expect(ws.readyState).toBe(1);
    const sentAt: number[] = [];
    for (let i = 0; i < 200; i++) {
      sentAt.push(performance.now());
      inner.serverText(String(i));
      vi.advanceTimersByTime(7);
    }
    vi.advanceTimersByTime(200);
    expect(received.map((r) => r.data)).toEqual(sentAt.map((_, i) => String(i)));
    const delays = received.map((r, i) => r.at - sentAt[i]);
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(70);
    expect(Math.max(...delays)).toBeLessThanOrEqual(130);
    // Jitter is really applied (not a fixed delay).
    expect(Math.max(...delays) - Math.min(...delays)).toBeGreaterThan(30);
  });

  it('delays outgoing frames, keeps their order and copies binary data at send time', () => {
    const { ws, inner } = open({ delayMs: 50, jitterMs: 20, seed: 3 });
    inner.serverOpen();
    vi.advanceTimersByTime(100);
    const buf = new Uint8Array([1, 2, 3]);
    ws.send(buf.buffer);
    ws.send('second');
    buf[0] = 99; // the caller reuses its buffer straight away
    expect(inner.sent).toHaveLength(0);
    vi.advanceTimersByTime(29);
    expect(inner.sent).toHaveLength(0);
    vi.advanceTimersByTime(42);
    expect(inner.sent).toHaveLength(2);
    expect([...new Uint8Array(inner.sent[0] as ArrayBuffer)]).toEqual([1, 2, 3]);
    expect(inner.sent[1]).toBe('second');
  });

  it('copies typed-array views too', () => {
    const { ws, inner } = open({ delayMs: 10 });
    inner.serverOpen();
    vi.advanceTimersByTime(20);
    const backing = new Uint8Array([9, 8, 7, 6, 5]);
    ws.send(new DataView(backing.buffer, 1, 3));
    backing.fill(0);
    vi.advanceTimersByTime(20);
    expect([...new Uint8Array(inner.sent[0] as ArrayBuffer)]).toEqual([8, 7, 6]);
  });

  it('is repeatable for a seed and differs between seeds', () => {
    const times = (seed: number) => {
      FakeWebSocket.reset();
      const { inner, received } = open({ delayMs: 80, jitterMs: 40, seed });
      inner.serverOpen();
      const start = performance.now();
      for (let i = 0; i < 50; i++) {
        inner.serverText('x');
        vi.advanceTimersByTime(50);
      }
      vi.advanceTimersByTime(500);
      return received.map((r) => r.at - start);
    };
    const a = times(7);
    const b = times(7);
    const c = times(8);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('holds frames during a stall and releases them together', () => {
    const { inner, received } = open({ delayMs: 20, stallEveryMs: 1000, stallMs: 200, seed: 1 });
    inner.serverOpen();
    // One frame every 10 ms for 1.5 s.
    for (let t = 0; t < 1500; t += 10) {
      inner.serverText(String(t));
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(100);
    const inStall = received.filter((r) => r.at >= 1000 && r.at < 1200);
    expect(inStall).toHaveLength(0);
    const released = received.filter((r) => r.at === 1200);
    // Frames sent from 980 ms (due at 1000) to 1170 ms (due at 1190) all come out at 1200 ms.
    expect(released.length).toBeGreaterThanOrEqual(19);
    expect(received.map((r) => Number(r.data))).toEqual([...received.map((r) => Number(r.data))].sort((x, y) => x - y));
    // Outside the stall frames arrive at their normal 20 ms delay.
    const normal = received.find((r) => r.data === '500');
    expect(normal?.at).toBe(520);
  });

  it('stalls outgoing frames as well', () => {
    const { ws, inner } = open({ delayMs: 10, stallEveryMs: 500, stallMs: 100, seed: 1 });
    inner.serverOpen();
    vi.advanceTimersByTime(20);
    vi.advanceTimersByTime(480); // now 500: inside the stall window
    ws.send('held');
    vi.advanceTimersByTime(80);
    expect(inner.sent).toHaveLength(0);
    vi.advanceTimersByTime(20);
    expect(inner.sent).toEqual(['held']);
  });

  it('delivers close after the frames before it, then reports CLOSED', () => {
    const { ws, inner, received } = open({ delayMs: 50, jitterMs: 30, seed: 5 });
    let closed: { code: number; reason: string } | null = null;
    ws.onclose = (ev) => { closed = { code: ev.code, reason: ev.reason }; };
    inner.serverOpen();
    vi.advanceTimersByTime(100);
    inner.serverText('error message');
    inner.serverClose(4001, 'full');
    vi.advanceTimersByTime(1);
    expect(closed).toBeNull();
    vi.advanceTimersByTime(200);
    expect(received.map((r) => r.data)).toEqual(['error message']);
    expect(closed).toEqual({ code: 4001, reason: 'full' });
    expect(ws.readyState).toBe(3);
  });

  it('passes a client close through after pending sends', () => {
    const { ws, inner } = open({ delayMs: 30 });
    inner.serverOpen();
    vi.advanceTimersByTime(40);
    ws.send('last words');
    ws.close(1000, 'bye');
    expect(ws.readyState).toBe(2);
    ws.send('dropped after close');
    vi.advanceTimersByTime(40);
    expect(inner.sent).toEqual(['last words']);
    expect(inner.closeCalls).toEqual([{ code: 1000, reason: 'bye' }]);
  });

  it('supports addEventListener as well as the on* properties', () => {
    const { ws, inner } = open({ delayMs: 5 });
    const seen: string[] = [];
    const onMsg = (ev: MessageEvent) => seen.push(String(ev.data));
    ws.addEventListener('message', onMsg);
    inner.serverOpen();
    inner.serverText('a');
    vi.advanceTimersByTime(10);
    ws.removeEventListener('message', onMsg);
    inner.serverText('b');
    vi.advanceTimersByTime(10);
    expect(seen).toEqual(['a']);
  });

  it('throws on send while connecting, as a real WebSocket does', () => {
    const { ws } = open({ delayMs: 5 });
    expect(() => ws.send('too early')).toThrow();
  });
});
