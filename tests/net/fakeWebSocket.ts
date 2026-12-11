// A scripted stand-in for the WebSocket class: tests drive the "server" side by hand (open, message,
// close) and inspect what the client sent. Instances are recorded in FakeWebSocket.instances.

type Handler = ((ev: any) => void) | null;

export interface FakeCloseCall { code?: number; reason?: string }

export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  static instances: FakeWebSocket[] = [];
  /** Make the next constructor call throw (an invalid URL, for example). */
  static throwOnConstruct = false;

  static reset(): void {
    FakeWebSocket.instances = [];
    FakeWebSocket.throwOnConstruct = false;
  }

  static last(): FakeWebSocket {
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!ws) throw new Error('no FakeWebSocket was created');
    return ws;
  }

  readonly url: string;
  readonly protocols: string | string[] | undefined;
  readyState = 0;
  binaryType = 'blob';
  bufferedAmount = 0;
  protocol = '';
  extensions = '';
  onopen: Handler = null;
  onmessage: Handler = null;
  onclose: Handler = null;
  onerror: Handler = null;
  /** Everything the client sent: strings as-is, binary frames as copies. */
  readonly sent: (string | ArrayBuffer)[] = [];
  readonly closeCalls: FakeCloseCall[] = [];
  private readonly listeners = new Map<string, Set<(ev: any) => void>>();

  constructor(url: string | URL, protocols?: string | string[]) {
    if (FakeWebSocket.throwOnConstruct) {
      FakeWebSocket.throwOnConstruct = false;
      throw new SyntaxError('bad url');
    }
    this.url = String(url);
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.readyState === 0) throw new Error('InvalidStateError: still connecting');
    if (this.readyState !== 1) return;
    if (typeof data === 'string') this.sent.push(data);
    else if (data instanceof ArrayBuffer) this.sent.push(data.slice(0));
    else this.sent.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    if (this.readyState < 2) this.readyState = 2;
  }

  addEventListener(type: string, fn: (ev: any) => void): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, set = new Set());
    set.add(fn);
  }

  removeEventListener(type: string, fn: (ev: any) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  // ------------------------------------------------------------- server side

  serverOpen(): void {
    this.readyState = 1;
    this.fire('open', { type: 'open' });
  }

  serverText(data: string): void {
    this.fire('message', { type: 'message', data });
  }

  serverJson(msg: unknown): void {
    this.serverText(JSON.stringify(msg));
  }

  serverBinary(data: ArrayBuffer): void {
    this.fire('message', { type: 'message', data });
  }

  serverError(): void {
    this.fire('error', { type: 'error' });
  }

  serverClose(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.fire('close', { type: 'close', code, reason, wasClean: code !== 1006 });
  }

  /** Parsed JSON control messages the client sent. */
  sentJson(): any[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d));
  }

  sentBinary(): ArrayBuffer[] {
    return this.sent.filter((d): d is ArrayBuffer => typeof d !== 'string');
  }

  private fire(type: string, ev: any): void {
    const prop = (this as any)['on' + type] as Handler;
    prop?.(ev);
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
}

/** The fake as the type RoomConnectionOptions and withFaults expect. */
export const FakeWebSocketImpl = FakeWebSocket as unknown as typeof WebSocket;
