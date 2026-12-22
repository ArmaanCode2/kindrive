// The connection the game uses: the room socket plus direct links. Here against the REAL room (server/room.ts,
// through the test harness) with a delay in between, and a fake RTCPeerConnection.
import { beforeEach, describe, expect, it } from 'vitest';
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
