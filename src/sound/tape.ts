// What the page and the worker that makes the sounds (synth.ts, engine.ts) both have to know, and nothing else: so the page
// does not carry the makers of the sounds as well.
import { specOf, type CarId } from '../vehicle/cars';

/** Samples per second of everything here: enough for the hiss of rain and the ring of glass. */
export const RATE = 32000;

/** One sound. */
export interface Sound { channels: Float32Array[]; loop: boolean }

/** All but the engines, what is needed first at the front (the first eight are those of the interface). */
export const SOUNDS = [
  'click', 'ready', 'join', 'leave', 'count', 'go', 'points', 'over',
  'horn', 'tick', 'tock', 'knock', 'crash1', 'crash2', 'thud1', 'thud2', 'bump', 'whine', 'turbo',
  'squeal', 'spray', 'wind', 'road', 'grooves', 'passing', 'scrape', 'rain', 'roof', 'near1', 'near2', 'far1', 'far2',
  'sink', 'finish', 'win', 'tap', 'cloth', 'boost', 'flat',
] as const;
export type SoundName = (typeof SOUNDS)[number];

/** Tracks for each engine, from idle to a little over the redline, each this many times the revs of the one below. */
export const BANDS = 8;
export function bandRpm(id: CarId, band: number): number {
  const { idle, redline } = specOf(id).engine;
  return idle * ((redline * 1.02) / idle) ** (band / (BANDS - 1));
}

// An engine is a tape with a track for each band of revs. Every track is laid out by the crankshaft and not by the clock: two
// turns of it are always TURN samples long. So the tape runs at the speed of the revs, all tracks keep in step for ever, and
// going from one to the next makes no hole and no flutter (loops of their own would each run at another place of the turn).
// There are three: the exhaust with the throttle open and with it shut, and the inlet. (Not one with all of the tracks: the
// browser needs four times as long for sixteen channels as for eight.) A round takes 1.9 s at 8200 revs and 17 s at idle; the
// player (soundSystem.ts) lets each begin somewhere else, so that no pattern comes back in time.
export const TURN = 1024;
/** Double turns on the tape of the exhaust, and on that of the inlet: not the same, so that they do not begin anew together. */
export const TURNS = 128, INLET_TURNS = 97;
/** Revs at which a tape plays at its own speed. */
export const TAPE_RPM = (120 * RATE) / TURN;
/** Different cracks in the exhaust of each car. */
export const CRACKS = 7;
