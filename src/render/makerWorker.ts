// The worker of maker.ts. One order after the other; it is closed when there are none for a while.
import { make, type Order } from './carMaker';

let last: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<{ n: number; order: Order }>) => {
  const { n, order } = e.data;
  last = last.then(() => make(order)).then(({ parcel, hand }) => self.postMessage({ n, parcel }, { transfer: hand })).catch((err: unknown) => self.postMessage({ n, error: String(err) })); // (every order is answered: the page waits for it)
};
