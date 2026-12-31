// Body colour per player slot: saturated, so player cars stand out from the muted traffic palette.
// Slot 0 keeps the solo car's red. The lobby roster shows the same colours as swatches.
import type { CarId } from '../vehicle/cars';
import { PAINTS } from './paints';
import { isPictured } from './skins';

export const SLOT_COLORS = [0xc8302c, 0x2f6fd6, 0xe0b020, 0x2e9e4f, 0xe86a1c, 0x8a52d6, 0x16b3b0, 0xe0559b] as const;

export function slotColor(slot: number): number {
  return SLOT_COLORS[((slot % SLOT_COLORS.length) + SLOT_COLORS.length) % SLOT_COLORS.length];
}

/** Alone on the road the Nano wears a colour of its own: orange. */
export const soloColor = (car: CarId): number => (car === 'nano' ? 0xe8600f : slotColor(0));

/** The colour a car is drawn in when `color` is its driver's. The sports cars wear their own paint, whoever drives them (paints.ts; those with pictures, skins/: white takes nothing from it). As police cars they have the driver's band as all others (policeGlsl.ts). */
export const worn = (car: CarId, color: number, police = false): number => (police ? color : isPictured(car) ? 0xffffff : PAINTS[car]?.color ?? color);

export function slotCss(slot: number): string {
  return `#${slotColor(slot).toString(16).padStart(6, '0')}`;
}
