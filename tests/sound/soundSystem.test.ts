// The sound system (P8) with a made-up sound card: an engine waits for all its loops, silence costs nothing, and a frame makes
// nothing new.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundSystem } from '../../src/sound/soundSystem';
import { BANDS, engineLoop, bandRpm, SOUNDS, type Sound } from '../../src/sound/synth';
import type { SoundJob, SoundMade } from '../../src/sound/worker';

const made = { nodes: 0 };
class FakeNode { to = new Set<FakeNode>(); constructor() { made.nodes++; } connect(n: FakeNode) { this.to.add(n); return n; } disconnect() { this.to.clear(); } }
class FakeParam { value = 0; how = ''; setTargetAtTime(v: number) { this.value = v; this.how = 'glide'; } setValueAtTime(v: number) { this.value = v; this.how = 'jump'; } cancelScheduledValues() {} }
class FakeSource extends FakeNode { buffer: { duration: number } | null = null; loop = false; playbackRate = new FakeParam(); onended: (() => void) | null = null; started = 0; stopped: number | undefined; start() { void this.buffer!.duration; this.started++; } stop() { this.stopped = 1; } }
class FakeContext {
  state = 'running'; currentTime = 1; destination = new FakeNode(); sources: FakeSource[] = [];
  resume = async () => { this.state = 'running'; }; suspend = async () => { this.state = 'suspended'; };
  createGain() { return Object.assign(new FakeNode(), { gain: new FakeParam() }); }
  createStereoPanner() { return Object.assign(new FakeNode(), { pan: new FakeParam() }); }
  createBiquadFilter() { return Object.assign(new FakeNode(), { type: '', frequency: new FakeParam(), Q: new FakeParam() }); }
  createDynamicsCompressor() { return Object.assign(new FakeNode(), { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() }); }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBuffer(_c: number, n: number, rate: number) { return { duration: n / rate, copyToChannel() {} }; }
}
const short: Sound = { channels: [new Float32Array(100)], loop: true };

describe('SoundSystem', () => {
  let ctx: FakeContext, jobs: SoundJob[], worker: { onmessage: ((e: { data: SoundMade }) => void) | null; postMessage(j: SoundJob): void };
  const listeners = new Map<string, () => void>();
  beforeEach(() => {
    ctx = new FakeContext(); jobs = []; worker = { onmessage: null, postMessage: (j) => { jobs.push(j); } }; listeners.clear();
    const on = (name: string, f: () => void): void => { listeners.set(name, f); };
    vi.stubGlobal('window', { addEventListener: on, AudioContext: function () { return ctx; } }); vi.stubGlobal('document', { addEventListener: on, hidden: false });
  });
  afterEach(() => vi.unstubAllGlobals());
  const start = (): SoundSystem => { const s = new SoundSystem(() => worker as unknown as Worker); listeners.get('keydown')!(); for (const name of SOUNDS) worker.onmessage!({ data: { sound: short, name } }); return s; };
  const loop = (s: number, gas: boolean): void => worker.onmessage!({ data: { sound: { ...short, rpm: bandRpm('fortuner', s) }, engine: 'fortuner', band: s, gas } });
  const drive = (s: SoundSystem): void => { s.frame.begin(); Object.assign(s.frame, { quiet: false, engine: true, car: 'fortuner', rpm: 3000, gas: 0.7, speed: 20 }); };

  it('makes nothing before a key or a click, then asks for the clicks, the engine and the rest', () => {
    const s = new SoundSystem(() => worker as unknown as Worker);
    s.play('click', 'ui'); drive(s); s.update(1 / 60);
    expect(jobs).toEqual([]);
    listeners.get('keydown')!();
    expect(jobs.map((j) => ('engine' in j ? j.engine : 'sounds' in j ? j.sounds[0] : 'sirens'))).toEqual(['click', 'fortuner', SOUNDS[8]]);
  });

  it('starts an engine only when every one of its loops is there', () => {
    const s = start(); drive(s); s.update(1 / 60);
    for (let b = 0; b < BANDS; b++) { loop(b, true); expect(() => s.update(1 / 60)).not.toThrow(); expect(s.engineReady('fortuner')).toBe(false); loop(b, false); }
    const before = ctx.sources.length; s.update(1 / 60);
    expect(s.engineReady('fortuner')).toBe(true); expect(ctx.sources.length - before).toBe(BANDS * 2);
  });

  it('a tunnel throws the sound back, the open road does not; a browser that cannot delay sound plays without', () => {
    const late = Object.assign(new FakeNode(), { delayTime: new FakeParam() }), gains: (FakeNode & { gain: FakeParam })[] = [], plain = ctx.createGain.bind(ctx);
    ctx.createGain = () => { const g = plain(); gains.push(g); return g; };
    Object.assign(ctx, { createDelay: () => late });
    const s = start(), into = gains.filter((g) => g.to.has(late)); // (what goes into the delay: the sounds, and its own echo again)
    expect(into).toHaveLength(2); expect(late.delayTime.value).toBeGreaterThan(0.03); expect(Math.max(...into.map((g) => g.gain.value))).toBeLessThan(0.8); // (or it would never end)
    const [send] = into; drive(s); s.update(1 / 60); expect(send.gain.value).toBe(0);
    drive(s); s.frame.cover = 1; s.update(1 / 60); expect(send.gain.value).toBeGreaterThan(0.2);
    drive(s); expect(s.frame.cover).toBe(0); s.update(1 / 60); expect(send.gain.value).toBe(0); // (every frame says it anew)
  });

  it('makes nothing new from one frame to the next, and takes silent loops out of the mix', () => {
    const s = start(); for (let b = 0; b < BANDS; b++) { loop(b, true); loop(b, false); }
    drive(s); s.update(1 / 60);
    const nodes = made.nodes; for (let i = 0; i < 100; i++) { drive(s); s.frame.rpm = 3000 + i; s.update(1 / 60); }
    expect(made.nodes).toBe(nodes);
    const heard = ctx.sources.filter((x) => x.loop && x.to.size > 0).length;
    expect(heard).toBeGreaterThan(3); expect(heard).toBeLessThan(10); // two bands with and without gas, road and wind
  });

  it('a browser that cannot do it stays silent, is not asked again, and the game goes on', () => {
    let tries = 0; vi.stubGlobal('window', { addEventListener: (n: string, f: () => void) => { listeners.set(n, f); }, AudioContext: function () { tries++; throw new Error('no'); } });
    const s = new SoundSystem(() => worker as unknown as Worker);
    for (let i = 0; i < 3; i++) expect(() => listeners.get('keydown')!()).not.toThrow();
    drive(s); expect(() => { s.update(1 / 60); s.horn(0); }).not.toThrow(); expect(tries).toBe(1);
  });

  it('nothing that goes wrong with the sound reaches the game', () => {
    const s = start(); for (let b = 0; b < BANDS; b++) { loop(b, true); loop(b, false); }
    drive(s); s.update(1 / 60);
    drive(s); s.frame.speed = s.frame.rpm = s.frame.slide = s.frame.rain = Number.NaN; expect(() => { s.update(1 / 60); s.crash(Number.NaN); s.hit(Number.NaN); }).not.toThrow();
    vi.spyOn(FakeParam.prototype, 'setTargetAtTime').mockImplementation(() => { throw new Error('the sound card is gone'); });
    drive(s); s.frame.rpm = 5000; expect(() => { s.update(1 / 60); s.update(1 / 60); s.horn(3); }).not.toThrow();
    vi.restoreAllMocks(); expect(s.running).toBe(false);
  });

  it('a voice that takes another car is quiet for 50 ms first, however fast the screen is', () => {
    const s = start(), heard = (id: number): number => {
      s.frame.begin(); Object.assign(s.frame, { quiet: false, speed: 0 });
      Object.assign(s.frame.take('traffic', id, 5)!, { x: 3, y: 0, z: 0, vx: 0, vz: 30 }); s.update(1 / 240);
      const loops = ctx.sources.filter((x) => x.loop && x.to.size > 0); expect(loops).toHaveLength(1);
      return ([...loops[0].to][0] as unknown as { gain: FakeParam }).gain.value;
    };
    heard(1); ctx.currentTime += 0.06; expect(heard(1)).toBeGreaterThan(0.1);
    for (let i = 0; i < 9; i++) { expect(heard(2)).toBe(0); ctx.currentTime += 0.005; }
    ctx.currentTime += 0.01; expect(heard(2)).toBeGreaterThan(0.1);
  });

  it('crackles when the gas is let go at high revs: most in the sports car, none at low revs, over when the gas is back', () => {
    const burst = (car: 'brz' | 'swift' | 'fortuner', rpm: number, back = false): FakeSource[] => {
      const s = start(); s.wantEngine(car); // (its loops need not be there for the cracks)
      const step = (gas: number) => { drive(s); Object.assign(s.frame, { car, gas, rpm, gear: 3 }); s.update(1 / 60); };
      for (let i = 0; i < 30; i++) step(1);
      const before = ctx.sources.length; step(0); const cracks = ctx.sources.slice(before).filter((q) => !q.loop);
      if (back) { ctx.currentTime += 0.2; step(1); }
      return cracks;
    };
    const most = [0, 1, 2, 3, 4].map(() => burst('brz', 7000).length), some = [0, 1, 2, 3, 4].map(() => burst('swift', 6000).length), few = [0, 1, 2, 3, 4].map(() => burst('fortuner', 5500).length);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(Math.min(...most)).toBeGreaterThanOrEqual(8); expect(sum(most)).toBeGreaterThan(sum(some)); expect(sum(some)).toBeGreaterThan(sum(few)); expect(sum(few)).toBeGreaterThan(0);
    expect(burst('brz', 2000)).toHaveLength(0);
    const cut = burst('brz', 7000, true), stopped = cut.filter((q) => q.stopped !== undefined);
    expect(stopped.length).toBeGreaterThan(0); expect(stopped.length).toBeLessThan(cut.length);
  });

  it('a voice that takes another car has its pitch and side at once, and glides only from then on', () => {
    const s = start(), at = (id: number, x: number, vz: number): { pan: FakeParam; rate: FakeParam } => {
      s.frame.begin(); Object.assign(s.frame, { quiet: false, speed: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, rightX: 1, rightZ: 0 });
      Object.assign(s.frame.take('traffic', id, 5)!, { x, y: 0, z: 4, vx: 0, vz }); s.update(1 / 60);
      const loop = ctx.sources.filter((q) => q.loop && q.to.size > 0)[0], panner = [...([...loop.to][0] as FakeNode).to][0] as unknown as { pan: FakeParam };
      return { pan: panner.pan, rate: loop.playbackRate };
    };
    at(1, 3, 30); ctx.currentTime += 0.06;
    let v = at(1, 3, 30); expect([v.pan.how, v.rate.how]).toEqual(['jump', 'jump']);
    const side = v.pan.value, pitch = v.rate.value; expect(Math.abs(side)).toBeGreaterThan(0.1);
    ctx.currentTime += 0.02; v = at(1, 1, 10); expect([v.pan.how, v.rate.how]).toEqual(['glide', 'glide']);
    v = at(2, -3, -30); const before = [v.pan.value, v.rate.value]; // the old car's, while it goes quiet
    ctx.currentTime += 0.03; v = at(2, -3, -30); expect([v.pan.value, v.rate.value]).toEqual(before);
    ctx.currentTime += 0.03; v = at(2, -3, -30); expect([v.pan.how, v.rate.how]).toEqual(['jump', 'jump']);
    expect(v.pan.value).toBeCloseTo(-side, 5); expect(v.rate.value).toBeGreaterThan(pitch);
  });

  it('one bolt thunders once, and changing from driving to watching knocks no gearbox', () => {
    const s = start(), played = vi.spyOn(s, 'play'), at = (over: object): void => { drive(s); Object.assign(s.frame, { storm: 1, flash: 0, gear: 4, seat: -1 }, over); s.update(1); };
    at({}); played.mockClear();
    at({ flash: 0.9, strike: 0.3 }); at({ flash: 0.9, strike: 0.3 }); for (let i = 0; i < 5; i++) at({}); at({ flash: 0.9, strike: 0.3 });
    expect(played.mock.calls.map((c) => c[0]).filter((n) => /near|far/.test(n))).toHaveLength(1);
    at({ flash: 0.9, strike: 0.7 }); expect(played.mock.calls.map((c) => c[0]).filter((n) => /near|far/.test(n))).toHaveLength(2);
    at({ seat: 2, gear: 1 }); expect(played.mock.calls.map((c) => c[0])).not.toContain('knock');
    at({ seat: 2, gear: 2 }); expect(played.mock.calls.map((c) => c[0])).toContain('knock');
  });

  it('comes back after a call interrupted it, and stays silent for good once the picture is gone', () => {
    const s = start(), resume = vi.spyOn(ctx, 'resume');
    ctx.state = 'interrupted'; listeners.get('keydown')!(); expect(resume).toHaveBeenCalledTimes(1);
    s.stop(); listeners.get('keydown')!(); drive(s); expect(() => s.update(1 / 60)).not.toThrow(); expect(s.running).toBe(false); expect(s.context).toBeNull();
  });

  it('a sound that cannot be stored ends the sound, not the game', () => {
    const s = new SoundSystem(() => worker as unknown as Worker); listeners.get('keydown')!();
    ctx.createBuffer = () => { throw new Error('out of memory'); };
    expect(() => { for (const name of SOUNDS) worker.onmessage!({ data: { sound: short, name } }); }).not.toThrow(); expect(s.running).toBe(false);
  });

  it('in the menu the loops of the last drive leave the mix', () => {
    const s = start(); for (let b = 0; b < BANDS; b++) { loop(b, true); loop(b, false); }
    for (let i = 0; i < 5; i++) { drive(s); s.update(1 / 60); }
    for (let i = 0; i < 90; i++) { s.frame.begin(); s.update(1 / 60); }
    expect(ctx.sources.filter((x) => x.loop && x.to.size > 0)).toHaveLength(0);
    drive(s); s.update(1 / 60); expect(ctx.sources.filter((x) => x.loop && x.to.size > 0).length).toBeGreaterThan(3);
  });

  it('plays nothing in a hidden tab', () => {
    const s = start(); (document as unknown as { hidden: boolean }).hidden = true; listeners.get('visibilitychange')!();
    const before = ctx.sources.length; s.horn(0); expect(ctx.sources.length).toBe(before);
  });

  it('gets engines that are the length and revs they say', () => { const l = engineLoop('fortuner', 3000, true); expect(l.rpm).toBeGreaterThan(2950); expect(l.rpm).toBeLessThan(3050); expect(l.channels[0].length).toBeGreaterThan(30000); });
});
