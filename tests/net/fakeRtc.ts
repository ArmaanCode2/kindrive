// A stand-in for WebRTC on hand-driven time: FakeRtc makes RTCPeerConnections that find each other through the
// session descriptions, open their negotiated channels once both sides have a description and a candidate, and
// deliver messages with a delay, loss and reordering of your choice. `blocked` pairs never connect (two strict
// networks).

/** Hand-driven timers and local clock; advance() also lets promises settle between timers. */
export class AsyncTimers {
  now = 0;
  private seq = 0;
  private readonly pending = new Map<number, { at: number; fn: () => void }>();
  readonly set = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.pending.set(id, { at: this.now + Math.max(0, ms), fn });
    return id;
  };
  readonly clear = (h: unknown): void => { this.pending.delete(h as number); };
  get size(): number { return this.pending.size; }

  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    await settle();
    for (;;) {
      let bestId = -1, bestAt = Infinity;
      for (const [id, t] of this.pending) if (t.at <= end && t.at < bestAt) { bestAt = t.at; bestId = id; }
      if (bestId < 0) break;
      const t = this.pending.get(bestId)!;
      this.pending.delete(bestId);
      this.now = Math.max(this.now, t.at);
      t.fn();
      await settle();
    }
    this.now = end;
  }
}

/** Let every promise that can settle do so. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

export class FakeChannel {
  readyState: RTCDataChannelState = 'connecting';
  bufferedAmount = 0;
  binaryType = 'blob';
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  sent = 0;
  constructor(private readonly peer: FakePeer, readonly label: string, readonly init: RTCDataChannelInit) {}

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== 'open') throw new Error('InvalidStateError');
    this.sent++;
    this.peer.rtc.carry(this.peer, this.label, typeof data === 'string' ? data : data.slice(0), this.init.maxRetransmits === 0);
  }
  close(): void { this.readyState = 'closed'; }
}

export class FakePeer {
  static made = 0;
  readonly id = ++FakePeer.made;
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  other: FakePeer | null = null;
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  readonly channels: FakeChannel[] = [];
  readonly candidates: RTCIceCandidateInit[] = [];
  closed = false;
  constructor(readonly rtc: FakeRtc) {}

  createDataChannel(label: string, init: RTCDataChannelInit = {}): FakeChannel {
    const ch = new FakeChannel(this, label, init);
    this.channels.push(ch);
    return ch;
  }
  private describe(type: string) {
    return Promise.resolve({ type, sdp: `v=0\r\no=- ${this.id} 2 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n${this.rtc.sdpExtra}` });
  }
  createOffer() { return this.describe('offer'); }
  createAnswer() { return this.describe('answer'); }
  setLocalDescription(d: { type: string; sdp: string }): Promise<void> {
    this.localDescription = d;
    const kinds = ['udp 2113937151 host.local 1 typ host', 'tcp 1518149375 host.local 9 typ host tcptype active', 'udp 1677729535 host.local 2 typ srflx'];
    kinds.forEach((k, i) => this.rtc.timers.set(() => {
      if (!this.closed) this.onicecandidate?.({ candidate: { candidate: `candidate:${i} 1 ${k}`, sdpMid: '0', sdpMLineIndex: 0 } });
    }, 5 + 10 * i));
    this.rtc.timers.set(() => { if (!this.closed) this.onicecandidate?.({ candidate: null }); }, 60);
    return Promise.resolve();
  }
  setRemoteDescription(d: { type: string; sdp: string }): Promise<void> {
    const id = Number(/^o=- (\d+)/m.exec(d.sdp)?.[1]);
    const other = this.rtc.peers.get(id);
    if (!other) return Promise.reject(new Error('bad description'));
    this.other = other;
    this.rtc.tryConnect(this);
    return Promise.resolve();
  }
  addIceCandidate(c: RTCIceCandidateInit): Promise<void> {
    if (!this.other) return Promise.reject(new Error('InvalidStateError: no remote description'));
    this.candidates.push(c);
    this.rtc.tryConnect(this);
    return Promise.resolve();
  }
  getStats(): Promise<Map<string, unknown>> { return Promise.resolve(this.rtc.stats); }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.connectionState = 'closed';
    for (const ch of this.channels) ch.readyState = 'closed';
    const o = this.other;
    if (o && o.other === this && !this.rtc.silentClose) this.rtc.timers.set(() => o.lose(), this.rtc.delayMs);
  }
  /** The other side closed: our channels close. */
  lose(): void {
    if (this.closed) return;
    for (const ch of this.channels) {
      if (ch.readyState === 'closed') continue;
      ch.readyState = 'closed';
      ch.onclose?.();
    }
  }
  open(): void {
    if (this.closed) return;
    this.connectionState = 'connected';
    this.onconnectionstatechange?.();
    for (const ch of this.channels) { ch.readyState = 'open'; ch.onopen?.(); }
  }
}

export class FakeRtc {
  readonly peers = new Map<number, FakePeer>();
  /** One-way delay of messages, ms, and how long two introduced peers take to open. */
  delayMs = 10;
  openMs = 50;
  /** Extra text in every description (makes it longer). */
  sdpExtra = '';
  /** Peers just stop answering when closed (a crashed page, a lost network). */
  silentClose = false;
  /** No pair connects any more (strict networks); messages of open ones are lost too with `dead`. */
  blocked = false;
  dead = false;
  /** Called for every lossy message: true drops it; `extra` ms delay it. */
  drop: () => boolean = () => false;
  extraMs: () => number = () => 0;
  stats = new Map<string, unknown>();
  constructor(readonly timers: AsyncTimers) {}

  readonly create = (): RTCPeerConnection => {
    const p = new FakePeer(this);
    this.peers.set(p.id, p);
    return p as unknown as RTCPeerConnection;
  };

  get openCount(): number {
    let n = 0;
    for (const p of this.peers.values()) if (!p.closed) n++;
    return n;
  }

  tryConnect(p: FakePeer): void {
    const o = p.other;
    if (this.blocked || !o || o.other !== p || p.candidates.length === 0 || o.candidates.length === 0 || p.connectionState !== 'new') return;
    p.connectionState = o.connectionState = 'connecting';
    this.timers.set(() => { if (!p.closed && !o.closed) { p.open(); o.open(); } }, this.openMs);
  }

  carry(from: FakePeer, label: string, data: string | ArrayBuffer, lossy: boolean): void {
    if (this.dead || (lossy && this.drop())) return;
    const to = from.other;
    this.timers.set(() => {
      const ch = to?.channels.find((c) => c.label === label);
      if (to && !to.closed && ch?.readyState === 'open' && !this.dead) ch.onmessage?.({ data });
    }, this.delayMs + (lossy ? this.extraMs() : 0));
  }
}
