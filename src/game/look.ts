// Head direction and free-look math (P3), pure and allocation-free.
//
// Angles are relative to the car's forward axis: yaw positive = left, pitch positive = up, the same as
// the camera rig's free-look in cockpit view and the HEAD_STATE frame (protocol.ts).
import type { CameraMode } from '../render/cameras';

/** A little less than half a turn: at half a turn others could not tell over which shoulder somebody looks, and that is where they lean. */
export const HEAD_YAW_LIMIT = 3.1;
export const HEAD_PITCH_LIMIT = Math.PI / 2;
/** How fast a drawn head turns toward the latest received direction (1/s; ~80 ms to cover most of a step). */
const HEAD_FOLLOW_RATE = 12;

export interface HeadAngles { yaw: number; pitch: number }

const clamp = (v: number, lim: number) => (v > lim ? lim : v < -lim ? -lim : v);

/**
 * The head direction a player sends: their free-look in cockpit view; straight ahead in the chase views,
 * where free-look orbits the camera around the car instead of turning the head.
 */
export function headFromLook(mode: CameraMode, lookYaw: number, lookPitch: number, out: HeadAngles): void {
  if (mode !== 'cockpit' || !Number.isFinite(lookYaw) || !Number.isFinite(lookPitch)) {
    out.yaw = 0;
    out.pitch = 0;
    return;
  }
  out.yaw = clamp(lookYaw, HEAD_YAW_LIMIT);
  out.pitch = clamp(lookPitch, HEAD_PITCH_LIMIT);
}

/** Turn `current` toward `target` (head direction arrives at 10 Hz). From one shoulder to the other by way of the front, as a neck does: never round the back. */
export function smoothAngle(current: number, target: number, dt: number, rate = HEAD_FOLLOW_RATE): number {
  if (!(dt > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Mouse/stick look deltas with the camera settings applied: sensitivity on both axes, invert on vertical. */
export function scaleLook(dx: number, dy: number, sensitivity: number, invert: boolean, out: { x: number; y: number }): void {
  out.x = dx * sensitivity;
  out.y = (invert ? -dy : dy) * sensitivity;
}
