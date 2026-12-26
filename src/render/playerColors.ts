// Body colour per player slot: saturated, so player cars stand out from the muted traffic palette.
// Slot 0 keeps the solo car's red. The lobby roster shows the same colours as swatches.
import type { CarId } from '../vehicle/cars';

export const SLOT_COLORS = [0xc8302c, 0x2f6fd6, 0xe0b020, 0x2e9e4f, 0xe86a1c, 0x8a52d6, 0x16b3b0, 0xe0559b] as const;

export function slotColor(slot: number): number {
  return SLOT_COLORS[((slot % SLOT_COLORS.length) + SLOT_COLORS.length) % SLOT_COLORS.length];
}

/** Alone on the road a car may wear its own colours: the Porsche is yellow and black, the Nano orange, the Ferrari a deeper red. */
export const soloColor = (car: CarId): number => (car === 'porsche' ? 0xf0b616 : car === 'nano' ? 0xe8600f : car === 'ferrari' ? 0xb8080c : slotColor(0));

export function slotCss(slot: number): string {
  return `#${slotColor(slot).toString(16).padStart(6, '0')}`;
}
