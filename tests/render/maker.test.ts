// The finer levels of cars and the characters are made in a worker (maker.ts): what arrives on the page is what the page would have
// made itself, and without a worker it does.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

type Side = { maker: typeof import('../../src/render/maker'); work: typeof import('../../src/render/carMaker'); cars: typeof import('../../src/render/playerModels'); cabins: typeof import('../../src/render/cabinKit'); people: typeof import('../../src/render/people') };
/** The game's modules anew, as in a page or a worker of its own. */
async function side(): Promise<Side> {
  vi.resetModules();
  return { maker: await import('../../src/render/maker'), work: await import('../../src/render/carMaker'), cars: await import('../../src/render/playerModels'), cabins: await import('../../src/render/cabinKit'), people: await import('../../src/render/people') };
}
/** A worker that is another copy of the modules: messages are cloned and arrays handed over, as a browser does it. */
const workerOf = (there: Side, asked: string[]) => class {
  onmessage: ((e: { data: unknown }) => void) | null = null; onerror: (() => void) | null = null;
  postMessage({ n, order }: { n: number; order: import('../../src/render/carMaker').Order }): void {
    asked.push('car' in order ? `${order.car} ${order.level}` : order.person);
    void there.work.make(order).then(({ parcel, hand }) => this.onmessage?.({ data: structuredClone({ n, parcel }, { transfer: hand }) }), (e: unknown) => this.onmessage?.({ data: { n, error: String(e) } }));
  }
  terminate(): void {}
} as unknown as new () => Worker;

function same(a: THREE.BufferGeometry | null, b: THREE.BufferGeometry | null, what: string): void {
  if (!a || !b) { expect(a, what).toBe(b); return; }
  expect(Object.keys(a.attributes).sort(), what).toEqual(Object.keys(b.attributes).sort());
  for (const [name, x, y] of [...Object.keys(a.attributes).map((k) => [k, a.getAttribute(k), b.getAttribute(k)] as const), ['index', a.index, b.index] as const]) {
    if (!x || !y) { expect(x, `${what} ${name}`).toBe(y); continue; }
    expect([x.count, x.itemSize, x.normalized, x.array.constructor.name], `${what} ${name}`).toEqual([y.count, y.itemSize, y.normalized, y.array.constructor.name]);
    const bytes = (v: ArrayBufferView): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
    expect(bytes(x.array).equals(bytes(y.array)), `${what} ${name}`).toBe(true);
  }
}

let direct: Side, there: Side;
beforeAll(async () => { direct = await side(); there = await side(); }, 60000);
afterEach(() => { vi.unstubAllGlobals(); });

describe('the maker', () => {
  it('brings a level of a car that is, number for number, what the page would have made', async () => {
    const page = await side(), asked: string[] = []; vi.stubGlobal('Worker', class {}); page.maker.useWorker(() => new (workerOf(there, asked))());
    for (const s of [page, direct]) { await s.cars.loadCar('brz', 2); s.cars.showCar('brz'); }
    await direct.cars.loadCar('brz', 1); for (const step of [...direct.cars.steps('brz', 1), ...direct.cabins.cabinSteps('brz', 1)]) step();
    expect(page.cars.readyLevel('brz', 1)).toBe(2);
    expect(await page.maker.bringCar('brz', 1)).toBe(true); expect(asked).toEqual(['brz 1']);
    expect(page.cars.readyLevel('brz', 1)).toBe(1); expect(page.cars.hasCar('brz', 1)).toBe(true); expect(page.cars.steps('brz', 1)).toEqual([]); expect(page.cabins.cabinSteps('brz', 1)).toEqual([]);
    const a = page.cars.playerCar('brz', 1), b = direct.cars.playerCar('brz', 1);
    for (const k of ['body', 'hood', 'windows', 'screen', 'whole'] as const) same(a[k], b[k], k);
    same(a.indicators.mesh, b.indicators.mesh, 'indicators'); expect(a.indicators.glows).toEqual(b.indicators.glows);
    expect(a.windscreen.map((v) => v.toArray())).toEqual(b.windscreen.map((v) => v.toArray())); expect(a.windscreen[0]).toBeInstanceOf(THREE.Vector3);
    for (const fast of [false, true]) same(page.cars.playerWheel('brz', 1, fast), direct.cars.playerWheel('brz', 1, fast), `wheel ${fast}`);
    const c = page.cabins.cabinOf('brz', 1), d = direct.cabins.cabinOf('brz', 1);
    for (const k of ['fixed', 'frame', 'rim', 'screen'] as const) same(c[k], d[k], k);
    expect([c.low.toArray(), c.up.toArray(), c.wide]).toEqual([d.low.toArray(), d.up.toArray(), d.wide]);
    expect(c.rim).toBe(page.cars.cabinParts('brz', 1).rim); // (one thing in two places is still one: it goes to the graphics card once)
    expect(a.body.boundingSphere!.radius).toBeCloseTo(b.body.boundingSphere!.radius, 6);
    expect(await page.maker.bringCar('brz', 1)).toBe(false); expect(asked).toHaveLength(1); // it is here
  }, 60000);

  it('makes the next one too, after its arrays went to the page', async () => {
    const page = await side(), asked: string[] = []; vi.stubGlobal('Worker', class {}); page.maker.useWorker(() => new (workerOf(there, asked))());
    await page.cars.loadCar('brz', 2); page.cars.showCar('brz'); await direct.cars.loadCar('brz', 0); for (const step of direct.cars.steps('brz', 0)) step();
    expect(await page.maker.bringCar('brz', 0)).toBe(true); same(page.cars.playerCar('brz', 0).body, direct.cars.playerCar('brz', 0).body, 'body'); same(page.cars.playerCar('brz', 0).whole, direct.cars.playerCar('brz', 0).whole, 'whole');
  }, 60000);

  it('brings a character with all levels and the hand on the wheel', async () => {
    const page = await side(), asked: string[] = []; vi.stubGlobal('Worker', class {}); page.maker.useWorker(() => new (workerOf(there, asked))());
    await Promise.all([page.maker.bringPerson('neon'), direct.people.loadPerson('neon')]);
    expect(page.people.hasPerson('neon')).toBe(true); expect(page.people.personHand()).toEqual(direct.people.personHand());
    const p = page.people.personPack('neon')!, q = direct.people.personPack('neon')!; expect([p.colors, p.sleeve, p.hand]).toEqual([q.colors, q.sleeve, q.hand]);
    for (const level of [0, 1, 2] as const) {
      const a = page.people.personShapes('neon', level), b = direct.people.personShapes('neon', level);
      for (const k of ['full', 'torsoLegs', 'arms', 'head', 'skinned'] as const) same(a[k], b[k], `${k} ${level}`);
      expect(a.full.getAttribute('position')).toBe(a.head.getAttribute('position'));
    }
  }, 60000);

  it('hands nothing over that others share, and answers every order', async () => {
    const { pack } = await import('../../src/render/parcel'), nothing = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    for (let i = 0; i < 2; i++) { const { parcel, hand } = pack({ rim: nothing, box: new THREE.BoxGeometry() }); expect(hand.length).toBeGreaterThan(2); expect(() => structuredClone(parcel, { transfer: hand })).not.toThrow(); }
    // An answer that cannot be sent is an answer all the same.
    const sent: { n: number; error?: string }[] = []; let first = true; vi.resetModules();
    const self_ = { onmessage: null as ((e: unknown) => void) | null, postMessage: (a: { n: number }) => { if (first) { first = false; throw new Error('cannot be cloned'); } sent.push(a); } };
    vi.stubGlobal('self', self_); vi.doMock('../../src/render/carMaker', () => ({ make: async () => ({ parcel: {}, hand: [] }) }));
    await import('../../src/render/makerWorker'); self_.onmessage!({ data: { n: 1, order: { person: 'neon' } } }); self_.onmessage!({ data: { n: 2, order: { person: 'neon' } } });
    await vi.waitFor(() => expect(sent.map((a) => a.n)).toEqual([1, 2])); expect(sent[0].error).toMatch(/cannot be cloned/); expect(sent[1].error).toBeUndefined(); vi.doUnmock('../../src/render/carMaker');
  });

  it('asked for the same twice it comes once; what cannot be unpacked the page makes itself', async () => {
    const page = await side(), asked: string[] = []; vi.stubGlobal('Worker', class {}); page.maker.useWorker(() => new (workerOf(there, asked))());
    await page.cars.loadCar('swift', 2); page.cars.showCar('swift');
    expect(await Promise.all([page.maker.bringCar('swift', 1), page.maker.bringCar('swift', 1)])).toEqual([true, true]); expect(asked).toEqual(['swift 1']);
    const other = await side(); await other.cars.loadCar('swift', 2); other.cars.showCar('swift'); vi.stubGlobal('Worker', class {});
    other.maker.useWorker(() => { const w = { onmessage: null as ((e: unknown) => void) | null, postMessage({ n }: { n: number }) { setTimeout(() => w.onmessage!({ data: { n, parcel: { nonsense: true } } }), 0); }, terminate() {} }; return w as unknown as Worker; });
    expect(await other.maker.bringCar('swift', 1)).toBe(false); expect(other.cars.hasCar('swift', 1)).toBe(true);
  }, 60000);

  it('without a worker, or with one that fails, the page makes it itself', async () => {
    const page = await side(); vi.stubGlobal('Worker', undefined); await page.cars.loadCar('swift', 2); page.cars.showCar('swift');
    expect(await page.maker.bringCar('swift', 1)).toBe(false); expect(page.cars.hasCar('swift', 1)).toBe(true); expect(page.cars.steps('swift', 1).length).toBeGreaterThan(3);
    const other = await side(); let closed = 0; await other.cars.loadCar('swift', 2); other.cars.showCar('swift'); vi.stubGlobal('Worker', class {});
    other.maker.useWorker(() => ({ postMessage() { setTimeout(() => (this as unknown as { onerror(): void }).onerror(), 0); }, terminate() { closed++; } }) as unknown as Worker);
    expect(await other.maker.bringCar('swift', 1)).toBe(false); expect(other.cars.hasCar('swift', 1)).toBe(true); expect(closed).toBeGreaterThan(0);
    await other.maker.bringPerson('jett'); expect(other.people.hasPerson('jett')).toBe(true);
  }, 60000);
});
