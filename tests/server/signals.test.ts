// Phase 5, step 1: introductions. Players pass WebRTC offers, answers and candidates to one another through
// the room. The room stamps the sender, checks size, shape and rate, and never stores or logs what they say.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAVE_COALESCE_MS, SIGNAL_BURST, SIGNALS_PER_SECOND } from '../../server/room';
import {
  MAX_CONTROL_BYTES, MAX_CONTROLS_PER_SECOND, MAX_SIGNAL_BYTES, MAX_SIGNAL_CANDIDATES, type CrashReport, type SignalData,
} from '../../src/net/protocol';
import { Harness, Sock, expectClosed, frame } from './harness';

/** What a browser sends for data channels only (about 540 bytes with the envelope). */
const SDP = `v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n${'a=x-pad:0123456789\r\n'.repeat(15)}`;
const offer = (n = 1, sdp = SDP): SignalData => ({ k: 'offer', n, sdp });
const answer = (n = 1): SignalData => ({ k: 'answer', n, sdp: SDP });
const cand = (i = 0) => ({ s: `candidate:${i} 1 udp 2113937151 host.local 54321 typ host generation 0 ufrag abcd network-cost 999`, mid: '0', line: 0 });
const ice = (count = 1, n = 1): SignalData => ({ k: 'ice', n, c: Array.from({ length: count }, (_, i) => cand(i)) });

const linkOf = (i: number) => 1000 + i;
/** n players in the lobby, each with link id linkOf(slot), their sent lists cleared. */
function linked(h: Harness, n: number): Sock[] {
  const socks = Array.from({ length: n }, (_, i) => h.join(`p${i}`, { link: linkOf(i) }));
  for (const s of socks) s.clear();
  return socks;
}
const signal = (h: Harness, s: Sock, to: unknown, d: unknown, link: unknown = linkOf(to as number)) => h.send(s, { t: 'signal', to, link, d });

const CRASH: CrashReport = {
  px: 1.5, py: 0.6, pz: 100, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0, dx: 0, dy: 0, dz: 1,
};

afterEach(() => vi.restoreAllMocks());

describe('introductions: delivery', () => {
  it('an offer, an answer and candidates reach only the player they are for, stamped with the sender', () => {
    const h = new Harness();
    const [a, b, c] = linked(h, 3);
    signal(h, a, 1, offer(7));
    signal(h, b, 0, answer(7));
    signal(h, a, 1, ice(3, 7));
    expect(b.all('signal')).toEqual([
      { t: 'signal', from: 0, link: linkOf(0), d: offer(7) },
      { t: 'signal', from: 0, link: linkOf(0), d: ice(3, 7) },
    ]);
    expect(a.all('signal')).toEqual([{ t: 'signal', from: 1, link: linkOf(1), d: answer(7) }]);
    expect(c.sent).toEqual([]);
  });

  it('works during a run too, from any role', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    h.send(b, { t: 'role', role: 'spectator' });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.phase).toBe('running');
    for (const s of [a, b]) s.clear();
    signal(h, b, 0, { k: 'again', n: 2 });
    expect(a.all('signal')).toEqual([{ t: 'signal', from: 1, link: linkOf(1), d: { k: 'again', n: 2 } }]);
  });

  it('the player list shows each page\'s link id; a client without one is listed without', () => {
    const h = new Harness();
    linked(h, 2);
    h.join('old');
    expect(h.room.snapshot()?.players.map((p) => p.link)).toEqual([linkOf(0), linkOf(1), undefined]);
  });

  it('the echo that measures a relayed pair comes back', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    signal(h, a, 1, { k: 'echo', n: 3 });
    signal(h, b, 0, { k: 'back', n: 3 });
    expect(b.last('signal')?.d).toEqual({ k: 'echo', n: 3 });
    expect(a.last('signal')?.d).toEqual({ k: 'back', n: 3 });
  });
});

describe('abuse: who may introduce themselves to whom', () => {
  it('a spoofed sender is ignored: the room writes the real slot and link id', () => {
    const h = new Harness();
    const [, b, c] = linked(h, 3);
    h.send(c, { t: 'signal', to: 1, link: linkOf(1), from: 0, d: { ...offer(), from: 0, extra: 'x' } });
    expect(b.all('signal')).toEqual([{ t: 'signal', from: 2, link: linkOf(2), d: offer() }]);
  });

  it.each([
    ['yourself', 0], ['an empty slot', 5], ['a slot that does not exist', 8], ['a negative slot', -1], ['a fraction', 0.5],
    ['text', '1'], ['nothing', undefined],
  ])('to %s: nobody hears it, the socket stays open', (_what, to) => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    signal(h, a, to, offer(), linkOf(0));
    expect(b.sent).toEqual([]);
    expect(a.all('signal')).toEqual([]);
    expect(a.closed).toBeNull();
  });

  it('a message for an old page does not reach the new one in the same slot', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    h.drop(b);
    const again = h.join('p1', { link: 777 }); // a reload: same player, same slot, new page
    expect(again.last('welcome')?.you).toBe(1);
    again.clear();
    signal(h, a, 1, offer(1), linkOf(1));
    expect(again.all('signal')).toEqual([]);
    signal(h, a, 1, offer(2), 777);
    expect(again.all('signal')).toHaveLength(1);
  });

  it('a message for a player who left does not reach the newcomer in that slot', () => {
    const h = new Harness();
    const [a] = linked(h, 2);
    h.send(a, { t: 'remove', id: 1 });
    const other = h.join('someone-else', { link: 4242 });
    expect(other.last('welcome')?.you).toBe(1);
    other.clear();
    signal(h, a, 1, offer(), linkOf(1));
    expect(other.all('signal')).toEqual([]);
  });

  it('a disconnected player gets nothing', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    h.drop(b);
    b.clear();
    signal(h, a, 1, offer());
    expect(b.sent).toEqual([]);
  });

  it('a page without a link id can neither send nor receive', () => {
    const h = new Harness();
    const a = h.join('a', { link: linkOf(0) });
    const old = h.join('old');
    a.clear(); old.clear();
    signal(h, old, 0, offer());
    signal(h, a, 1, offer(), 0);
    expect(a.all('signal')).toEqual([]);
    expect(old.all('signal')).toEqual([]);
  });

  it('before the hello it closes the socket, like anything else', () => {
    const h = new Harness();
    linked(h, 1);
    const s = h.connect();
    signal(h, s, 0, offer());
    expectClosed(s, 'BAD_MESSAGE');
  });

  it.each([['a string', '12'], ['negative', -1], ['a fraction', 1.5], ['too large', 2 ** 32]])('a hello with a link id that is %s is refused', (_what, link) => {
    const h = new Harness();
    const s = h.connect();
    h.hello(s, { link });
    expectClosed(s, 'BAD_MESSAGE');
  });
});

describe('abuse: size and shape', () => {
  it('an offer with its candidates may be larger than other control messages', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    const big = offer(1, SDP + 'a=x-pad:0123456789\r\n'.repeat(60));
    expect(JSON.stringify(big).length).toBeGreaterThan(MAX_CONTROL_BYTES);
    signal(h, a, 1, big);
    expect(b.all('signal')).toHaveLength(1);
    expect(a.closed).toBeNull();
  });

  it('an oversized one is dropped; the player stays in the room', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    signal(h, a, 1, offer(1, 'x'.repeat(MAX_SIGNAL_BYTES)));
    expect(b.sent).toEqual([]);
    expect(a.sent).toEqual([]);
    expect(a.closed).toBeNull();
  });

  it('a non-signal cannot use the larger limit by its first letters', () => {
    const h = new Harness();
    const [a] = linked(h, 1);
    h.send(a, `{"t":"signal","pad":"${'x'.repeat(2000)}","t":"horn"}`);
    expect(a.closed).toBeNull(); // dropped as a malformed signal: never handled as a horn
    h.send(a, `{"t":"horn","pad":"${'x'.repeat(2000)}"}`);
    expectClosed(a, 'BAD_MESSAGE');
  });

  it.each<[string, unknown]>([
    ['no data', undefined], ['null', null], ['an array', []], ['an unknown kind', { k: 'bye', n: 1 }], ['no attempt number', { k: 'offer', sdp: SDP }],
    ['a negative attempt number', { k: 'again', n: -1 }], ['an sdp that is no text', { k: 'offer', n: 1, sdp: 5 }], ['an empty sdp', { k: 'offer', n: 1, sdp: '' }],
    ['control characters in the sdp', { k: 'offer', n: 1, sdp: 'v=0\u0000' }], ['candidates that are no list', { k: 'ice', n: 1, c: 'x' }],
    ['no candidates', { k: 'ice', n: 1, c: [] }], ['too many candidates', ice(MAX_SIGNAL_CANDIDATES + 1)],
    ['a candidate without text', { k: 'ice', n: 1, c: [{ mid: '0', line: 0 }] }],
    ['a candidate with a long mid', { k: 'ice', n: 1, c: [{ s: 'candidate:1', mid: 'm'.repeat(40), line: 0 }] }],
    ['a candidate with a bad line', { k: 'ice', n: 1, c: [{ s: 'candidate:1', mid: null, line: -1 }] }],
  ])('malformed (%s): dropped', (_what, d) => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    signal(h, a, 1, d);
    expect(b.sent).toEqual([]);
    expect(a.closed).toBeNull();
  });
});

describe('abuse: rate', () => {
  it('8 players joining at once, each with 7 offers or answers and 4 candidate messages a pair: nobody is closed, nothing is lost', () => {
    const h = new Harness();
    const socks = linked(h, 8);
    let sent = 0;
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
          if (i === j) continue;
          signal(h, socks[i], j, round === 0 ? (i < j ? offer() : answer()) : ice(2));
          sent++;
        }
      }
      h.advance(150);
    }
    for (const s of socks) expect(s.closed).toBeNull();
    expect(socks.reduce((n, s) => n + s.all('signal').length, 0)).toBe(sent);
  });

  it('a burst is limited, and a sustained flood closes the socket', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    for (let i = 0; i < SIGNAL_BURST + 40; i++) signal(h, a, 1, ice());
    expect(b.all('signal')).toHaveLength(SIGNAL_BURST);
    expect(a.closed).toBeNull();
    for (let s = 0; s < 6 && !a.closed; s++) {
      for (let i = 0; i < 4 * SIGNALS_PER_SECOND; i++) { h.advance(1000 / (4 * SIGNALS_PER_SECOND)); signal(h, a, 1, ice()); }
    }
    expectClosed(a, 'RATE_LIMITED');
  });

  it('introductions use up none of the allowance of other controls: pings and a crash still get through', () => {
    const h = new Harness();
    const [a, b] = linked(h, 2);
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    h.toT0();
    h.advance(3000);
    h.frameFrom(a, frame());
    for (const s of [a, b]) s.clear();
    for (let i = 0; i < SIGNAL_BURST + 5; i++) signal(h, a, 1, ice());
    for (let i = 0; i < 2 * MAX_CONTROLS_PER_SECOND - 1; i++) h.send(a, { t: 'ping', t1: i });
    expect(a.all('pong')).toHaveLength(2 * MAX_CONTROLS_PER_SECOND - 1);
    h.send(a, { t: 'crash', runMs: 3000, state: CRASH });
    expect(b.all('event')).toHaveLength(1);
  });
});

describe('introductions leave no trace', () => {
  it('no storage write, no alarm, no broadcast, no sign of life, and nothing in the saved room or the attachments', () => {
    const h = new Harness();
    const socks = linked(h, 3);
    h.advance(SAVE_COALESCE_MS + 1);
    h.send(socks[0], { t: 'ping', t1: 1 }); // flushes a coalesced save, if one was waiting
    for (const s of socks) s.clear();
    const before = { writes: h.writes, alarms: h.setAlarms, attachments: h.attachments };
    for (let i = 0; i < 20; i++) { h.advance(200); signal(h, socks[0], 1, offer(i)); signal(h, socks[1], 0, ice(2, i)); }
    expect({ writes: h.writes, alarms: h.setAlarms, attachments: h.attachments }).toEqual(before);
    expect(socks[2].sent).toEqual([]);
    expect(socks[0].all('room')).toEqual([]);
    const kept = JSON.stringify(h.stored) + JSON.stringify(socks.map((s) => s.attachment));
    expect(kept).not.toContain('candidate');
    expect(kept).not.toContain('webrtc-datachannel');
  });

  it('nothing is written to the log, not even for a malformed one', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const h = new Harness();
    const [a] = linked(h, 2);
    signal(h, a, 1, offer());
    signal(h, a, 1, { k: 'offer', n: 1, sdp: 5 });
    signal(h, a, 1, offer(1, 'x'.repeat(MAX_SIGNAL_BYTES)));
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('after a hibernation wake the link ids are still known and introductions go on', () => {
    const h = new Harness();
    const socks = linked(h, 2);
    h.advance(SAVE_COALESCE_MS + 1);
    h.send(socks[0], { t: 'ping', t1: 1 }); // saves the second join, which was coalesced
    h.hibernate(socks);
    signal(h, socks[0], 1, offer());
    expect(socks[1].all('signal')).toHaveLength(1);
    expect(h.player(0)?.link).toBe(linkOf(0));
  });

  it('a reload that brings a new link id is told to the others and costs no more writes than a reload without', () => {
    const run = (links: boolean) => {
      const h = new Harness();
      const a = h.join('p0', links ? { link: 1 } : {});
      let b = h.join('p1', links ? { link: 2 } : {});
      for (let i = 0; i < 5; i++) { h.advance(1500); h.drop(b); h.advance(500); b = h.join('p1', links ? { link: 10 + i } : {}); }
      return { writes: h.writes, link: a.last('room')?.room.players[1].link };
    };
    expect(run(true).writes).toBe(run(false).writes);
    expect(run(true).link).toBe(14);
  });
});
