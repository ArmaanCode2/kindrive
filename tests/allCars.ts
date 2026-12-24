import { loadCar, showCar } from '../src/render/playerModels';
import { CAR_IDS } from '../src/vehicle/cars';

/** The simple version of every car is here, as in the game some seconds after the menu came up. (`await` it at the top of a test file.) */
export async function allCars(): Promise<void> {
  await Promise.all(CAR_IDS.map(async (id) => { await loadCar(id, 2); showCar(id); }));
}
