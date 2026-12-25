// Makes the finer levels of a car and the characters beside the page (maker.ts sends the orders): reading such a file and making its
// shapes takes 100 to 300 ms, in pieces of up to 50 ms, and every one of them was a picture that came late. Here it takes as long
// as it likes.
import type { CharacterId } from '../game/characters';
import type { CarId } from '../vehicle/cars';
import { cabinOf, cabinSteps } from './cabinKit';
import { pack, type Parcel } from './parcel';
import { loadPerson, personPack, personShapes, type PersonLevel } from './people';
import type { CarPack } from './models/pack';
import { loadCar, madeOf, showCar, steps, takePack } from './playerModels';

/** `simple`: the file of levels 2 and 3, which the page has already: parts of it are in every level. */
export type Order = { car: CarId; level: 0 | 1; simple: CarPack } | { person: CharacterId };

export async function make(order: Order): Promise<{ parcel: Parcel; hand: ArrayBuffer[] }> {
  if ('person' in order) {
    await loadPerson(order.person);
    const { colors, sleeve, hand } = personPack(order.person)!;
    return pack({ colors, sleeve, hand, shapes: ([0, 1, 2] as PersonLevel[]).map((l) => personShapes(order.person, l)) });
  }
  const { car, level } = order;
  takePack(car, order.simple);
  showCar(car);
  await loadCar(car, level);
  for (const step of [...steps(car, level), ...cabinSteps(car, level)]) step();
  return pack({ made: madeOf(car, level), cabin: cabinOf(car, level) });
}
