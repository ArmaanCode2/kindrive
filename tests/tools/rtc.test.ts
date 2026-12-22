// The bots' links are real WebRTC (werift) under the game's own link code: two pages in this process connect over
// the loopback network, exchange positions through the faulty layer, and notice when the other one leaves.
import { afterEach, expect, it } from 'vitest';
import { LinkMesh } from '../../src/net/links';
import type { PlayerInfo } from '../../src/net/protocol';
import { weriftPeers } from '../../tools/rtc';

const meshes: LinkMesh[] = [];
afterEach(() => { for (const m of meshes.splice(0)) m.close(); });

const until = async (cond: () => boolean, ms: number) => {
  const end = performance.now() + ms;
  while (!cond() && performance.now() < end) await new Promise((r) => setTimeout(r, 5));
  return cond();
};

it('two pages connect over real WebRTC, lose about the share they are told to, and get what must arrive', async () => {
  const got: number[] = [], texts: string[] = [];
  const lost = { n: 0, of: 0 };
  const make = (slot: number) => {
    const m: LinkMesh = new LinkMesh({
      createPeer: weriftPeers({ loss: 0.1, late: 0.2, lateMs: 20, seed: 9 + slot }, slot === 0 ? lost : undefined),
      localNow: () => performance.now(), hears: () => true,
      clock: { now: () => performance.now(), synced: true, rttMs: 0, addSample: () => {} },
      timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
      sendSignal: (to, _link, d) => { setTimeout(() => meshes[to]?.onSignal(slot, 100 + slot, d), 5); },
      events: { onState: (_s, v) => { got.push(v.getUint16(1)); }, onText: (_s, t) => texts.push(t), onChange: () => {} },
    });
    m.setRoomOpen(true);
    return m;
  };
  meshes.push(make(0), make(1));
  const players = [0, 1].map((id) => ({ id, link: 100 + id, connected: true }) as PlayerInfo);
  meshes.forEach((m, i) => m.update(i, players));
  expect(await until(() => meshes[0].phase(1) === 'open' && meshes[1].phase(0) === 'open', 15_000)).toBe(true);
  const frame = new DataView(new ArrayBuffer(44));
  frame.setUint8(0, 200);
  for (let i = 0; i < 400; i++) {
    frame.setUint16(1, i);
    meshes[0].sendState(1, frame.buffer as ArrayBuffer);
    if (i % 4 === 0) await new Promise((r) => setTimeout(r, 35)); // (under the receiver's message rate)
  }
  meshes[0].sendText(1, 'must arrive');
  await until(() => texts.length > 0 && got.length >= 400 - lost.n, 2000);
  expect(texts).toEqual(['must arrive']);
  expect(lost.n).toBeGreaterThan(20);
  expect(lost.n).toBeLessThan(65);
  expect(new Set(got).size).toBeGreaterThanOrEqual(395 - lost.n);
  expect(got.some((x, i) => i > 0 && x < got[i - 1])).toBe(true); // some overtook others
  expect(meshes[0].rttMs(1)).toBeLessThan(100);
  meshes[1].close();
  expect(await until(() => meshes[0].phase(1) !== 'open', 3000)).toBe(true);
}, 30_000);
