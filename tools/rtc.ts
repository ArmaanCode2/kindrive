// Real WebRTC for the bots (P5): werift, a WebRTC implementation in plain JavaScript, behind the browser's
// interface, with a bad network on top: a share of the messages on lossy channels is lost, some of the others come
// late and so overtake each other. Development only: the game uses the browser's own WebRTC.
import { RTCPeerConnection as WeriftPeer } from 'werift';
import { Rng } from '../src/core/prng';
import { ICE_SERVERS } from '../src/net/links';

export interface LinkFaults {
  /** Share of lossy messages lost, 0..1. */
  loss: number;
  /** Share delayed by up to `lateMs` more than the rest. */
  late: number;
  lateMs: number;
  seed: number;
}

/** What the bots' links lose: 1% to 3%, more for every second bot, and 5% arrive up to 80 ms late. */
export const botLinkFaults = (i: number): LinkFaults => ({ loss: i % 2 === 1 ? 0.03 : 0.01, late: 0.05, lateMs: 80, seed: 500 + i });

/** Makes werift connections with these faults on what they send. `lost` counts the messages dropped. */
export function weriftPeers(f: LinkFaults, lost: { n: number; of: number } = { n: 0, of: 0 }): () => RTCPeerConnection {
  const rng = new Rng(f.seed);
  return () => {
    const pc = new WeriftPeer({ iceServers: ICE_SERVERS.map((s) => ({ urls: s.urls })) }) as unknown as RTCPeerConnection;
    const create = pc.createDataChannel.bind(pc);
    pc.createDataChannel = (label, init) => {
      const ch = create(label, init);
      if (init?.maxRetransmits !== 0) return ch;
      const send = ch.send.bind(ch) as (d: ArrayBuffer) => void;
      ch.send = (data: unknown) => {
        lost.of++;
        if (rng.next() < f.loss) {
          lost.n++;
          return;
        }
        const copy = (data as ArrayBuffer).slice(0); // (the caller reuses its buffer, and werift may keep ours)
        if (rng.next() >= f.late) return send(copy);
        setTimeout(() => {
          try { if (ch.readyState === 'open') send(copy); } catch { /* closed meanwhile */ }
        }, rng.range(1, f.lateMs));
      };
      return ch;
    };
    return pc;
  };
}
