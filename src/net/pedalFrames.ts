// Two Drivers: the pedals of the one in the front passenger seat, on their way to the page of whoever steers. The same eight bytes over
// a direct link (its `state` channel) and, for two who have none, through the room, which hands them to that driver alone. Always the whole
// state, so one that is lost does not matter. All little-endian:
//   0 u8 type, 1 u8 flags (1: handbrake), 2..3 u16 number (counts up), 4..5 u16 run id (low bits), 6 u8 gas x 255, 7 u8 brake x 255
// Who sent it is known from the link or the socket, never from the frame.
import type { Pedals } from '../game/pedals';

/** (1 and 2 are the room's frames in protocol.ts, 3 to 6 those of a link in linkFrames.ts.) */
export const PEDALS_TYPE = 7;
export const PEDALS_BYTES = 8;
const HANDBRAKE = 1;

/** A frame as it is read. */
export interface PedalFrame extends Pedals { seq: number; run: number }
export const newPedalFrame = (): PedalFrame => ({ seq: 0, run: 0, throttle: 0, brake: 0, handbrake: false });

const byte = (v: number): number => (v > 0 ? Math.round(255 * Math.min(1, v)) : 0);

export function encodePedals(seq: number, runId: number, p: Readonly<Pedals>, out: DataView): void {
  out.setUint8(0, PEDALS_TYPE);
  out.setUint8(1, p.handbrake ? HANDBRAKE : 0);
  out.setUint16(2, seq & 0xffff, true);
  out.setUint16(4, runId & 0xffff, true);
  out.setUint8(6, byte(p.throttle));
  out.setUint8(7, byte(p.brake));
}

/** False: it is none. */
export function decodePedals(view: DataView, out: PedalFrame): boolean {
  if (view.byteLength !== PEDALS_BYTES || view.getUint8(0) !== PEDALS_TYPE) return false;
  out.handbrake = (view.getUint8(1) & HANDBRAKE) !== 0;
  out.seq = view.getUint16(2, true);
  out.run = view.getUint16(4, true);
  out.throttle = view.getUint8(6) / 255;
  out.brake = view.getUint8(7) / 255;
  return true;
}
