// Sitting in the Wrangler (inside.ts says what each entry means).
import { plain } from './plain';
import type { CarInside } from './inside';

export const WRANGLER: CarInside = {
  hands: [(14 * Math.PI) / 180, (166 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [1024, 256],
  screens: [{ at: [0.385, 1.26, 0.39], width: 0.3, height: 0.12, lean: 0.36, shows: [0, 0, 512, 256] }],
  draw: plain,
  mirror: { at: [0, 1.595, 0.265], width: 0.24, height: 0.055, turn: 0.2, lean: -0.05 },
  doorMirror: { at: [0.884, 1.332, 0.29], width: 0.14, height: 0.14, turn: -0.2, lean: 0.02 },
  raise: 0.02, roof: [1.8, 0.64, -1.62, 0.36], sill: 1.27, side: 0.78, glow: null,
};
