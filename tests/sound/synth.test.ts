// The sounds worked out in code (P8): right length, right loudness, no click where a loop closes, and an engine whose tone
// follows its cylinders and revs.
import { describe, expect, it } from 'vitest';
import { BANDS, bandRpm, engineLoop, loudness, makeSound, RATE, SOUNDS, type SoundName } from '../../src/sound/synth';
import { CAR_IDS, type CarId, specOf } from '../../src/vehicle/cars';

/** Strength of one tone in `x` (Goertzel). */
function tone(x: Float32Array, hz: number): number {
  const w = (2 * Math.PI * hz) / RATE, c = 2 * Math.cos(w); let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * a - b; b = a; a = s; }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / x.length;
}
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
    const silent: SoundName[] = ['crash1', 'crash2', 'near1', 'far1', 'horn', 'thud1', 'click'];
    for (const name of silent) { const c = all.get(name)!.channels[0]; expect(loudness(c.subarray(c.length - 20)), name).toBeLessThan(0.01); }
  });

  it('come out the same every time', () => { expect(makeSound('rain').channels[0].subarray(0, 500)).toEqual(all.get('rain')!.channels[0].subarray(0, 500)); });
});

describe('engines', () => {
  const cylinders: Record<CarId, number> = { swift: 4, fortuner: 4, brz: 4, porsche: 6 };
  it('sing the note their cylinders fire at, whatever the revs', () => {
    for (const id of CAR_IDS) for (const band of [1, 3, 5]) {
      const s = engineLoop(id, bandRpm(id, band), true), x = s.channels[0], fires = ((s.rpm! / 60) * cylinders[id]) / 2;
      const on = tone(x, fires) + tone(x, fires * 2) + tone(x, fires * 3), off = tone(x, fires * 0.77) + tone(x, fires * 1.71) + tone(x, fires * 2.63);
      expect(on, `${id} at ${s.rpm}`).toBeGreaterThan(off * 5);
    }
  });
  it('have loops from idle to past the redline, and close without a click', () => {
    for (const id of CAR_IDS) {
      expect(bandRpm(id, 0)).toBeCloseTo(specOf(id).engine.idle, 6);
      expect(bandRpm(id, BANDS - 1)).toBeGreaterThan(specOf(id).engine.redline);
      const x = engineLoop(id, bandRpm(id, 2), false).channels[0];
      expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(biggestStep(x));
    }
  });
});
