// The engines and the cracks in their exhausts (engine.ts), measured: the note of the cylinders, a tone that opens up with revs
// and load, no seam, four different characters, and cracks that are bangs and not little tones.
import { describe, expect, it } from 'vitest';
import { crack, exhaustTrack, inletTrack } from '../../src/sound/engine';
import { filter, loudness, makeSound } from '../../src/sound/synth';
import { BANDS, bandRpm, CRACKS, INLET_TURNS, RATE, TURN, TURNS } from '../../src/sound/tape';
import { CAR_IDS, type CarId, specOf } from '../../src/vehicle/cars';

/** Strength of the tone with `waves` waves in two turns of the crankshaft (Goertzel). */
function tone(x: Float32Array, waves: number): number {
  const w = (2 * Math.PI * waves) / TURN, c = 2 * Math.cos(w); let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * a - b; b = a; a = s; }
  return Math.sqrt(Math.max(0, a * a + b * b - c * a * b)) / x.length;
}
/** Samples per second of a track. */
const rateOf = (id: CarId, band: number): number => (TURN * bandRpm(id, band)) / 120;
/** Share of a track's loudness that lies over `hz`. */
const over = (x: Float32Array, hz: number, rate: number): number => loudness(filter(x.slice(), 'high', hz, 0.707, 0, true, rate)) / loudness(x);
const biggestStep = (x: Float32Array): number => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
const CYLINDERS: Record<CarId, number> = { swift: 4, fortuner: 4, brz: 4, porsche: 6, m8: 8, scorpio: 4, alto: 3, wrangler: 6, nano: 2, ferrari: 12, m4: 6, amg: 8 };

describe('engines', () => {
  const gas = new Map(CAR_IDS.map((id) => [id, Array.from({ length: BANDS }, (_, b) => exhaustTrack(id, b, true))] as const));

  it('have tracks from idle to past the red line, all of the same length, finite, and never over full level', () => {
    for (const id of CAR_IDS) {
      expect(bandRpm(id, 0)).toBeCloseTo(specOf(id).engine.idle, 6); expect(bandRpm(id, BANDS - 1)).toBeGreaterThan(specOf(id).engine.redline);
      for (const x of gas.get(id)!) { let top = 0, bad = 0; for (const v of x) { if (!Number.isFinite(v)) bad++; top = Math.max(top, Math.abs(v)); } expect(x.length).toBe(TURN * TURNS); expect(bad, id).toBe(0); expect(top, id).toBeLessThanOrEqual(1); expect(loudness(x), id).toBeGreaterThan(0.08); }
      expect(inletTrack(id, 4).length).toBe(TURN * INLET_TURNS);
    }
  });

  it('sing the note their cylinders fire at, whatever the revs', () => {
    for (const id of CAR_IDS) for (const band of [1, 4, 7]) {
      const x = gas.get(id)![band], n = CYLINDERS[id];
      expect(tone(x, n) + tone(x, n * 2) + tone(x, n * 3), `${id}, band ${band}`).toBeGreaterThan(5 * (tone(x, n * 0.77) + tone(x, n * 1.71) + tone(x, n * 2.63)));
    }
  });

  it('are no organ: no single tone is nearly all of the sound', () => {
    for (const id of CAR_IDS) for (const band of [2, 5, 7]) for (const x of [gas.get(id)![band], inletTrack(id, band)]) {
      let top = 0; for (let k = 1; k <= 24; k++) top = Math.max(top, tone(x, k)); // (a sine has half of the square of its height)
      expect((2 * top * top) / loudness(x) ** 2, `${id}, band ${band}`).toBeLessThan(0.75);
    }
  });

  it('open up: brighter as the revs climb with the throttle open, and duller when it shuts', () => {
    for (const id of CAR_IDS) {
      const share = (band: number): number => over(gas.get(id)![band], 1500, rateOf(id, band));
      if (id !== 'fortuner' && id !== 'scorpio') expect(share(4), id).toBeGreaterThan(share(1) * 1.05); // (a diesel knocks hardest when it turns slowly)
      expect(share(7), id).toBeGreaterThan(share(4) * 1.25);
      for (const band of [3, 6]) expect(over(exhaustTrack(id, band, false), 1500, rateOf(id, band)), id).toBeLessThan(share(band));
    }
  });

  it('close without a click', () => {
    for (const id of CAR_IDS) for (const x of [gas.get(id)![6], exhaustTrack(id, 2, false), inletTrack(id, 5)]) expect(Math.abs(x[0] - x[x.length - 1]), id).toBeLessThanOrEqual(biggestStep(x));
  });

  it('keep their characters: the flat four stumbles, the row of four does not, the racing six is the sharpest, the diesel the dullest', () => {
    const uneven = (id: CarId): number => { const x = gas.get(id)![5]; return (tone(x, 1) + tone(x, 3) + tone(x, 5) + tone(x, 7)) / (tone(x, 4) + tone(x, 8)); };
    expect(uneven('brz')).toBeGreaterThan(2 * uneven('swift'));
    const sharp = CAR_IDS.map((id) => over(gas.get(id)![6], 1500, rateOf(id, 6))), [swift, fortuner, brz, porsche] = sharp;
    expect(Math.max(...sharp)).toBe(porsche); expect(Math.min(...sharp)).toBe(fortuner); expect(swift).not.toBeCloseTo(brz, 3);
    // The V8 beats: its two sides do not blow in turn, which gives odd waves in two turns beside its eight. And more of it is deep than of any other sports car.
    const beat = (id: CarId): number => { const x = gas.get(id)![4]; return (tone(x, 1) + tone(x, 3) + tone(x, 5) + tone(x, 7)) / tone(x, CYLINDERS[id]); }, deep = (id: CarId): number => 1 - over(gas.get(id)![4], 400, rateOf(id, 4));
    expect(beat('m8')).toBeGreaterThan(0.3); expect(deep('m8')).toBeGreaterThan(Math.max(deep('brz'), deep('porsche')));
  });
});

/** The most that any narrow band (a third of its middle) holds of a sound. */
const note = (x: Float32Array): number => { let most = 0; for (let hz = 70; hz < 6000; hz *= 1.15) most = Math.max(most, loudness(filter(x.slice(), 'band', hz, 3.3, 0, false)) ** 2 / loudness(x) ** 2); return most; };

describe('cracks in the exhaust', () => {
  const all = CAR_IDS.map((id) => Array.from({ length: CRACKS }, (_, i) => crack(id, i).channels[0]));

  it('are there at once, and end in silence', () => {
    for (const [c, list] of all.entries()) for (const x of list) {
      let top = 0; for (const v of x) top = Math.max(top, Math.abs(v));
      const from = x.findIndex((v) => Math.abs(v) > 0.1 * top), full = x.findIndex((v) => Math.abs(v) > 0.7 * top);
      expect((full - from) / RATE, CAR_IDS[c]).toBeLessThan(0.0005); expect(top).toBeLessThanOrEqual(1); expect(loudness(x.subarray(x.length - 30))).toBeLessThan(0.01);
    }
  });

  it('have no note: no narrow band holds much of a single bang (the first ones had half of it in one tone, and sounded like bubbles)', () => {
    for (const [c, list] of all.entries()) for (const i of [0, 1, 3]) {
      expect(note(list[i].subarray(0, Math.round(0.12 * RATE))), `${CAR_IDS[c]} ${i}`).toBeLessThan(0.35); // (then: 0.53 to 0.60)
    }
    expect(note(makeSound('knock').channels[0]), 'the gearbox').toBeLessThan(0.4);
  });

  it('differ from each other, and are hardest in the racing car', () => {
    for (const list of all) for (let a = 0; a < CRACKS; a++) for (let b = 0; b < a; b++) {
      let ab = 0, aa = 0, bb = 0; for (let i = 0; i < 1600; i++) { ab += list[a][i] * list[b][i]; aa += list[a][i] ** 2; bb += list[b][i] ** 2; }
      expect(Math.abs(ab) / Math.sqrt(aa * bb)).toBeLessThan(0.97);
    }
    const hard = all.map((list) => list.reduce((s, x) => s + loudness(filter(x.slice(), 'high', 2000, 0.707, 0, false)) / loudness(x), 0) / CRACKS), [swift, fortuner, brz, porsche] = hard;
    expect(porsche).toBeGreaterThan(Math.max(swift, brz)); expect(fortuner).toBeLessThan(Math.min(swift, brz) * 0.7);
  });
});
