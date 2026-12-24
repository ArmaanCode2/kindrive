// The inside of each car.
import type { CarId } from '../../vehicle/cars';
import { BRZ } from './brz';
import { FORTUNER } from './fortuner';
import type { CarInside } from './inside';
import { M8 } from './m8';
import { PORSCHE } from './porsche';
import { SWIFT } from './swift';

export const INSIDES: Readonly<Record<CarId, CarInside>> = { swift: SWIFT, fortuner: FORTUNER, brz: BRZ, porsche: PORSCHE, m8: M8 };
