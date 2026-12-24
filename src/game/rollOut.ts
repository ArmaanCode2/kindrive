// Who drives while the picture shows the finish in slow motion (finishShow.ts): nobody sees the road then, so the car keeps its lane
// by itself and joins the traffic in it: at its speed, in the middle of a gap. So whoever takes the wheel again has free road before
// and behind. It is a ghost meanwhile (Simulation.coast), and drives through whoever is in the way. No allocation per frame.
import { carsInRange, LANES, MODELS, OUR_LANE_INDEXES, type TrafficCar } from '../traffic/conveyor';
import { LOCK_GRIP } from '../vehicle/handling';
import { ROAD } from '../world/road';
import { SHOWN_SECONDS } from './finishShow';
import type { SimInput, Simulation } from './simulation';

/**
 * It aims at the lane this many seconds ahead, no nearer and no further than so many metres; `gain`: how much of the turning that
 * takes it asks for; `turn`: how quickly the wheel follows, 1/s; `most`: it never steers harder. (temp/tools/rollout.ts measures it: further ahead it cuts the bends.)
 */
export const AIM = { ahead: 0.6, near: 12, far: 60, gain: 0.7, turn: 12, most: 0.8 };
/** So far it looks for traffic, m; so much room it wants before and behind, between the middles of the cars; and how much faster or slower than the lane it may be for that, m/s. */
const SEES = 70, ROOM = 26, HURRY = 7, WAIT = 9;

/** Which way the car points, rad: 0 along +Z, more to the left. */
function pointing(sim: Simulation): number {
  const c = sim.snapshot.carCurr;
  return Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));
}

export class RollOut {
  private lane = LANES[OUR_LANE_INDEXES[0]];
  private steer = 0;
  private since = 0;
  private readonly to = { x: 0, y: 0, z: 0 };
  private readonly cars: TrafficCar[] = [];

  /** From where the car is: the lane it is in, or the one next to it. */
  begin(sim: Simulation): void {
    // (Where it is going to be in a moment: whoever crosses the gate on their way to the next lane ends up there.)
    const c = sim.snapshot.carCurr, z = c.z + sim.snapshot.originZ, off = sim.road.offsetAt(c.x, z) + Math.sin(pointing(sim) - Math.atan(sim.road.lateralSlope(z))) * sim.snapshot.speed * 0.5;
    this.lane = LANES[OUR_LANE_INDEXES[0]];
    for (const i of OUR_LANE_INDEXES) if (Math.abs(LANES[i].offset - off) < Math.abs(this.lane.offset - off)) this.lane = LANES[i];
    this.steer = sim.snapshot.steer;
    this.since = 0;
  }

  drive(sim: Simulation, dt: number, out: SimInput): void {
    const s = sim.snapshot, c = s.carCurr, at = c.z + s.originZ;
    const look = Math.min(AIM.far, Math.max(AIM.near, s.speed * AIM.ahead));
    sim.road.pointAt(at + look, this.lane.offset, this.to);
    let off = Math.atan2(this.to.x - c.x, this.to.z - at) - pointing(sim);
    if (off > Math.PI) off -= 2 * Math.PI; else if (off < -Math.PI) off += 2 * Math.PI;
    // The bend that leads through that point, as the turning it takes at this speed: a share of what full steering gives.
    const want = (AIM.gain * 2 * Math.sin(off) * s.speed * s.speed) / (look * LOCK_GRIP);
    this.steer += (Math.max(-AIM.most, Math.min(AIM.most, want)) - this.steer) * Math.min(1, dt * AIM.turn);
    this.since += dt;
    // (What it does first is what the picture shows: there it only rolls, no brake lights.)
    const faster = this.since < SHOWN_SECONDS + 0.1 ? 0 : this.lane.velocity + this.toGap(sim, at) - s.speed;
    out.steer = this.steer;
    out.analog = true; // (as it is: not smoothed as keys are)
    out.stick = false;
    out.handbrake = false;
    out.throttle = faster > 0 ? Math.min(0.85, 0.15 + faster * 0.2) : 0;
    out.brake = faster < -1.5 ? Math.min(0.8, 0.05 - faster * 0.05) : 0;
    out.shift = 0;
  }

  /** How much faster (or slower) than its lane it has to be to come to the middle of the gap it is in, or far enough from the only car near. */
  private toGap(sim: Simulation, at: number): number {
    const n = carsInRange(sim.trafficSeed, sim.runTime, at - SEES, at + SEES, this.cars, OUR_LANE_INDEXES), half = ROAD.laneWidth * 0.75;
    let ahead = Number.POSITIVE_INFINITY, behind = Number.POSITIVE_INFINITY;
    for (let i = 0; i < n; i++) {
      const car = this.cars[i], room = MODELS[car.model].length / 2 - 2; // (a bus needs more of it)
      if (Math.abs(car.offset - this.lane.offset) > half || sim.snapshot.removedIds.has(car.id)) continue;
      const d = car.z - at;
      if (d >= 0) ahead = Math.min(ahead, d - room); else behind = Math.min(behind, -d - room);
    }
    const shift = ahead < ROOM && behind < ROOM ? (ahead - behind) / 2 : ahead < ROOM ? ahead - ROOM : behind < ROOM ? ROOM - behind : 0;
    return Math.max(-WAIT, Math.min(HURRY, shift * 0.6));
  }
}
