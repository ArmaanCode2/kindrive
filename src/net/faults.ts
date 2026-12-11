// A WebSocket wrapper that emulates a bad network, for tests and bots: a fixed delay plus seeded random
// jitter on every frame in both directions (order is kept per direction, as TCP keeps it), and
// periodic stalls during which nothing gets through, after which the held frames arrive together (TCP
// head-of-line blocking). Open, close and error events travel in the incoming queue too, so a close
// never overtakes the frames before it.
import type { FaultOptions } from './contracts';
import { hashInts, Rng } from '../core/prng';

type Listener = (ev: any) => void;

interface Incoming { at: number; type: 'open' | 'message' | 'error' | 'close'; ev: any }
interface Outgoing { at: number; close: boolean; data: string | ArrayBuffer | Blob; code?: number; reason?: string }

/** How early (ms) a timer may fire relative to performance.now() and still deliver (event-loop clocks). */
const TIMER_SLACK_MS = 1;

function copyData(data: string | ArrayBufferLike | Blob | ArrayBufferView): string | ArrayBuffer | Blob {
  if (typeof data === 'string') return data;
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer;
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data;
  return new Uint8Array(data as ArrayBufferLike).slice().buffer;
}

function byteLength(data: string | ArrayBuffer | Blob): number {
  if (typeof data === 'string') return data.length;
  if (data instanceof ArrayBuffer) return data.byteLength;
  return data.size;
}

/** A WebSocket constructor that adds delay, jitter and stalls around the real one (tests and bots). */
export function withFaults(Impl: typeof WebSocket, opts: FaultOptions): typeof WebSocket {
  const delayMs = Math.max(0, opts.delayMs);
  const jitterMs = Math.max(0, opts.jitterMs);
  const stallEvery = opts.stallEveryMs > 0 && opts.stallMs > 0 ? opts.stallEveryMs : 0;
  const stallMs = Math.min(opts.stallMs, stallEvery);

  class FaultySocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSING = 2;
    readonly CLOSED = 3;

    onopen: Listener | null = null;
    onmessage: Listener | null = null;
    onclose: Listener | null = null;
    onerror: Listener | null = null;

    private state = 0;
    private readonly inner: WebSocket;
    private readonly created = performance.now();
    private readonly rngIn = new Rng(opts.seed);
    private readonly rngOut = new Rng(hashInts(opts.seed, 1));
    private readonly incoming: Incoming[] = [];
    private readonly outgoing: Outgoing[] = [];
    private lastIn = 0;
    private lastOut = 0;
    private inTimer: ReturnType<typeof setTimeout> | null = null;
    private outTimer: ReturnType<typeof setTimeout> | null = null;
    private outBytes = 0;
    private readonly listeners = new Map<string, Set<Listener>>();

    constructor(url: string | URL, protocols?: string | string[]) {
      this.inner = new Impl(url, protocols);
      this.inner.onopen = (ev) => this.receive('open', ev);
      this.inner.onmessage = (ev) => this.receive('message', ev);
      this.inner.onerror = (ev) => this.receive('error', ev);
      this.inner.onclose = (ev) => this.receive('close', ev);
    }

    get readyState(): number { return this.state; }
    get url(): string { return this.inner.url; }
    get protocol(): string { return this.inner.protocol; }
    get extensions(): string { return this.inner.extensions; }
    get binaryType(): BinaryType { return this.inner.binaryType; }
    set binaryType(t: BinaryType) { this.inner.binaryType = t; }
    get bufferedAmount(): number { return (this.inner.bufferedAmount ?? 0) + this.outBytes; }

    send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      if (this.state === 0) throw new DOMException('WebSocket is still connecting', 'InvalidStateError');
      if (this.state !== 1) return;
      const copy = copyData(data);
      this.outBytes += byteLength(copy);
      this.outgoing.push({ at: this.releaseTime(this.rngOut, this.lastOut), close: false, data: copy });
      this.lastOut = this.outgoing[this.outgoing.length - 1].at;
      this.scheduleOut();
    }

    close(code?: number, reason?: string): void {
      if (this.state >= 2) return;
      this.state = 2;
      this.outgoing.push({ at: this.releaseTime(this.rngOut, this.lastOut), close: true, data: '', code, reason });
      this.lastOut = this.outgoing[this.outgoing.length - 1].at;
      this.scheduleOut();
    }

    addEventListener(type: string, fn: Listener): void {
      let set = this.listeners.get(type);
      if (!set) this.listeners.set(type, set = new Set());
      set.add(fn);
    }

    removeEventListener(type: string, fn: Listener): void {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(ev: Event): boolean {
      this.fire(ev.type, ev);
      return true;
    }

    // ------------------------------------------------------------- internals

    /** Delay + jitter, pushed to the end of a stall window, never before the previous frame. */
    private releaseTime(rng: Rng, last: number): number {
      let at = Math.round(performance.now() + delayMs + (jitterMs > 0 ? rng.range(-jitterMs, jitterMs) : 0));
      if (stallEvery > 0) {
        const rel = at - this.created;
        const windowStart = Math.floor(rel / stallEvery) * stallEvery;
        if (windowStart > 0 && rel < windowStart + stallMs) at = this.created + windowStart + stallMs;
      }
      return Math.max(at, last);
    }

    private receive(type: Incoming['type'], ev: any): void {
      const at = this.releaseTime(this.rngIn, this.lastIn);
      this.lastIn = at;
      this.incoming.push({ at, type, ev });
      this.scheduleIn();
    }

    private scheduleIn(): void {
      if (this.inTimer !== null || this.incoming.length === 0) return;
      const wait = Math.max(0, Math.ceil(this.incoming[0].at - performance.now()));
      this.inTimer = setTimeout(() => {
        this.inTimer = null;
        this.flushIn();
      }, wait);
    }

    private scheduleOut(): void {
      if (this.outTimer !== null || this.outgoing.length === 0) return;
      const wait = Math.max(0, Math.ceil(this.outgoing[0].at - performance.now()));
      this.outTimer = setTimeout(() => {
        this.outTimer = null;
        this.flushOut();
      }, wait);
    }

    private flushIn(): void {
      const due = performance.now() + TIMER_SLACK_MS;
      while (this.incoming.length > 0 && this.incoming[0].at <= due) {
        const item = this.incoming.shift()!;
        if (item.type === 'open') {
          if (this.state === 0) this.state = 1;
        } else if (item.type === 'close') {
          this.state = 3;
          this.outgoing.length = 0;
          this.outBytes = 0;
          if (this.outTimer !== null) clearTimeout(this.outTimer);
          this.outTimer = null;
        } else if (item.type === 'message' && this.state === 3) {
          continue;
        }
        this.fire(item.type, item.ev);
      }
      this.scheduleIn();
    }

    private flushOut(): void {
      const due = performance.now() + TIMER_SLACK_MS;
      while (this.outgoing.length > 0 && this.outgoing[0].at <= due) {
        const item = this.outgoing.shift()!;
        if (item.close) {
          this.inner.close(item.code, item.reason);
          continue;
        }
        this.outBytes -= byteLength(item.data);
        if (this.inner.readyState === 1) this.inner.send(item.data);
      }
      this.scheduleOut();
    }

    private fire(type: string, ev: any): void {
      const prop = type === 'open' ? this.onopen : type === 'message' ? this.onmessage
        : type === 'close' ? this.onclose : type === 'error' ? this.onerror : null;
      prop?.call(this, ev);
      const set = this.listeners.get(type);
      if (set) for (const fn of [...set]) fn.call(this, ev);
    }
  }

  return FaultySocket as unknown as typeof WebSocket;
}
