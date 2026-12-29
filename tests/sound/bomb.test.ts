// The sounds of Pass the Bomb: as numbers, and when each of them is heard and felt during a round.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draw, endHold, newBomb, pass, type BombState } from '../../src/game/bomb';
import { BombShow, FLIGHT_MS } from '../../src/game/bombShow';
import { BOMB_SOUNDS, makeBombSound, type BombSound } from '../../src/sound/bomb';
import { BANG_JOLT, bangDelay, bangGain, bangNear, BombHeard, fuseGain, GET_JOLT, GIVE_JOLT, heardFrom, nearJolt, TICK_MS, tickGain, tickJolt } from '../../src/sound/bombHeard';
import { SoundFrame, SoundSystem } from '../../src/sound/soundSystem';
import { filter, loudness } from '../../src/sound/synth';
import { RATE, SOUNDS, type Sound } from '../../src/sound/tape';
import type { SoundJob, SoundMade } from '../../src/sound/worker';

describe('the sounds of the bomb', () => {
  const made = Object.fromEntries(BOMB_SOUNDS.map((n) => [n, makeBombSound(n)])) as Record<BombSound, Sound>;
  /** How much of a sound is left below, or above, `hz`, 0..1. */
  const share = (x: Float32Array, kind: 'low' | 'high', hz: number): number => loudness(filter(x.slice(), kind, hz, 0.7, 0, false)) / loudness(x);

  it('are finite, not over full level, and heard', () => {
    for (const n of BOMB_SOUNDS) for (const x of made[n].channels) {
      let top = 0, bad = 0; for (const v of x) { if (!Number.isFinite(v)) bad++; top = Math.max(top, Math.abs(v)); }
      expect(bad, n).toBe(0); expect(top, n).toBeLessThanOrEqual(0.98); expect(loudness(x), n).toBeGreaterThan(0.03);
    }
  });
  it('the fuse closes without a click, all others come once and end in silence', () => {
    for (const n of BOMB_SOUNDS) {
      const x = made[n].channels[0]; expect(made[n].loop, n).toBe(n === 'bombFuse');
      if (n !== 'bombFuse') { expect(loudness(x.subarray(x.length - 20)), n).toBeLessThan(0.01); continue; }
      let step = 0; for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
      expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(step);
    }
  });
  it('a tick is over before the next one comes, also at the very end', () => { expect(made.bombTick.channels[0].length / RATE).toBeLessThanOrEqual(1 / 9); });
  it('from far away the bang is dull, and a tick still gets through the walls of a car', () => {
    expect(share(made.bombBang.channels[0], 'high', 1000)).toBeGreaterThan(3 * share(made.bombFar.channels[0], 'high', 1000));
    expect(share(made.bombTick.channels[0], 'low', 1500)).toBeGreaterThan(0.5);
  });
  it('come out the same every time', () => { expect(makeBombSound('bombClang').channels[0].subarray(0, 400)).toEqual(made.bombClang.channels[0].subarray(0, 400)); });
});

describe('how loud and how hard', () => {
  it('nearer is louder, the end is louder, over one\'s own head loudest', () => {
    expect(tickGain(true, false, 0, 1000)).toBeGreaterThan(tickGain(true, false, 0, 20_000)); expect(tickGain(true, true, 0, 9000)).toBeGreaterThan(tickGain(true, false, 0, 9000));
    expect(tickGain(false, false, 10, 9000)).toBeGreaterThan(tickGain(false, false, 60, 9000)); expect(tickGain(false, false, 60, 9000)).toBeGreaterThan(0.08);
    expect(fuseGain(true, false, 0, 1000)).toBeGreaterThan(fuseGain(false, false, 10, 1000)); expect(tickGain(true, true, 0, 0)).toBeLessThanOrEqual(1);
  });
  it('a bang is heard from a kilometre away, dull and later', () => {
    expect(bangGain(0)).toBe(1); expect(bangGain(1000)).toBeGreaterThan(0.15); expect(bangNear(0)).toBe(1); expect(bangNear(1000)).toBeLessThan(0.05); expect(bangDelay(343)).toBeCloseTo(1); expect(bangDelay(9000)).toBe(3);
  });
  it('ticks are felt harder towards zero, and leave something of the road between two', () => {
    expect(tickJolt(30_000)).toBeLessThan(0.25); expect(tickJolt(0)).toBeGreaterThan(0.75); expect(tickJolt(0)).toBeLessThan(GET_JOLT); expect(TICK_MS).toBeLessThan(1000 / 9);
    expect(nearJolt(10)).toBeGreaterThan(0.4); expect(nearJolt(300)).toBe(0);
  });
});

type Played = { name: string; gain: number; side: number };
/** A listener at (0, 0, 0); the bomb is 20 m to the right. */
function ears() {
  const played: Played[] = [], jolts: number[] = [], frame = new SoundFrame(); let asked = 0;
  const sound = { frame, play: (name: string, _bus?: string, gain = 1, side = 0) => { played.push({ name, gain, side }); }, sideOf: (x: number) => Math.sign(x) * 0.5, wantBomb: () => { asked++; } };
  const heard = new BombHeard(sound as unknown as SoundSystem, (k) => { jolts.push(k); }), show = new BombShow();
  const at = (b: BombState | null, t: number, you: number, seat: number, x = 20, run = 1): void => { frame.begin(); frame.quiet = false; show.at(b, t); heard.frame(show, run, you, seat, x, 0, 0); };
  return { played, jolts, frame, show, heard, at, get asked() { return asked; }, names: (n: string) => played.filter((p) => p.name === n) };
}
const drawn = (): BombState => { const b = newBomb(3); draw(b, 1, 5000); return b; };

describe('a round for the ears', () => {
  it('nothing before the first bomb, then it drops, and ticks faster and faster', () => {
    const e = ears(), b = newBomb(3);
    for (let t = 0; t < 5000; t += 20) e.at(b, t, 0, 0);
    expect(e.played).toEqual([]); expect(e.asked).toBeGreaterThan(0);
    draw(b, 1, 5000);
    for (let t = 5000; t < 35_000; t += 10) e.at(b, t, 0, 0);
    expect(e.names('bombClang')).toHaveLength(1);
    const ticks = e.names('bombTick'); expect(ticks.length).toBeGreaterThan(60); expect(ticks.length).toBeLessThan(75);
    expect(ticks.every((p) => p.side === 0.5)).toBe(true); expect(ticks[ticks.length - 1].gain).toBeGreaterThan(ticks[0].gain);
    expect(e.jolts).toEqual([]); // (it is not ours)
    expect(e.frame.fuse).toBeGreaterThan(0);
  });
  it('whoever has it hears it in the middle and feels each tick, harder at the end', () => {
    const e = ears(), b = drawn();
    for (let t = 5000; t < 35_000; t += 10) e.at(b, t, 1, 1);
    const ticks = e.names('bombTick'); expect(ticks.every((p) => p.side === 0)).toBe(true);
    expect(e.jolts[0]).toBe(GET_JOLT); expect(e.jolts).toHaveLength(ticks.length + 1); expect(e.jolts[e.jolts.length - 1]).toBeGreaterThan(e.jolts[1] + 0.4);
  });
  it('whoever rides with them hears the same, but only the hands at the wheel feel it', () => {
    const e = ears(), b = drawn();
    for (let t = 5000; t < 12_000; t += 10) e.at(b, t, 2, 1);
    expect(e.names('bombTick').length).toBeGreaterThan(4); expect(e.names('bombTick')[0].side).toBe(0); expect(e.jolts).toEqual([]);
  });
  it('a pass: one jolt for who gives it, one for who gets it, and one clang as it lands', () => {
    const give = ears(), get = ears(), b = drawn();
    for (let t = 5000; t < 9000; t += 10) { give.at(b, t, 1, 1); get.at(b, t, 0, 0); }
    give.jolts.length = get.jolts.length = give.played.length = get.played.length = 0;
    pass(b, 0, 9000);
    for (let t = 9000; t < 9000 + FLIGHT_MS - 10; t += 10) { give.at(b, t, 1, 1); get.at(b, t, 0, 0); }
    expect([give.names('bombClang').length, get.names('bombClang').length]).toEqual([0, 0]);
    for (let t = 9000 + FLIGHT_MS; t < 9800; t += 10) { give.at(b, t, 1, 1); get.at(b, t, 0, 0); }
    expect([give.names('bombClang').length, get.names('bombClang').length]).toEqual([1, 1]);
    expect(give.jolts).toEqual([GIVE_JOLT]); expect(get.jolts).toEqual([GET_JOLT]);
  });
  it('one bang each, sharp for whoever was in it, dull from far away, and nothing twice when one goes back in time', () => {
    const own = ears(), far = ears(), b = drawn();
    for (let t = 34_000; t < 35_200; t += 10) { own.at(b, t, 1, 1); far.at(b, t, 0, 0, 900); }
    own.jolts.length = own.played.length = far.played.length = 0;
    endHold(b, 35_200, true);
    // (Their car is gone: from now on they watch, 150 ms in the past.)
    for (let t = 35_200; t < 35_400; t += 10) { own.at(b, t, 1, 1); far.at(b, t, 0, 0, 900); }
    for (let t = 35_250; t < 39_000; t += 10) { own.at(b, t - 150, 1, -1); far.at(b, t, 0, 0, 900); }
    expect(own.names('bombBang').map((p) => p.gain)).toEqual([1]); expect(own.jolts).toEqual([BANG_JOLT]); expect(own.names('bombTick')).toEqual([]);
    expect(far.names('bombFar')).toHaveLength(1); expect(far.names('bombFar')[0].gain).toBeGreaterThan(3 * far.names('bombBang')[0].gain); expect(far.jolts).toEqual([]);
  });
  it('whoever comes in much later hears neither the pass nor the bang of before', () => {
    const e = ears(), b = drawn(); endHold(b, 35_000, true); e.at(b, 38_000, 0, 0); expect(e.played).toEqual([]);
    const f = ears(); f.at(drawn(), 12_300, 0, 0); expect(f.played).toEqual([]);
  });
  it('the next run begins anew, though its times are smaller', () => {
    const e = ears(), b = drawn(); for (let t = 30_000; t < 31_000; t += 10) e.at(b, t, 0, 0);
    e.played.length = 0; e.show.clear(); for (let t = 5000; t < 7100; t += 10) e.at(b, t, 0, 0, 20, 2);
    expect(e.names('bombClang')).toHaveLength(1); expect(e.names('bombTick').length).toBeGreaterThan(0);
  });
  it('a car nobody sees is not heard, but its bang is; and in a pause nothing plays', () => {
    const e = ears(), b = drawn(); for (let t = 5000; t < 9000; t += 10) e.at(b, t, 0, 0, Number.NaN); expect(e.played).toEqual([]); expect(e.frame.fuse).toBe(0);
    endHold(b, 9000, true); e.at(b, 9010, 0, 0, Number.NaN); expect(e.names('bombFar')).toHaveLength(1); expect(heardFrom(e.show)).toBe(1);
    const q = ears(), c = drawn(); for (let t = 5000; t < 9000; t += 10) { q.frame.begin(); q.show.at(c, t); q.heard.frame(q.show, 1, 0, 0, 20, 0, 0); } expect(q.played).toEqual([]);
  });
});

class FakeNode { to = new Set<FakeNode>(); connect(n: FakeNode) { this.to.add(n); return n; } disconnect() { this.to.clear(); } }
class FakeParam { value = 0; setTargetAtTime(v: number) { this.value = v; } setValueAtTime(v: number) { this.value = v; } cancelScheduledValues() {} }
class FakeSource extends FakeNode { buffer: unknown = null; loop = false; playbackRate = new FakeParam(); onended: (() => void) | null = null; start() {} stop() {} }

describe('in the mix', () => {
  let jobs: SoundJob[] = [], nodes = 0; const listeners = new Map<string, () => void>();
  beforeEach(() => {
    jobs = []; nodes = 0; listeners.clear();
    const node = <T extends object>(more: T) => { nodes++; return Object.assign(new FakeNode(), more); };
    const ctx = {
      state: 'running', currentTime: 1, destination: new FakeNode(), resume: async () => {}, suspend: async () => {},
      createGain: () => node({ gain: new FakeParam() }), createChannelSplitter: () => node({}), createStereoPanner: () => node({ pan: new FakeParam() }), createBiquadFilter: () => node({ type: '', frequency: new FakeParam(), Q: new FakeParam() }),
      createDynamicsCompressor: () => node({ threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() }),
      createBufferSource: () => { nodes++; return new FakeSource(); }, createBuffer: (_c: number, n: number, rate: number) => ({ duration: n / rate, copyToChannel() {} }),
    };
    const on = (name: string, f: () => void): void => { listeners.set(name, f); };
    vi.stubGlobal('window', { addEventListener: on, AudioContext: function () { return ctx; } }); vi.stubGlobal('document', { addEventListener: on, hidden: false });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('they are asked for once, and only when there is a bomb; without one there is nothing of it in the mix', () => {
    const worker = { onmessage: null as ((e: { data: SoundMade }) => void) | null, postMessage: (j: SoundJob) => { jobs.push(j); } }, s = new SoundSystem(() => worker as unknown as Worker);
    s.wantBomb(); expect(jobs).toEqual([]); // (no sound card yet: asked again later)
    listeners.get('keydown')!(); expect(jobs.some((j) => 'bomb' in j)).toBe(false);
    const short: Sound = { channels: [new Float32Array(100)], loop: true };
    for (const name of SOUNDS) worker.onmessage!({ data: { sound: short, name } });
    s.wantBomb(); s.wantBomb(); expect(jobs.filter((j) => 'bomb' in j)).toHaveLength(1);
    const before = nodes; for (const name of BOMB_SOUNDS) worker.onmessage!({ data: { sound: short, name } }); expect(nodes).toBeGreaterThan(before);
    // The fuse runs through a whole round without anything new being made.
    const ready = nodes; for (let i = 0; i < 100; i++) { s.frame.begin(); s.frame.quiet = false; s.frame.fuse = 0.2; s.frame.fuseSide = 0.3; s.update(1 / 60); } expect(nodes).toBe(ready); expect(s.running).toBe(true);
  });
});
