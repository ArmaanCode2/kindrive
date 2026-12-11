// Own car state for the wire, filled from the simulation snapshot (as the game client does it):
// world z = physics z + floating origin, run time and tick of the pose, flags from the snapshot.
import type { Simulation } from '../src/game/simulation';
import type { CarStateRecord } from '../src/net/contracts';
import { CAR_FLAG } from '../src/net/protocol';

/** CAR_FLAG bits. `brake` is the brake actually applied (0..1); `speed` is forward speed (m/s). */
export function carFlags(paused: boolean, ghost: boolean, brake: number, speed: number, handbrake: boolean,
  airborne: boolean): number {
  let f = 0;
  if (paused) f |= CAR_FLAG.PAUSED;
  if (brake > 0.05) f |= CAR_FLAG.BRAKING;
  if (speed < -0.5) f |= CAR_FLAG.REVERSING;
  if (handbrake) f |= CAR_FLAG.HANDBRAKE;
  if (airborne) f |= CAR_FLAG.AIRBORNE;
  if (ghost) f |= CAR_FLAG.GHOST;
  return f;
}

const angvel = { x: 0, y: 0, z: 0 };

/** Fill `out` with the car's state after the latest step. `slot` is own slot (the server overwrites it). */
export function fillCarState(sim: Simulation, slot: number, handbrake: boolean, out: CarStateRecord): void {
  const s = sim.snapshot;
  const c = s.carCurr;
  out.playerId = slot;
  out.flags = carFlags(s.paused, s.ghost, s.brake, s.speed, handbrake, sim.car.airborneSeconds > 0);
  out.tick = s.tick & 0xffff;
  out.runMs = Math.round(s.runTime * 1000);
  out.px = c.x;
  out.py = c.y;
  out.pz = c.z + s.originZ;
  out.qx = c.qx; out.qy = c.qy; out.qz = c.qz; out.qw = c.qw;
  out.vx = s.velocity.x; out.vy = s.velocity.y; out.vz = s.velocity.z;
  const w = sim.car.body.angvel(angvel);
  out.wx = w.x; out.wy = w.y; out.wz = w.z;
  out.steer = Math.max(-1, Math.min(1, s.steer));
  out.throttle = s.throttle;
  out.brake = s.brake;
}
