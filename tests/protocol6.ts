// What protocol 6 added to every room and run, for tests that are about something else.
import { MAX_PLAYERS } from '../src/net/protocol';
import type { CarId } from '../src/vehicle/cars';
export { RANDOM_SKY } from '../src/world/conditions';
export { CRUISE } from '../src/game/race'; // (protocol 10)

export const NO_CARS: (CarId | null)[] = Array<null>(MAX_PLAYERS).fill(null);
