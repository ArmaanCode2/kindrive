// The sound system (P8) with a made-up sound card: an engine waits for all its loops, silence costs nothing, and a frame makes
// nothing new.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundSystem } from '../../src/sound/soundSystem';
import { BANDS, CRACKS, SOUNDS, type Sound } from '../../src/sound/tape';
import type { EnginePart, SoundJob, SoundMade } from '../../src/sound/worker';
import { FarEngine, WHEEL_RADIUS } from '../../src/sound/mix';
import { CAR_IDS, specOf, type CarId } from '../../src/vehicle/cars';
import { Drivetrain } from '../../src/vehicle/drivetrain';

const made = { nodes: 0 };
class FakeNode { to = new Set<FakeNode>(); constructor() { made.nodes++; } connect(n: FakeNode) { this.to.add(n); return n; } disconnect() { this.to.clear(); } }
class FakeParam { value = 0; how = ''; setTargetAtTime(v: number) { this.value = v; this.how = 'glide'; } setValueAtTime(v: number) { this.value = v; this.how = 'jump'; } cancelScheduledValues() {} }
class FakeSource extends FakeNode { buffer: { duration: number } | null = null; loop = false; playbackRate = new FakeParam(); onended: (() => void) | null = null; started = 0; from = 0; at = 0; stopped: number | undefined; start(at = 0, from = 0) { void this.buffer!.duration; this.started++; this.at = at; this.from = from; } stop() { this.stopped = 1; } }
class FakeContext {
  state = 'running'; currentTime = 1; destination = new FakeNode(); sources: FakeSource[] = [];
  resume = async () => { this.state = 'running'; }; suspend = async () => { this.state = 'suspended'; };
  createGain() { return Object.assign(new FakeNode(), { gain: new FakeParam() }); }
  createChannelSplitter() { return new FakeNode(); }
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
  const parts: [EnginePart, number][] = [...Array.from({ length: CRACKS }, (_, i): [EnginePart, number] => ['crack', i]), ...(['gas', 'off', 'inlet'] as const).flatMap((p) => Array.from({ length: BANDS }, (_, i): [EnginePart, number] => [p, i]))];
  const come = (part: EnginePart, at: number, engine: CarId = 'fortuner'): void => worker.onmessage!({ data: { sound: short, engine, part, at } });
  const engine = (car: CarId = 'fortuner'): void => { for (const [part, at] of parts) come(part, at, car); };
  /** The cracks planned and not taken back. */
  const planned = (): number => ctx.sources.filter((q) => !q.loop && q.stopped === undefined && q.at > ctx.currentTime).length;
  const drive = (s: SoundSystem): void => { s.frame.begin(); Object.assign(s.frame, { quiet: false, engine: true, car: 'fortuner', rpm: 3000, gas: 0.7, speed: 20 }); };

  it('makes nothing before a key or a click, then asks for the clicks, the engine and the rest', () => {
    const s = new SoundSystem(() => worker as unknown as Worker);
    s.play('click', 'ui'); drive(s); s.update(1 / 60);
    expect(jobs).toEqual([]);
    listeners.get('keydown')!();
    expect(jobs.map((j) => ('engine' in j ? j.engine : 'sounds' in j ? j.sounds[0] : 'sirens'))).toEqual(['click', 'fortuner', SOUNDS[8]]);
  });

  it('starts an engine only when all of it is there', () => {
    const s = start(); drive(s); s.update(1 / 60);
    const before = ctx.sources.length;
    for (const [part, at] of parts) { expect(s.engineReady('fortuner')).toBe(false); expect(() => s.update(1 / 60)).not.toThrow(); expect(ctx.sources.length).toBe(before); come(part, at); }
    s.update(1 / 60);
    expect(s.engineReady('fortuner')).toBe(true); expect(ctx.sources.length - before).toBe(3); // the exhaust with the throttle open and shut, and the inlet
    const [gas, off, inlet] = ctx.sources.slice(before); // in step: they begin at the same place, and run equally fast
    expect(off.from).toBe(gas.from); expect(inlet.from).toBe(gas.from); expect(off.playbackRate.value).toBe(gas.playbackRate.value); expect(inlet.playbackRate.value).toBe(gas.playbackRate.value);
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
    const s = start(); engine();
    drive(s); s.update(1 / 60);
    const nodes = made.nodes; for (let i = 0; i < 100; i++) { drive(s); s.frame.rpm = 3000 + i; s.update(1 / 60); }
    expect(made.nodes).toBe(nodes);
    const heard = ctx.sources.filter((x) => x.loop && x.to.size > 0).length;
    expect(heard).toBeGreaterThan(3); expect(heard).toBeLessThan(10); // the three tapes of the engine, its gear wheels and turbo, road and wind
  });

  it('a browser that cannot do it stays silent, is not asked again, and the game goes on', () => {
    let tries = 0; vi.stubGlobal('window', { addEventListener: (n: string, f: () => void) => { listeners.set(n, f); }, AudioContext: function () { tries++; throw new Error('no'); } });
    const s = new SoundSystem(() => worker as unknown as Worker);
    for (let i = 0; i < 3; i++) expect(() => listeners.get('keydown')!()).not.toThrow();
    drive(s); expect(() => { s.update(1 / 60); s.horn(0); }).not.toThrow(); expect(tries).toBe(1);
  });

  it('nothing that goes wrong with the sound reaches the game', () => {
    const s = start(); engine();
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
      const s = start(); engine(car);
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
    const s = start(); engine(); const played = vi.spyOn(s, 'play'), at = (over: object): void => { drive(s); Object.assign(s.frame, { storm: 1, flash: 0, gear: 4, seat: -1 }, over); s.update(1); };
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
    const s = start(); engine();
    for (let i = 0; i < 5; i++) { drive(s); s.update(1 / 60); }
    for (let i = 0; i < 90; i++) { s.frame.begin(); s.update(1 / 60); }
    expect(ctx.sources.filter((x) => x.loop && x.to.size > 0)).toHaveLength(0);
    drive(s); s.update(1 / 60); expect(ctx.sources.filter((x) => x.loop && x.to.size > 0).length).toBeGreaterThan(3);
  });

  it('plays nothing in a hidden tab', () => {
    const s = start(); (document as unknown as { hidden: boolean }).hidden = true; listeners.get('visibilitychange')!();
    const before = ctx.sources.length; s.horn(0); expect(ctx.sources.length).toBe(before);
  });

  it('cuts the power while a gear changes and beats at the red line, so what is heard is the engine and not the pedal', () => {
    const s = start(); engine(); const step = (n: number, over: object): number => { for (let i = 0; i < n; i++) { drive(s); Object.assign(s.frame, { gas: 1, gear: 2 }, over); s.update(1 / 60); } return s['load']; };
    expect(step(40, {})).toBeGreaterThan(0.95); expect(step(4, { gear: 3 })).toBeLessThan(0.2); expect(step(30, { gear: 3 })).toBeGreaterThan(0.95);
    expect(step(4, { gear: 2 })).toBeGreaterThan(0.95); // down: nothing to cut
    let least = 1, most = 0; for (let i = 0; i < 30; i++) { const load = step(1, { rpm: 5600, redline: 5600 }); least = Math.min(least, load); most = Math.max(most, load); }
    expect(least).toBeLessThan(0.4); expect(most).toBeGreaterThan(0.6);
    // In a police chase every car has the same engine, with another red line than its own; and of a friend's car nobody knows it.
    step(20, { rpm: 6500, redline: 7000 }); for (let i = 0; i < 30; i++) { expect(step(1, { rpm: 6500, redline: 7000 })).toBeGreaterThan(0.95); expect(step(1, { rpm: 6500 })).toBeGreaterThan(0.95); }
  });

  it('after a silence the three tapes of an engine begin together again, a little ahead', () => {
    const s = start(); engine(); drive(s); s.update(1 / 60); for (let i = 0; i < 90; i++) { s.frame.begin(); s.update(1 / 60); }
    ctx.currentTime = 9; const before = ctx.sources.length; drive(s); s.update(1 / 60); const three = ctx.sources.slice(before).filter((x) => x.loop);
    expect(three).toHaveLength(3); for (const x of three) { expect(x.at).toBe(three[0].at); expect(x.at).toBeGreaterThan(9.02); expect(x.from).toBe(three[0].from); }
    drive(s); s.update(1 / 60); expect(ctx.sources.length).toBe(before + 3); // and only once
  });

  it('an engine comes up from silence: its volume stays shut until its tapes run', () => {
    const s = start(); drive(s); s.update(1 / 60); const before = ctx.sources.length; engine();
    drive(s); s.update(1 / 60); const from = ctx.sources[before].at; expect(from).toBeGreaterThan(ctx.currentTime);
    const gain = s['mixer']!.own['gas']['out'] as unknown as { gain: FakeParam };
    while (ctx.currentTime < from - 0.001) { expect(gain.gain.value).toBe(0); drive(s); s.update(1 / 60); ctx.currentTime += 0.01; }
    ctx.currentTime = from + 0.001; drive(s); s.update(1 / 60); expect(gain.gain.value).toBeGreaterThan(0.1);
  });

  it('cracks that are still to come are taken back by a new run, a pause, and when a friend crashes, leaves or is on the gas again', () => {
    const s = start(); engine('brz');
    const own = (gas: number): void => { drive(s); Object.assign(s.frame, { car: 'brz', gas, rpm: 7000, gear: 1 }); s.update(1 / 60); };
    const friend = (gas: number, there = true): void => { s.frame.begin(); Object.assign(s.frame, { quiet: false, engine: false }); if (there) Object.assign(s.frame.take('friends', 4, 5)!, { x: 3, y: 0, z: 0, vx: 0, vz: 0, car: 'brz', rpm: 7000, gas }); s.update(1 / 60); };
    const burst = (step: (gas: number) => void): void => { for (let i = 0; i < 90; i++) step(1); step(0); expect(planned()).toBeGreaterThan(5); };
    burst(own); s.newRun(); expect(planned()).toBe(0);
    burst(own); s.frame.begin(); s.update(1 / 60); expect(planned()).toBe(0);
    burst(friend); friend(0, false); expect(planned()).toBe(0);
    for (let i = 0; i < 90; i++) friend(1); burst(friend); friend(0.6); expect(planned()).toBe(0);
  });

  it('a friend cracks when they let go of the gas, not at a shift or at top speed; who rides along hears it too', () => {
    for (const id of CAR_IDS) for (const tune of ['own', 'runner'] as const) for (const rider of [false, true]) {
      ctx = new FakeContext(); const s = start(); engine(id); const far = new FarEngine(), box = new Drivetrain(specOf(id, tune).engine, WHEEL_RADIUS), spec = specOf(id, tune); let v = 0, bursts = 0;
      const crackle = s['crackle'].bind(s); s['crackle'] = (...a) => { const wait = crackle(...a); if (wait > 0) bursts++; return wait; };
      const run = (seconds: number, pedal: number): number => { bursts = 0;
        for (let t = 0; t < seconds; t += 1 / 60) {
          for (let k = 0; k < 2; k++) { box.step(pedal * Math.min(1, Math.max(0, spec.topSpeed - v)), false, v, v / WHEEL_RADIUS, 1 / 120, v, 0); v = Math.max(0, v + ((Math.min(box.torque / WHEEL_RADIUS, spec.mass * 7.4) - spec.drag * v * v - 180) / spec.mass) / 120); }
          far.step(id, v, 1 / 60, tune); s.frame.begin(); Object.assign(s.frame, { quiet: false, seat: rider ? 4 : -1, engine: rider, car: id, rpm: far.rpm, gas: far.gas, gear: far.gear, speed: v });
          if (!rider) Object.assign(s.frame.take('friends', 4, 5)!, { x: 3, y: 0, z: 0, vx: 0, vz: 0, car: id, rpm: far.rpm, gas: far.gas }); s.update(1 / 60); ctx.currentTime += 1 / 60;
        } return bursts; };
      expect(run(40, 1), `${id} ${tune}: the pedal stays down`).toBe(0);
      if (far.rpm > 0.75 * specOf(id).engine.redline) expect(run(1.5, 0), `${id} ${tune}: let go`).toBeGreaterThan(0);
    }
  });

  it('before an engine is made there is no whine of its gears and no crack', () => {
    const s = start(), played = ctx.sources.length; for (let i = 0; i < CRACKS; i++) come('crack', i);
    for (let i = 0; i < 40; i++) { drive(s); Object.assign(s.frame, { rpm: 5500, gear: 3, gas: i < 39 ? 1 : 0 }); s.update(1 / 60); }
    expect(ctx.sources.length).toBe(played); expect((s['mixer']!.whine['out'] as unknown as { gain: FakeParam }).gain.value).toBe(0);
  });

  it('no crack comes twice in a row', () => {
    const s = start(); for (let i = 0; i < CRACKS; i++) come('crack', i); let last = -1;
    for (let i = 0; i < 60; i++) { s['crack']('fortuner', 0.5, 0, 0); expect(s['lastCrack']).not.toBe(last); last = s['lastCrack']; }
  });
});
