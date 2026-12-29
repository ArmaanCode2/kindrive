// Two Drivers: the pedals from page to page, against the real room: straight over the link, through the room without one, and to nobody else.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEDALS_ROOM_MS, type Pedals } from '../../src/game/pedals';
import { choiceOf } from '../../src/game/race';
import { PEDALS_BYTES } from '../../src/net/pedalFrames';
import { START_DELAY_MS } from '../../src/net/protocol';
import { RoomWorld, client, type Client } from './roomWorld';

describe('pedals on their way', () => {
  let w: RoomWorld;
  let all: Client[];
  const foot: Pedals = { throttle: 0, brake: 0, handbrake: false };
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    w = new RoomWorld();
    foot.throttle = foot.brake = 0;
    foot.handbrake = false;
  });
  afterEach(() => vi.restoreAllMocks());

  /** Ann steers, Ben has the pedals, the third rides in the back. */
  async function start(n = 2, links: (i: number) => boolean = () => true, mode: 'duo' | 'copilot' = 'duo'): Promise<void> {
    all = Array.from({ length: n }, (_, i) => client(w, `p${i}`, links(i)));
    await w.advance(3000);
    all.sort((a, b) => a.conn.you - b.conn.you); // (who comes at the same moment comes in any order)
    all[0].conn.sendControl({ t: 'race', race: choiceOf(mode, 5) });
    await w.advance(1000);
    for (const c of all) c.conn.sendControl({ t: 'ready', ready: true });
    await w.advance(500);
    expect(all[1].conn.room!.phase).toBe('running');
    expect(all[1].conn.room!.players[1].seat).toEqual({ car: 0, seat: 1 });
  }
  /** `who` presses, 60 pictures a second, for so long. */
  async function press(who: Client, ms: number, car = 0): Promise<void> {
    for (let t = 0; t < ms; t += 1000 / 60) { who.conn.sendPedals!(car, foot); await w.advance(1000 / 60); }
  }
  const throughRoom = (): number => w.sent.filter((s) => typeof s.data !== 'string' && s.data.byteLength === PEDALS_BYTES).length;

  it('over the link: twenty a second, a change at once, nothing through the room', async () => {
    await start(3);
    foot.throttle = 1;
    await press(all[1], 2000);
    const n = all[0].pedals.length;
    expect(n).toBeGreaterThanOrEqual(38); expect(n).toBeLessThanOrEqual(43);
    expect(all[0].pedals.every((p) => p.direct && p.throttle === 1)).toBe(true);
    const at = w.timers.now;
    foot.throttle = 0; foot.brake = 1;
    await press(all[1], 200);
    expect(all[0].pedals.find((p) => p.brake === 1)!.at - at).toBeLessThan(w.rtc.delayMs + 35);
    expect(throughRoom()).toBe(0);
    expect(all[2].pedals).toEqual([]);
  });

  it('a trigger that never rests: no closer together than 25 ms', async () => {
    await start();
    for (let i = 0; i < 120; i++) { foot.throttle = i / 120; await press(all[1], 1); }
    const n = all[0].pedals.length;
    expect(n).toBeGreaterThan(50); expect(n).toBeLessThanOrEqual(81);
  });

  it.each([['neither has links', [false, false]], ['the one who steers has none', [false, true]]] as const)('through the room, ten a second, when %s', async (_, links) => {
    await start(2, (i) => links[i]);
    foot.throttle = 1;
    await press(all[1], 2000);
    await w.advance(200);
    expect(throughRoom()).toBeGreaterThanOrEqual(18); expect(throughRoom()).toBeLessThanOrEqual(1 + 2000 / (PEDALS_ROOM_MS - 5));
    expect(all[0].pedals.length).toBe(throughRoom());
    expect(all[0].pedals.every((p) => !p.direct && p.throttle === 1)).toBe(true);
    expect(all[1].conn.state).toBe('open');
  });

  it('a link that stands but lets nothing through: the room takes over', async () => {
    await start();
    foot.throttle = 1;
    await press(all[1], 500);
    w.rtc.dead = true;
    await press(all[1], 3000);
    await w.advance(200);
    const last = all[0].pedals[all[0].pedals.length - 1];
    expect(last.direct).toBe(false); expect(w.timers.now - last.at).toBeLessThan(400);
    expect(throughRoom()).toBeGreaterThan(8);
  });

  it('only from the front seat of our own car', async () => {
    await start(5);
    foot.throttle = 1;
    await press(all[4], 500); // (from the back)
    await press(all[3], 500, 0); // (from the front seat of the other car)
    expect(all[0].pedals).toEqual([]);
    await press(all[3], 500, 2);
    expect(all[2].pedals.length).toBeGreaterThan(5);
  });

  it('Co-pilot takes none, and Two Drivers takes no taps', async () => {
    await start(2, () => true, 'copilot');
    foot.throttle = 1;
    await press(all[1], 500);
    expect(all[0].pedals).toEqual([]); expect(throughRoom()).toBe(0);
    all[1].conn.sendTap!(0, 'left'); await w.advance(100); expect(all[0].taps).toBe(1);
  });

  it('a tap in Two Drivers reaches nobody', async () => {
    await start();
    expect(all[1].conn.sendTap!(0, 'left')).toBe(true); // (it goes out, and is not taken)
    all[1].conn.sendControl({ t: 'tap', way: 'left' });
    await w.advance(START_DELAY_MS);
    expect(all[0].taps).toBe(0); expect(all[0].messages.some((m) => m.t === 'event' && m.kind === 'tap')).toBe(false);
  });
});
