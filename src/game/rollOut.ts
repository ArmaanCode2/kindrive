// Who drives while the picture shows the finish in slow motion (finishShow.ts): nobody sees the road then, so the car keeps its lane
// and comes down to the speed of the traffic by itself. It is a ghost meanwhile (Simulation.coast). No allocation.
import { ROAD } from '../world/road';
import type { SimInput, Simulation } from './simulation';

/** It comes down to this speed, m/s (the fast lane drives 33), and does not get slower than the other. */
const FASTEST = 32, SLOWEST = 22;
/** How hard it steers for each rad it points past the lane, and how quickly the wheel follows, 1/s. */
const GAIN = 2.6, TURN = 4;

export class RollOut {
  private offset = 0;
  private steer = 0;
  private readonly to = { x: 0, y: 0, z: 0 };

  /** From where the car is: the lane it is in, or the one next to it. */
  begin(sim: Simulation): void {
    const c = sim.snapshot.carCurr, off = sim.road.offsetAt(c.x, c.z + sim.snapshot.originZ);
    let best = 0;
    for (let lane = 1; lane < ROAD.lanes; lane++) if (Math.abs(ROAD.laneOffset(lane, -1) - off) < Math.abs(ROAD.laneOffset(best, -1) - off)) best = lane;
    this.offset = ROAD.laneOffset(best, -1);
    this.steer = sim.snapshot.steer;
  }

  drive(sim: Simulation, dt: number, out: SimInput): void {
    const s = sim.snapshot, c = s.carCurr, at = c.z + s.originZ;
    // A point of the lane as far ahead as in most of a second, nearer in a bend.
    const look = Math.min(34, Math.max(12, Math.min(s.speed * 0.8, 0.1 / Math.max(1e-5, Math.abs(sim.road.lateralBend(at + 10))))));
    sim.road.pointAt(at + look, this.offset, this.to);
    let off = Math.atan2(this.to.x - c.x, this.to.z - at) - Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
    if (off > Math.PI) off -= 2 * Math.PI; else if (off < -Math.PI) off += 2 * Math.PI;
    const want = Math.max(-1, Math.min(1, off * GAIN));
    this.steer += (want - this.steer) * Math.min(1, dt * TURN * 3);
    out.steer = this.steer;
    out.analog = true; // (as it is: not smoothed as keys are)
    out.stick = false;
    out.handbrake = false;
    out.brake = s.speed > FASTEST ? Math.min(0.45, 0.12 + (s.speed - FASTEST) * 0.03) : 0;
    out.throttle = s.speed < SLOWEST ? 0.55 : 0;
    out.shift = 0;
  }
}
