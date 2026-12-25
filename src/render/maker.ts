// Orders for the worker that makes the finer levels of the players' cars and the characters (carMaker.ts), and what becomes of the
// shapes it sends. Where there is no worker, or it fails, everything is made on the page as before, a piece a picture.
import type { CharacterId } from '../game/characters';
import type { CarId } from '../vehicle/cars';
import { takeCabin, type Cabin } from './cabinKit';
import type { Order } from './carMaker';
import { unpack, type Parcel } from './parcel';
import { hasPerson, loadPerson, takePerson, type PersonShapes } from './people';
import type { PersonPack } from './people/pack';
import { hasCar, loadCar, packOf, takeMade } from './playerModels';

/** The worker keeps some megabytes: with nothing to do for so long it is closed. */
const IDLE_MS = 20_000;
/** It answers within this, or is not asked any more. */
const PATIENCE_MS = 30_000;

type Answer = { n: number; parcel?: Parcel; error?: string };
let start: () => Worker = () => new Worker(new URL('./makerWorker.ts', import.meta.url), { type: 'module', name: 'kindrive-maker' });
let worker: Worker | null = null, broken = false, orders = 0, idle: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, { done: (made: unknown) => void; failed: (why: Error) => void; late: ReturnType<typeof setTimeout> }>();

/** For the tests: another worker, and everything as at the start. */
export function useWorker(make: () => Worker): void { stop(); start = make; broken = false; }

function stop(): void {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) { clearTimeout(w.late); w.failed(new Error('the maker has stopped')); }
  waiting.clear();
}
/** No worker in this browser, or it does not work: never again on this visit. */
function giveUp(): void { broken = true; stop(); }

function answered(a: Answer): void {
  const w = waiting.get(a.n);
  if (!w) return;
  waiting.delete(a.n);
  clearTimeout(w.late);
  if (waiting.size === 0) { clearTimeout(idle); idle = setTimeout(() => { if (waiting.size === 0) stop(); }, IDLE_MS); }
  try {
    if (!a.parcel) throw new Error(a.error);
    w.done(unpack(a.parcel));
  } catch (err) { w.failed(err as Error); }
}

function send(order: Order): Promise<unknown> {
  if (broken || typeof Worker === 'undefined') return Promise.reject(new Error('no worker'));
  return new Promise((done, failed) => {
    try {
      if (!worker) {
        worker = start();
        worker.onmessage = (e: MessageEvent<Answer>) => answered(e.data);
        worker.onerror = giveUp;
      }
      const n = ++orders;
      waiting.set(n, { done, failed, late: setTimeout(giveUp, PATIENCE_MS) });
      worker.postMessage({ n, order });
    } catch (err) {
      failed(err as Error);
      giveUp();
    }
  });
}

/** A finer level of a car. True: it is here and ready to be drawn; false: only its file is here, and its `steps` are to be done. Fails if it does not come. */
export function bringCar(id: CarId, level: 0 | 1): Promise<boolean> {
  const key = `${id} ${level}`; let c = coming.get(key);
  if (!c) coming.set(key, (c = bring(id, level).finally(() => coming.delete(key))));
  return c;
}
/** On their way: asked for twice (the quality was changed meanwhile) a level comes once. */
const coming = new Map<string, Promise<boolean>>();
async function bring(id: CarId, level: 0 | 1): Promise<boolean> {
  if (hasCar(id, level)) return false;
  try {
    const { made, cabin } = await send({ car: id, level, simple: packOf(id) }) as { made: [string, unknown][]; cabin: Cabin };
    if (hasCar(id, level)) return false;
    takeMade(id, level, made);
    takeCabin(id, level, cabin);
    return true;
  } catch {
    await loadCar(id, level);
    return false;
  }
}

/** A character, with the shapes of every level. */
export async function bringPerson(look: CharacterId): Promise<void> {
  if (hasPerson(look)) return;
  try {
    const { shapes, ...rest } = await send({ person: look }) as Pick<PersonPack, 'colors' | 'sleeve' | 'hand'> & { shapes: PersonShapes[] };
    await takePerson(look, rest, shapes);
  } catch {
    await loadPerson(look);
  }
}
