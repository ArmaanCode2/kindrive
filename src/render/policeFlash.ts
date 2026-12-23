// When the lamps of a police car burn: numbers only. Red and blue take turns, each side blinking twice; for some seconds the two
// outer lamps, then crosswise. Flashing can hurt people: no lamp comes on more than three times in any second, and neither do all
// police cars together, whose light meets on the same road: they blink at the same moments, each with a side and an order of its own.
// Pulses are long enough for 30 pictures a second and for a mirror drawn in every third of them.

/** One turn of red and blue, s; the second blink of a side comes this long after its first; how long a blink takes to come, to stay and to go. */
export const FLASH = { turn: 1.62, again: 0.21, rise: 0.025, hold: 0.085, end: 0.165, /** Between two blinks a lamp is not dark. */ rest: 0.05 } as const;
/** So many turns side by side, then so many crosswise. */
const STRAIGHT = 5, CROSSED = 4;

const blink = (t: number): number => (t < 0 || t > FLASH.end ? 0 : t < FLASH.rise ? t / FLASH.rise : t < FLASH.hold ? 1 : (FLASH.end - t) / (FLASH.end - FLASH.hold));
/** Two blinks from 0 s on. */
const twice = (t: number): number => Math.max(blink(t), blink(t - FLASH.again));

/**
 * How bright a lamp is, 0..1. `group`: as in policeKit.ts, 1 to 6; `t`: a clock, s; `slot`: whose car, half of them begin
 * with the other colour. `calm`: no flashing, both colours burn and lean slowly from one to the other.
 */
export function lampLevel(group: number, t: number, slot: number, calm = false): number {
  const red = group <= 2 || group === 5;
  if (calm) return 0.5 + (red ? 0.14 : -0.14) * Math.sin((t / 5 + slot * 0.23) * 2 * Math.PI);
  const at = t / FLASH.turn + slot * 1.5, turn = Math.floor(at), half = (at - turn) * FLASH.turn, round = ((turn % (STRAIGHT + CROSSED)) + STRAIGHT + CROSSED) % (STRAIGHT + CROSSED);
  const crossed = round >= STRAIGHT && (group === 2 || group === 3), second = red === crossed;
  // Where the order changes, the lamps that change sides leave out their first turn: else they would blink four times running.
  if ((round === 0 || round === STRAIGHT) && (group === 2 || group === 3) && !second) return FLASH.rest;
  return FLASH.rest + (1 - FLASH.rest) * twice(second ? half - FLASH.turn / 2 : half);
}
