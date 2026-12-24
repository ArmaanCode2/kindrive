// The sounds worked out in code (P8): right length, right loudness, no click where a loop closes. The engines: engine.test.ts.
import { describe, expect, it } from 'vitest';
import { loudness, makeSound } from '../../src/sound/synth';
import { SOUNDS, type SoundName } from '../../src/sound/tape';

const biggestStep = (x: Float32Array): number => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };

describe('sounds made in code', () => {
  const all = new Map(SOUNDS.map((name) => [name, makeSound(name)] as const));

  it('are finite, never over full level, and heard', () => {
    for (const [name, s] of all) for (const c of s.channels) {
      let top = 0, bad = 0; for (const v of c) { if (!Number.isFinite(v)) bad++; top = Math.max(top, Math.abs(v)); }
      expect(bad, name).toBe(0); expect(top, name).toBeLessThanOrEqual(1); expect(loudness(c), name).toBeGreaterThan(0.02);
    }
  });

  it('close without a click: the step from the end of a loop to its start is like any other in it', () => {
    for (const [name, s] of all) if (s.loop) for (const c of s.channels) expect(Math.abs(c[0] - c[c.length - 1]), name).toBeLessThanOrEqual(biggestStep(c));
  });

  it('that come once end in silence', () => {
    const silent: SoundName[] = ['crash1', 'crash2', 'near1', 'far1', 'horn', 'thud1', 'click', 'sink', 'finish', 'win'];
    for (const name of silent) { const c = all.get(name)!.channels[0]; expect(loudness(c.subarray(c.length - 20)), name).toBeLessThan(0.01); }
  });

  it('come out the same every time', () => { expect(makeSound('rain').channels[0].subarray(0, 500)).toEqual(all.get('rain')!.channels[0].subarray(0, 500)); });
});
