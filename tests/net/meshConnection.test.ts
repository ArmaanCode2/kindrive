// The connection the game uses: the room socket plus direct links. Here against the REAL room (server/room.ts,
// through the test harness) with a delay in between, and a fake RTCPeerConnection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomWorld, client } from './roomWorld';

describe('the game connection: room plus links', () => {
  let w: RoomWorld;
  beforeEach(() => { w = new RoomWorld(); });

  it('three players in the real room all connect to one another; the session never sees an introduction', async () => {
    const all = ['a', 'b', 'c'].map((n) => client(w, n));
    await w.advance(3000);
    for (const c of all) {
      for (let s = 0; s < 3; s++) if (s !== c.conn.you) expect(c.conn.mesh!.phase(s)).toBe('open');
      expect(c.messages.some((m) => m.t === 'signal')).toBe(false);
      expect(c.messages.some((m) => m.t === 'welcome')).toBe(true);
    }
  });

  it('without WebRTC it is the plain room connection: no link id, and nobody tries to connect to it', async () => {
    const [a, b] = [client(w, 'a'), client(w, 'b', false)];
    await w.advance(3000);
    expect(b.conn.mesh).toBeNull();
    expect(a.conn.mesh!.phase(1)).toBeNull();
    expect(w.hub.player(1)?.link).toBeUndefined();
    expect(w.sent.some((s) => typeof s.data === 'string' && s.data.includes('signal'))).toBe(false);
  });

  it('a lost room connection keeps the link and the link id; closing for good closes it on both sides', async () => {
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    await w.advance(2000);
    const link = w.hub.player(1)?.link;
    const pcs = w.rtc.peers.size;
    w.sockets[1].ws.cut();
    await w.advance(100);
    expect(b.conn.state).toBe('reconnecting');
    expect(a.conn.mesh!.phase(1)).toBe('open');
    await w.advance(4000);
    expect(b.conn.state).toBe('open');
    expect(w.hub.player(1)?.link).toBe(link);
    expect(w.rtc.peers.size).toBe(pcs);
    b.conn.close();
    await w.advance(500);
    expect(a.conn.mesh!.phase(1)).toBe('idle');
    expect(w.rtc.openCount).toBe(0);
  });

  it('8 players joining within a second: nobody is closed by the room, and all 28 pairs connect', async () => {
    w.roomMs = 600;
    const all = Array.from({ length: 8 }, (_, i) => client(w, `p${i}`));
    await w.advance(8000);
    for (const c of all) {
      expect(c.conn.state).toBe('open');
      for (let s = 0; s < 8; s++) if (s !== c.conn.you) expect(c.conn.mesh!.phase(s)).toBe('open');
    }
  });
});

describe('how each player is reached (the lobby lights and the console)', () => {
  let w: RoomWorld;
  let lines: string[];
  beforeEach(() => {
    w = new RoomWorld();
    lines = [];
    vi.spyOn(console, 'info').mockImplementation((line: string) => { lines.push(line); });
  });
  afterEach(() => vi.restoreAllMocks());

  it('direct with half the round trip; connecting while the first try runs; nothing for yourself or an empty slot', async () => {
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    w.rtc.delayMs = 14;
    w.rtc.openMs = 2000;
    await w.advance(700);
    expect(a.conn.linkInfo!(1)?.path).toBe('connecting');
    await w.advance(3000);
    expect(a.conn.linkInfo!(1)).toEqual({ path: 'direct', delayMs: 14 });
    expect(b.conn.linkInfo!(0)).toEqual({ path: 'direct', delayMs: 14 });
    expect(a.conn.linkInfo!(0)).toBeNull();
    expect(a.conn.linkInfo!(5)).toBeNull();
  });

  it('a pair that cannot connect turns to relayed after the first try, with the delay through the room', async () => {
    w.roomMs = 300;
    w.rtc.blocked = true;
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    await w.advance(35_000);
    for (const [c, other] of [[a, 1], [b, 0]] as const) {
      const info = c.conn.linkInfo!(other)!;
      expect(info.path).toBe('relayed');
      expect(info.delayMs).toBeCloseTo(600, -1); // there through the room: twice the way to it
    }
  });

  it('a player whose browser has no WebRTC is relayed at once', async () => {
    const [a, b] = [client(w, 'a'), client(w, 'b', false)];
    await w.advance(1500);
    expect(a.conn.linkInfo!(1)?.path).toBe('relayed');
    expect(b.conn.linkInfo!(0)?.path).toBe('relayed');
  });

  it('a player who lost the room is offline; back again, direct as before', async () => {
    const [a] = [client(w, 'a'), client(w, 'b')];
    await w.advance(1500);
    w.sockets[1].ws.cut();
    await w.advance(200);
    expect(a.conn.linkInfo!(1)?.path).toBe('offline');
    await w.advance(4000);
    expect(a.conn.linkInfo!(1)?.path).toBe('direct');
  });

  it('echoes cost little: only for relayed pairs, about one every 10 s, and a flood of them is not answered', async () => {
    w.rtc.blocked = true;
    const [a, b] = [client(w, 'a'), client(w, 'b')];
    await w.advance(30_000);
    w.sent.length = 0;
    await w.advance(20_000);
    const echoes = () => w.sent.filter((s) => typeof s.data === 'string' && s.data.includes('"echo"')).length;
    const backs = () => w.sent.filter((s) => typeof s.data === 'string' && s.data.includes('"back"')).length;
    expect(echoes()).toBeGreaterThanOrEqual(2);
    expect(echoes()).toBeLessThanOrEqual(6);
    w.sent.length = 0;
    const link = w.hub.player(0)!.link!;
    for (let i = 0; i < 40; i++) b.conn.sendControl({ t: 'signal', to: 0, link, d: { k: 'echo', n: 1000 + i } });
    await w.advance(1000);
    expect(backs()).toBeLessThanOrEqual(2);
    expect(a.conn.state).toBe('open');
  });

  it('the console gets the share of direct pairs, each delay and the clock difference, and no address', async () => {
    w.rtc.stats = new Map<string, unknown>(Object.entries({
      t: { type: 'transport', id: 't', selectedCandidatePairId: 'p' },
      p: { type: 'candidate-pair', id: 'p', localCandidateId: 'l', remoteCandidateId: 'r', currentRoundTripTime: 0.031, state: 'succeeded', nominated: true },
      l: { type: 'local-candidate', id: 'l', candidateType: 'srflx', protocol: 'udp', address: '203.0.113.7', ip: '203.0.113.7' },
      r: { type: 'remote-candidate', id: 'r', candidateType: 'prflx', protocol: 'udp', address: '198.51.100.9', ip: '198.51.100.9' },
    }));
    client(w, 'Ann');
    client(w, 'Ben');
    client(w, 'Cat', false);
    await w.advance(6000);
    const line = lines.filter((l) => l.startsWith('[links]') && l.includes('1 of 2 direct')).at(-1);
    expect(line).toBeDefined();
    expect(line).toMatch(/(Ann|Ben): direct \(srflx\/prflx, udp\), round trip 31 ms, clock difference -?\d+ ms/);
    expect(line).toMatch(/Cat: relayed/);
    expect(lines.join('\n')).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    expect(lines.length).toBeLessThanOrEqual(8);
  });

  it('a browser without usable statistics still logs the pair', async () => {
    client(w, 'Ann');
    client(w, 'Ben');
    await w.advance(6000);
    expect(lines.some((l) => /1 of 1 direct/.test(l) && /(Ann|Ben): direct, round trip 20 ms/.test(l))).toBe(true);
  });
});
