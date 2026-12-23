// What a car's own pedals do to its speed on a straight, level road, without a physics engine: the steady answer of the
// same tyres, brakes and air as in playerCar.ts (tests/vehicle/pull.test.ts holds the two together). For the stand-ins of
// friends' cars (game/bumpCars.ts): the friend's state tells the pedals, not what they do. A full pedal brakes with 12 to
// 16 m/s2 at 100 km/h and with 15 to 21 at 200, where the air presses the car down: no single number would do.
import type { CarSpec } from './cars';
import { CAR_DIMENSIONS, GRAVITY, HANDBRAKE_TORQUE, LOAD_SENSITIVITY, ROLLING } from './playerCar';
import { frictionAt, SLIDE_GRIP } from './tyre';

const R = CAR_DIMENSIONS.wheelRadius;
const BASE = 2 * CAR_DIMENSIONS.wheelBaseHalf;
/** The body's origin above the road, m (BODY_ORIGIN_HEIGHT in game/simulation.ts). */
const STANDS = 0.57;

const clamp = (v: number, most: number): number => (v > most ? most : v < -most ? -most : v);

/**
 * How fast the speed changes, m/s2 along the car. `v`: forward, m/s. `brake`: the pedal, 0..1. `engine`: torque on the driven
 * wheels (Drivetrain.torque), N m. `grip`: of the road, 1 = dry. (It may ask for more than stops the car within a step.)
 */
export function pullAlong(spec: CarSpec, v: number, brake: number, handbrake: boolean, engine: number, grip: number): number {
  const weight = spec.mass * GRAVITY, down = spec.downforce * v * v, way = v > 0 ? 1 : v < 0 ? -1 : 0;
  const front0 = weight * (0.5 + spec.comZ / BASE) + down * spec.downFront, lift = (STANDS + spec.comY) / BASE;
  const pedal = brake * spec.brakes, inFront = spec.driven === 'front';
  let force = 0;
  for (let i = 0; i < 3; i++) {
    // Braking leans the car on its front wheels, and what they grip changes how hard it brakes: three rounds settle it.
    const front = Math.min(weight + down, Math.max(0, front0 - force * lift)), rear = weight + down - front;
    const most = frictionAt(rear / 2, weight / 4, spec.gripRear, LOAD_SENSITIVITY) * grip * rear;
    force = clamp(((inFront ? engine : 0) - way * pedal * spec.brakeFront) / R - way * ROLLING * front, frictionAt(front / 2, weight / 4, spec.gripFront, LOAD_SENSITIVITY) * grip * front)
      + clamp(((inFront ? 0 : engine) - way * (pedal * (1 - spec.brakeFront) + (handbrake ? 2 * HANDBRAKE_TORQUE : 0))) / R - way * ROLLING * rear, handbrake ? most * SLIDE_GRIP : most);
  }
  return (force - spec.drag * v * Math.abs(v)) / spec.mass;
}
