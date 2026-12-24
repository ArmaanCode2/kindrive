// The siren of a police car: its sounds as numbers, when it changes, and how loud several are together.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSiren, OWN_SIREN, SIREN_SOUNDS, sirenGain, SIRENS_AT_MOST, sirenTone, yelping } from '../../src/sound/siren';
import { NEAR_SIRENS, SoundFrame, SoundSystem } from '../../src/sound/soundSystem';
import { loudness } from '../../src/sound/synth';
import { RATE, SOUNDS, type Sound } from '../../src/sound/tape';
import type { SoundJob, SoundMade } from '../../src/sound/worker';

/** The note at a moment, Hz: from how often the wave of the lowest tone goes up through zero. */
function note(x: Float32Array, at: number, long = 0.03): number {
  const from = Math.round(at * RATE), n = Math.round(long * RATE); let best = 0, hz = 0;
  for (let f = 400; f < 1800; f += 10) { let c = 0, s = 0; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * f * i) / RATE, k = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n); c += k * x[from + i] * Math.cos(w); s += k * x[from + i] * Math.sin(w); } const p = c * c + s * s; if (p > best) { best = p; hz = f; } }
  return hz;
}

describe('the sounds of the siren', () => {
  const made = Object.fromEntries(SIREN_SOUNDS.map((n) => [n, makeSiren(n)])) as Record<(typeof SIREN_SOUNDS)[number], Sound>;
  it('are finite, not over full level, and heard', () => {
    for (const n of SIREN_SOUNDS) { const x = made[n].channels[0]; let top = 0; for (const v of x) { if (!Number.isFinite(v)) throw new Error(n); top = Math.max(top, Math.abs(v)); } expect(top, n).toBeLessThanOrEqual(0.96); expect(loudness(x), n).toBeGreaterThan(0.1); }
  });
  it('wail and yelp close without a click, the whoop ends in silence', () => {
    for (const n of ['wail', 'yelp'] as const) { const x = made[n].channels[0]; let step = 0; for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1])); expect(made[n].loop).toBe(true); expect(Math.abs(x[0] - x[x.length - 1]), n).toBeLessThanOrEqual(step); }
    const w = made.whoop.channels[0]; expect(made.whoop.loop).toBe(false); expect(loudness(w.subarray(w.length - 20))).toBeLessThan(0.01);
  });
  it('the wail climbs and falls slowly, over more than an octave; the whoop only climbs, then drops', () => {
    const x = made.wail.channels[0], low = note(x, 0.02), high = note(x, 4.6 * 0.4); expect(low).toBeGreaterThan(560); expect(low).toBeLessThan(720); expect(high).toBeGreaterThan(1300); expect(high).toBeLessThan(1500); expect(note(x, 3.2)).toBeLessThan(high - 150);
    const w = made.whoop.channels[0]; expect(note(w, 0.25)).toBeGreaterThan(note(w, 0.08) + 200);
  });
  it('comes out the same every time', () => { expect(makeSiren('yelp').channels[0].subarray(0, 400)).toEqual(made.yelp.channels[0].subarray(0, 400)); });
});

describe('when and how loud', () => {
  it('mostly wails, and yelps now and then for some seconds, each car in its own time', () => {
    for (let slot = 0; slot < 8; slot++) { let quick = 0, changes = 0, was = yelping(0, slot); for (let t = 0; t < 600; t += 0.5) { const y = yelping(t, slot); if (y) quick++; if (y !== was) changes++; was = y; } expect(quick / 1200, String(slot)).toBeGreaterThan(0.2); expect(quick / 1200, String(slot)).toBeLessThan(0.42); expect(changes, String(slot)).toBeGreaterThan(30); expect(changes, String(slot)).toBeLessThan(90); }
    let alike = 0; for (let t = 0; t < 600; t += 0.5) if (yelping(t, 1) === yelping(t, 2)) alike++; expect(alike).toBeLessThan(1100);
  });
  it('gets softer and duller with the distance, and is still there far off', () => {
    expect(sirenGain(5)).toBeGreaterThan(sirenGain(60)); expect(sirenGain(60)).toBeGreaterThan(sirenGain(300)); expect(sirenGain(300)).toBeGreaterThan(0.05); expect(sirenTone(300)).toBeLessThan(sirenTone(20)); expect(OWN_SIREN.inside).toBeLessThan(OWN_SIREN.outside); expect(OWN_SIREN.outside).toBeLessThan(sirenGain(0));
  });
});

const made = { nodes: 0 };
class FakeNode { to = new Set<FakeNode>(); constructor() { made.nodes++; } connect(n: FakeNode) { this.to.add(n); return n; } disconnect() { this.to.clear(); } }
class FakeParam { value = 0; setTargetAtTime(v: number) { this.value = v; } setValueAtTime(v: number) { this.value = v; } cancelScheduledValues() {} }
class FakeSource extends FakeNode { buffer: unknown = null; loop = false; playbackRate = new FakeParam(); onended: (() => void) | null = null; start() {} stop() {} }

describe('several sirens in the mix', () => {
  const heard: FakeSource[] = []; let jobs: SoundJob[] = [], clock = { currentTime: 1 };
  const listeners = new Map<string, () => void>();
  beforeEach(() => {
    heard.length = 0; jobs = []; listeners.clear();
    const ctx = {
      state: 'running', currentTime: 1, destination: new FakeNode(), resume: async () => {}, suspend: async () => {},
      createGain: () => Object.assign(new FakeNode(), { gain: new FakeParam() }), createChannelSplitter: () => new FakeNode(), createStereoPanner: () => Object.assign(new FakeNode(), { pan: new FakeParam() }), createBiquadFilter: () => Object.assign(new FakeNode(), { type: '', frequency: new FakeParam(), Q: new FakeParam() }),
      createDynamicsCompressor: () => Object.assign(new FakeNode(), { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() }),
      createBufferSource: () => { const s = new FakeSource(); heard.push(s); return s; }, createBuffer: (_c: number, n: number, rate: number) => ({ duration: n / rate, copyToChannel() {} }),
    };
    clock = ctx;
    const on = (name: string, f: () => void): void => { listeners.set(name, f); };
    vi.stubGlobal('window', { addEventListener: on, AudioContext: function () { return ctx; } }); vi.stubGlobal('document', { addEventListener: on, hidden: false });
  });
  afterEach(() => vi.unstubAllGlobals());
  const start = (): SoundSystem => {
    const worker = { onmessage: null as ((e: { data: SoundMade }) => void) | null, postMessage: (j: SoundJob) => { jobs.push(j); } }, s = new SoundSystem(() => worker as unknown as Worker);
    listeners.get('keydown')!(); const short: Sound = { channels: [new Float32Array(100)], loop: true };
    s.wantSirens(); s.wantSirens(); for (const name of [...SOUNDS, ...SIREN_SOUNDS]) worker.onmessage!({ data: { sound: short, name } });
    return s;
  };
  /** How loud the sirens are, each (after the moment of silence with which a voice takes another car). */
  const loud = (s: SoundSystem, put: (f: SoundFrame) => void): number[] => {
    for (let i = 0; i < 2; i++) { s.frame.begin(); Object.assign(s.frame, { quiet: false, x: 0, y: 0, z: 0, vx: 0, vz: 0 }); put(s.frame); s.update(1 / 60); clock.currentTime += 0.06; }
    return heard.filter((x) => x.loop && x.to.size > 0).map((x) => ([...x.to][0] as unknown as { gain: FakeParam }).gain.value).filter((v) => v > 0);
  };
  const car = (f: SoundFrame, id: number, z: number, own = false): void => { const c = f.take('sirens', id, Math.abs(z)); if (c) Object.assign(c, { x: 3, y: 0, z, vx: 0, vz: 0, heavy: own }); };

  it('are asked for once, and only when there is police', () => { const s = start(); expect(jobs.filter((j) => 'sirens' in j)).toHaveLength(1); expect(s.running).toBe(true); });
  it('the nearest three of eight are heard, and together no louder than one may be', () => {
    const v = loud(start(), (f) => { for (let i = 0; i < 8; i++) car(f, i, 60 - 7 * i); });
    expect(v).toHaveLength(NEAR_SIRENS); expect(Math.hypot(...v)).toBeLessThanOrEqual(SIRENS_AT_MOST + 1e-6); expect(Math.min(...v)).toBeGreaterThan(0.1);
  });
  it('the own one is softer than a friend\'s, softest from the seats, and steps back after some seconds', () => {
    const s = start(), own = (inside: boolean): number => loud(s, (f) => { f.inside = inside; car(f, 0, 0, true); })[0], outside = own(false), seats = own(true);
    expect(outside).toBeLessThan(sirenGain(0)); expect(seats).toBeLessThan(outside); for (let i = 0; i < 60 * 12; i++) own(true); expect(own(true)).toBeLessThan(seats * 0.7);
  });
  it('makes nothing new from one picture to the next', () => {
    const s = start(), put = (f: SoundFrame): void => { for (let i = 0; i < 5; i++) car(f, i, 20 * i); }; loud(s, put); const n = made.nodes; for (let i = 0; i < 200; i++) loud(s, put); expect(made.nodes).toBe(n);
  });
});
