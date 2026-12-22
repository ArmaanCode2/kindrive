// Phase 5, step 2: links between players, with a fake RTCPeerConnection and hand-driven time. The room in between
// is a small stand-in that passes introductions on after a delay, with the real rules (slot and link id must match).
import { beforeEach, describe, expect, it } from 'vitest';
import { LINK_PING, LINK_PONG } from '../../src/net/linkFrames';
import {
  ATTEMPT_TIMEOUT_MS, FLOOD_MESSAGES, HEARTBEAT_MS, LINK_SILENT_MS, LinkMesh, MAX_LINK_MESSAGES, RETRY_PAUSES_MS,
} from '../../src/net/links';
import { MAX_SIGNAL_BYTES, SIGNAL_PREFIX, pickSignalData, type PlayerInfo, type SignalData } from '../../src/net/protocol';
import { AsyncTimers, FakeRtc } from './fakeRtc';

interface Page {
  mesh: LinkMesh;
  slot: number;
  link: number;
  connected: boolean;
  clockOffset: number;
  hears: boolean;
  frames: { slot: number; bytes: number[] }[];
  texts: { slot: number; text: string }[];
  changes: number;
}

class World {
  readonly timers = new AsyncTimers();
  readonly rtc = new FakeRtc(this.timers);
  readonly pages: Page[] = [];
  /** One-way delay through the room, ms. */
  roomMs = 100;
  signals: { from: number; to: number; d: SignalData }[] = [];
  lose: (d: SignalData) => boolean = () => false;
  private links = 100;

  add(slot: number, link = this.links++): Page {
    const page: Page = { mesh: null as unknown as LinkMesh, slot, link, connected: true, clockOffset: 0, hears: false, frames: [], texts: [], changes: 0 };
    page.mesh = new LinkMesh({
      createPeer: this.rtc.create,
      localNow: () => this.timers.now,
      clock: { now: () => 1e12 + this.timers.now + page.clockOffset, synced: true, rttMs: 0, addSample: () => {} },
      timers: this.timers,
      sendSignal: (to, toLink, d) => this.signal(page, to, toLink, d),
      hears: () => page.hears,
      events: {
        onState: (s, v) => page.frames.push({ slot: s, bytes: Array.from(new Uint8Array(v.buffer as ArrayBuffer, v.byteOffset, v.byteLength)) }),
        onText: (s, text) => page.texts.push({ slot: s, text }),
        onChange: () => { page.changes++; },
      },
    });
    this.pages.push(page);
    page.mesh.setRoomOpen(true);
    return page;
  }

  remove(page: Page): void {
    this.pages.splice(this.pages.indexOf(page), 1);
  }

  private signal(from: Page, to: number, toLink: number, d: SignalData): void {
    expect(pickSignalData(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(JSON.stringify({ t: 'signal', to, link: toLink, d }).length).toBeLessThanOrEqual(MAX_SIGNAL_BYTES);
    this.signals.push({ from: from.slot, to, d });
    if (!from.connected || this.lose(d)) return;
    this.timers.set(() => {
      const target = this.pages.find((p) => p.slot === to && p.link === toLink && p.connected);
      if (target && this.pages.includes(from)) target.mesh.onSignal(from.slot, from.link, d);
    }, 2 * this.roomMs);
  }

  /** The room's player list to everybody connected (after the room's delay, in order). */
  announce(): void {
    const players = this.pages.map((p) => ({ id: p.slot, link: p.link, connected: p.connected }) as PlayerInfo);
    for (const p of this.pages) if (p.connected) this.timers.set(() => p.mesh.update(p.slot, players), this.roomMs);
  }

  phases(): (string | null)[][] {
    return this.pages.map((p) => this.pages.map((q) => (p === q ? '-' : p.mesh.phase(q.slot))));
  }
  offers(): number { return this.signals.filter((s) => s.d.k === 'offer').length; }
}

const allOpen = (w: World) => w.phases().every((row) => row.every((x) => x === '-' || x === 'open'));

describe('links between players', () => {
  let w: World;
  beforeEach(() => { w = new World(); });

  it('two players connect: one offer from the lower slot, both see it open', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    expect(a.mesh.phase(1)).toBe('open');
    expect(b.mesh.phase(0)).toBe('open');
    expect(w.signals.filter((s) => s.d.k === 'offer')).toEqual([{ from: 0, to: 1, d: expect.anything() }]);
    expect(w.signals.filter((s) => s.d.k === 'answer').map((s) => s.from)).toEqual([1]);
    expect(w.rtc.openCount).toBe(2);
  });

  it('8 players at once: all 28 pairs connect, with one connection per pair and few messages', async () => {
    for (let i = 0; i < 8; i++) w.add(i);
    w.announce();
    await w.timers.advance(3000);
    expect(allOpen(w)).toBe(true);
    expect(w.rtc.openCount).toBe(56);
    // One description and one or two candidate messages per side and pair: far under the room's burst of 80.
    for (const p of w.pages) expect(w.signals.filter((s) => s.from === p.slot).length).toBeLessThanOrEqual(7 * 3);
  });

  it('useless TCP candidates are not sent, and candidates of one moment share a message', async () => {
    w.add(0); w.add(1);
    w.announce();
    await w.timers.advance(1500);
    const ice = w.signals.flatMap((s) => (s.from === 0 && s.d.k === 'ice' ? [s.d.c.map((c) => c.s)] : []));
    expect(ice).toHaveLength(1);
    expect(ice[0]).toHaveLength(2);
    expect(ice[0].join()).not.toContain('tcp');
  });

  it('works when each way through the room takes 2.8 s', async () => {
    w.roomMs = 1400;
    w.add(0); w.add(1);
    w.announce();
    await w.timers.advance(12_000);
    expect(allOpen(w)).toBe(true);
    expect(w.offers()).toBe(1);
  });

  it('candidates that arrive before the description are kept, and other attempts\' are ignored', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(110);
    const c = { s: 'candidate:9 1 udp 1 host.local 1 typ host', mid: '0', line: 0 };
    a.mesh.onSignal(1, b.link, { k: 'ice', n: 1, c: [c] }); // before b's answer
    a.mesh.onSignal(1, b.link, { k: 'ice', n: 9, c: [{ ...c, s: 'candidate:8 1 udp 1 host.local 1 typ host' }] });
    await w.timers.advance(1500);
    const pc = [...w.rtc.peers.values()].at(-2)!;
    expect(pc.candidates.map((x) => x.candidate)).toContain(c.s);
    expect(pc.candidates.map((x) => x.candidate).join()).not.toContain('candidate:8');
    expect(allOpen(w)).toBe(true);
  });

  it('messages travel both ways on both channels, stamped with the sender\'s slot', async () => {
    const [a, b] = [w.add(3), w.add(5)];
    w.announce();
    await w.timers.advance(1500);
    expect(a.mesh.sendState(5, new Uint8Array([200, 1, 2]).buffer)).toBe(true);
    expect(b.mesh.sendText(3, 'hi')).toBe(true);
    expect(a.mesh.sendState(4, new ArrayBuffer(3))).toBe(false);
    await w.timers.advance(50);
    expect(b.frames).toEqual([{ slot: 3, bytes: [200, 1, 2] }]);
    expect(a.texts).toEqual([{ slot: 5, text: 'hi' }]);
  });

  it('heartbeats give the round trip and the difference between the clocks', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    b.clockOffset = 140;
    w.rtc.delayMs = 12;
    w.announce();
    await w.timers.advance(3000);
    expect(a.mesh.rttMs(1)).toBeCloseTo(24, 5);
    expect(a.mesh.clockDiffMs(1)).toBeCloseTo(140, 5);
    expect(b.mesh.clockDiffMs(0)).toBeCloseTo(-140, 5);
  });

  it('each side is told whether the other hears it directly', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    expect(a.mesh.hearsUsAt(1)).toBe(-Infinity);
    b.hears = true;
    await w.timers.advance(HEARTBEAT_MS + 20);
    expect(w.timers.now - a.mesh.hearsUsAt(1)).toBeLessThan(HEARTBEAT_MS + 20);
    b.hears = false;
    b.mesh.heartbeat(0); // at once, not at the next one
    await w.timers.advance(15);
    expect(a.mesh.hearsUsAt(1)).toBe(-Infinity);
  });
});

describe('links: a reload, somebody else, leaving', () => {
  let w: World;
  beforeEach(() => { w = new World(); });

  it.each([[0, 'the offering'], [1, 'the answering']])('a reload of slot %i (%s side) gives a new link; the old one is closed', async (slot) => {
    w.add(0); w.add(1);
    w.announce();
    await w.timers.advance(1500);
    const old = w.pages.find((p) => p.slot === slot)!;
    w.rtc.silentClose = true; // a page that is gone says nothing
    old.mesh.close();
    w.remove(old);
    const fresh = w.add(slot);
    w.announce();
    await w.timers.advance(1500);
    expect(allOpen(w)).toBe(true);
    expect(w.rtc.openCount).toBe(2);
    expect(fresh.mesh.sendState(1 - slot, new Uint8Array([9]).buffer)).toBe(true);
    await w.timers.advance(20);
    expect(w.pages.find((p) => p.slot !== slot)!.frames).toEqual([{ slot, bytes: [9] }]);
  });

  it('an introduction for the page that was there before is ignored', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    const pcs = w.rtc.peers.size;
    b.mesh.onSignal(0, a.link + 50, { k: 'offer', n: 99, sdp: 'v=0\r\no=- 1 2\r\nm=application 9 x\r\n' });
    await w.timers.advance(100);
    expect(w.rtc.peers.size).toBe(pcs);
    expect(allOpen(w)).toBe(true);
  });

  it('a player who leaves the list is let go; one who is only disconnected keeps the link', async () => {
    const [a, b, c] = [w.add(0), w.add(1), w.add(2)];
    w.announce();
    await w.timers.advance(1500);
    b.connected = false;
    w.announce();
    await w.timers.advance(500);
    expect(a.mesh.phase(1)).toBe('open');
    w.remove(b);
    w.announce();
    await w.timers.advance(500);
    expect(a.mesh.phase(1)).toBeNull();
    expect(c.mesh.phase(1)).toBeNull();
    expect(a.mesh.phase(2)).toBe('open');
  });

  it('a page without direct connections in the list is left alone', async () => {
    const a = w.add(0);
    a.mesh.update(0, [{ id: 0, link: a.link, connected: true }, { id: 1, connected: true }] as PlayerInfo[]);
    await w.timers.advance(1500);
    expect(a.mesh.phase(1)).toBeNull();
    expect(w.signals).toEqual([]);
    expect(w.rtc.peers.size).toBe(0);
  });

  it('close() ends every link, also on the other side, and nothing starts again', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    b.mesh.close();
    b.connected = false;
    await w.timers.advance(100);
    expect(a.mesh.phase(1)).toBe('idle');
    b.mesh.update(1, []);
    b.mesh.setRoomOpen(true);
    const signals = w.signals.length;
    a.mesh.close();
    await w.timers.advance(120_000);
    expect(w.signals).toHaveLength(signals);
    expect(w.rtc.openCount).toBe(0);
    expect(w.timers.size).toBe(0);
  });
});

describe('links: failing and trying again', () => {
  let w: World;
  beforeEach(() => { w = new World(); });

  it('a pair that cannot connect is tried again with growing pauses, one connection at a time', async () => {
    const a = w.add(0);
    w.add(1);
    w.rtc.blocked = true;
    w.announce();
    await w.timers.advance(ATTEMPT_TIMEOUT_MS + 200);
    expect(a.mesh.failures(1)).toBe(1);
    expect(a.mesh.phase(1)).toBe('idle');
    await w.timers.advance(5 * 60_000);
    // 20 s a try and pauses up to a minute: about a try every 80 s in the end.
    expect(w.offers()).toBeGreaterThanOrEqual(5);
    expect(w.offers()).toBeLessThanOrEqual(8);
    expect(w.rtc.openCount).toBeLessThanOrEqual(2);
    w.rtc.blocked = false;
    await w.timers.advance(ATTEMPT_TIMEOUT_MS + RETRY_PAUSES_MS[4] + 2000);
    expect(allOpen(w)).toBe(true);
  });

  it('a lost offer or answer only costs one try', async () => {
    w.add(0); w.add(1);
    let lost = 0;
    w.lose = (d) => d.k === 'answer' && lost++ === 0;
    w.announce();
    await w.timers.advance(ATTEMPT_TIMEOUT_MS + RETRY_PAUSES_MS[0] + 2000);
    expect(allOpen(w)).toBe(true);
    expect(w.offers()).toBe(2);
  });

  it('a network that goes silent is noticed on both sides, and the link comes back when the network does', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    w.rtc.dead = w.rtc.blocked = w.rtc.silentClose = true;
    await w.timers.advance(LINK_SILENT_MS + HEARTBEAT_MS + 100);
    expect(a.mesh.phase(1)).not.toBe('open');
    expect(b.mesh.phase(0)).not.toBe('open');
    w.rtc.dead = w.rtc.blocked = false;
    await w.timers.advance(ATTEMPT_TIMEOUT_MS + 8000);
    expect(allOpen(w)).toBe(true);
  });

  it('a link survives the loss of the room connection, and an unfinished try starts over when the room is back', async () => {
    const [a, b, c] = [w.add(0), w.add(1), w.add(2)];
    w.lose = (d) => d.k === 'answer' && c.connected && w.timers.now < 5000 && w.signals.at(-1)!.from === 2;
    w.announce();
    await w.timers.advance(2000);
    expect(a.mesh.phase(1)).toBe('open');
    expect(a.mesh.phase(2)).toBe('connecting');
    a.mesh.setRoomOpen(false);
    await w.timers.advance(4000);
    expect(a.mesh.phase(1)).toBe('open');
    a.mesh.setRoomOpen(true);
    await w.timers.advance(1500);
    expect(a.mesh.phase(2)).toBe('open');
    expect(b.mesh.phase(0)).toBe('open');
  });

  it('a browser that cannot make connections, or a description too long for the room, leaves the pair unconnected without an error', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.rtc.sdpExtra = 'a=x\r\n'.repeat(900);
    w.announce();
    await w.timers.advance(3000);
    expect(a.mesh.phase(1)).toBe('idle');
    expect(b.mesh.phase(0)).toBe('idle');
    expect(w.signals).toEqual([]);
    const broken = new LinkMesh({
      createPeer: () => { throw new Error('no WebRTC here'); }, localNow: () => 0, timers: w.timers, sendSignal: () => {}, hears: () => false,
      clock: { now: () => 0, synced: false, rttMs: 0, addSample: () => {} }, events: { onState: () => {}, onText: () => {}, onChange: () => {} },
    });
    broken.setRoomOpen(true);
    broken.update(0, [{ id: 1, link: 5, connected: true }] as PlayerInfo[]);
    expect(broken.phase(1)).toBe('idle');
    broken.close();
  });
});

describe('links: what another player sends is not trusted', () => {
  let w: World;
  beforeEach(() => { w = new World(); });

  it('an offer from the higher slot, an audio offer and a second answer are ignored', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    const pc = w.rtc.create() as unknown as { id: number };
    const sdp = `v=0\r\no=- ${pc.id} 2\r\nm=application 9 x\r\n`;
    const count = () => w.rtc.peers.size;
    w.lose = () => true;
    w.announce();
    await w.timers.advance(200);
    const before = count();
    a.mesh.onSignal(1, b.link, { k: 'offer', n: 5, sdp });
    b.mesh.onSignal(0, a.link, { k: 'offer', n: 5, sdp: sdp + 'm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n' });
    b.mesh.onSignal(0, a.link, { k: 'offer', n: 6, sdp: 'v=0\r\n' });
    await w.timers.advance(50);
    expect(count()).toBe(before);
    a.mesh.onSignal(1, b.link, { k: 'answer', n: 1, sdp });
    a.mesh.onSignal(1, b.link, { k: 'answer', n: 1, sdp: 'garbage\r\nm=application 9 x\r\n' });
    await w.timers.advance(50);
    expect(a.mesh.phase(1)).toBe('connecting');
  });

  it('a description the browser refuses ends that try only', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.lose = () => true;
    w.announce();
    await w.timers.advance(200);
    a.mesh.onSignal(1, b.link, { k: 'answer', n: 1, sdp: 'garbage\r\nm=application 9 x\r\n' });
    await w.timers.advance(50);
    expect(a.mesh.failures(1)).toBe(1);
    w.lose = () => false;
    await w.timers.advance(3000);
    expect(allOpen(w)).toBe(true);
  });

  it('malformed heartbeats and unknown messages do no harm; a made-up answer changes no measurement', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(3000);
    const rtt = a.mesh.rttMs(1);
    const pong = new DataView(new ArrayBuffer(12));
    pong.setUint8(0, LINK_PONG);
    for (const no of [0, 1, 4, 60_000]) { pong.setUint16(2, no, true); pong.setFloat64(4, 5e12, true); b.mesh.sendState(0, pong.buffer as ArrayBuffer); }
    for (const bytes of [[], [LINK_PING], [LINK_PING, 1, 2, 3, 4, 5], [LINK_PONG, 1]]) b.mesh.sendState(0, new Uint8Array(bytes).buffer);
    await w.timers.advance(100);
    expect(a.mesh.rttMs(1)).toBeCloseTo(rtt, 5);
    expect(a.mesh.clockDiffMs(1)).toBeCloseTo(0, 5);
    expect(a.frames).toEqual([]);
    expect(a.mesh.phase(1)).toBe('open');
  });

  it('more than the message rate is dropped; a flood closes the link for good, until that page is replaced', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(3000);
    const msg = new Uint8Array([200]).buffer;
    for (let i = 0; i < 3 * MAX_LINK_MESSAGES; i++) b.mesh.sendState(0, msg);
    await w.timers.advance(20);
    expect(a.frames.length).toBeLessThanOrEqual(MAX_LINK_MESSAGES);
    expect(a.mesh.phase(1)).toBe('open');
    for (let i = 0; i < FLOOD_MESSAGES + 1; i++) b.mesh.sendState(0, msg);
    await w.timers.advance(20);
    expect(a.mesh.phase(1)).toBe('blocked');
    await w.timers.advance(120_000);
    expect(a.mesh.phase(1)).toBe('blocked');
    expect(a.mesh.sendState(1, msg)).toBe(false);
    w.remove(b);
    w.add(1);
    w.announce();
    await w.timers.advance(3000);
    expect(a.mesh.phase(1)).toBe('open');
  });

  it('a flood of offers makes only a few connections and answers, and an honest one still gets through', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.lose = () => true;
    w.announce();
    await w.timers.advance(200);
    const sdp = w.signals.find((s) => s.d.k === 'offer')!.d as { sdp: string };
    const before = w.rtc.peers.size;
    w.signals.length = 0;
    for (let i = 0; i < 200; i++) {
      b.mesh.onSignal(0, a.link, { k: 'offer', n: 10 + i, sdp: sdp.sdp });
      await w.timers.advance(50);
    }
    expect(w.rtc.peers.size - before).toBeLessThanOrEqual(8); // 10 s of it
    expect(w.signals.filter((s) => s.from === 1).length).toBeLessThanOrEqual(24);
    w.lose = () => false;
    w.remove(a);
    w.add(0);
    w.announce();
    await w.timers.advance(45_000);
    expect(allOpen(w)).toBe(true);
  });

  it('a player who comes back as a new page again and again costs us only a few connections', async () => {
    w.add(0);
    for (let i = 0; i < 60; i++) {
      const b = w.add(1);
      w.announce();
      await w.timers.advance(200);
      w.remove(b);
    }
    expect(w.offers()).toBeLessThanOrEqual(9); // 12 s of it
    w.add(1);
    w.announce();
    await w.timers.advance(12_000);
    expect(allOpen(w)).toBe(true);
  });

  it('candidates beyond the limit are ignored, before and after the description', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.rtc.blocked = true;
    w.announce();
    await w.timers.advance(1500);
    expect(b.mesh.phase(0)).toBe('connecting');
    const pc = [...w.rtc.peers.values()].at(-1)!;
    const n = (w.signals.find((s) => s.d.k === 'offer')!.d as { n: number }).n;
    for (let i = 0; i < 40; i++) b.mesh.onSignal(0, a.link, { k: 'ice', n, c: Array.from({ length: 8 }, (_, k) => ({ s: `candidate:${i}${k} 1 udp 1 host.local 1 typ host`, mid: '0', line: 0 })) });
    await w.timers.advance(10);
    expect(pc.candidates.length).toBeGreaterThan(8);
    expect(pc.candidates.length).toBeLessThanOrEqual(32);
  });

  it.each(['state', 'sure', 'text'])('one message far over any real size closes the link for good (%s)', async (how) => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(3000);
    if (how === 'text') b.mesh.sendText(0, 'x'.repeat(3000));
    else b.mesh[how === 'state' ? 'sendState' : 'sendSure'](0, new ArrayBuffer(3000));
    await w.timers.advance(20);
    expect(a.mesh.phase(1)).toBe('blocked');
    expect(a.frames).toEqual([]);
    expect(a.texts).toEqual([]);
  });

  it('what must arrive is not lost among positions that piled up while this page hung', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(3000);
    for (let i = 0; i < 2 * MAX_LINK_MESSAGES; i++) b.mesh.sendState(0, new Uint8Array([200]).buffer);
    b.mesh.sendText(0, 'crash');
    b.mesh.sendSure(0, new Uint8Array([201]).buffer);
    await w.timers.advance(20);
    expect(a.texts.map((t) => t.text)).toEqual(['crash']);
    expect(a.frames.some((f) => f.bytes[0] === 201)).toBe(true);
    for (let i = 0; i < 100; i++) b.mesh.sendText(0, 'more');
    await w.timers.advance(20);
    expect(a.texts.length).toBeLessThan(15); // (but no way around the limit either)
  });

  it('a long text is dropped', async () => {
    const [a, b] = [w.add(0), w.add(1)];
    w.announce();
    await w.timers.advance(1500);
    b.mesh.sendText(0, 'x'.repeat(2000));
    b.mesh.sendText(0, 'ok');
    await w.timers.advance(50);
    expect(a.texts).toEqual([{ slot: 1, text: 'ok' }]);
  });
});

it('the prefix the room looks for is how a signal is written', () => {
  expect(JSON.stringify({ t: 'signal', to: 1, link: 2, d: { k: 'echo', n: 1 } }).startsWith(SIGNAL_PREFIX)).toBe(true);
});
