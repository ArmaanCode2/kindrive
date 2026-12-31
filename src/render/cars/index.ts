// The inside of each car.
import type { CarId } from '../../vehicle/cars';
import { ALTO } from './alto';
import { AMG } from './amg';
import { FERRARI } from './ferrari';
import { BRZ } from './brz';
import { FORTUNER } from './fortuner';
import type { CarInside } from './inside';
import { M4 } from './m4';
import { M8 } from './m8';
import { NANO } from './nano';
import { SCORPIO } from './scorpio';
import { PORSCHE } from './porsche';
import { SWIFT } from './swift';
import { WRANGLER } from './wrangler';

export const INSIDES: Readonly<Record<CarId, CarInside>> = { swift: SWIFT, fortuner: FORTUNER, brz: BRZ, porsche: PORSCHE, m8: M8, scorpio: SCORPIO, alto: ALTO, wrangler: WRANGLER, nano: NANO, ferrari: FERRARI, m4: M4, amg: AMG };
