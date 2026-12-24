// Police chase: the runner's boost and the strip of spikes, without a room or a car.
import { beforeAll, describe, expect, it } from 'vitest';
import { helicopterFrom, type ChaseState } from '../../src/game/chase';
import { Simulation, type SimInput } from '../../src/game/simulation';
import { initPhysics } from '../../src/physics/physics';
import { setTrafficDensityOverride } from '../../src/traffic/conveyor';
import { Boost, BOOST } from '../../src/game/boost';
import { laneAt, lies, pickSpikes, SPIKES, spikesIn, Tyres, type Spikes } from '../../src/game/spikes';
import { ROAD } from '../../src/world/road';

describe('the boost', () => {
  it('is full after three single passes, sooner when many come in a row, and says so once', () => {
    const b = new Boost(); expect([1, 1, 1, 1].map((n) => b.pass(n))).toEqual([false, false, true, false]); expect(b.level).toBe(1);
    const c = new Boost(); expect([1, 2, 3].map((n) => c.pass(n))).toEqual([false, false, true]);
    const d = new Boost(); d.pass(5); expect(d.pass(6)).toBe(true); // (two are enough when many come in a row)
  });
  it('lasts four seconds, once, and fills again meanwhile', () => {
    const b = new Boost(); expect(b.use()).toBe(false); for (let i = 0; i < 3; i++) b.pass(1); expect(b.use()).toBe(true); expect(b.use()).toBe(false); expect(b.on).toBe(true); expect(b.level).toBe(0);
    b.step(1); expect(b.shown).toBeCloseTo(3 / 4); for (let i = 0; i < 3; i++) b.pass(1); expect(b.use()).toBe(false); // (one at a time)
    for (let i = 0; i < 185; i++) b.step(1 / 60); expect(b.on).toBe(false); expect(b.shown).toBe(1); expect(b.use()).toBe(true); expect(b.left).toBe(BOOST.seconds); b.clear(); expect([b.on, b.level]).toEqual([false, 0]);
  });
});

const strip: Spikes = { ms: 20_000, z: 3000, lane: 1, by: 2 }, mid = ROAD.laneOffset(1, -1);

describe('the spikes', () => {
  it('lie for half a minute, and the next ones are ready after a minute; not before the runners have a lead', () => {
    expect([19_999, 20_000, 49_999, 50_000].map((t) => lies(strip, t))).toEqual([false, true, true, false]); expect(lies(undefined, 5)).toBe(false);
    expect(spikesIn(undefined, SPIKES.first - 6000)).toBe(6000); expect(spikesIn(undefined, SPIKES.first)).toBe(0); expect(spikesIn(strip, 30_000)).toBe(50_000); expect(spikesIn(strip, 80_000)).toBe(0);
  });
  it('know the lane a car is on', () => { for (let l = 0; l < ROAD.lanes; l++) for (const d of [-1.5, 0, 1.5]) expect(laneAt(ROAD.laneOffset(l, -1) + d)).toBe(l); expect(laneAt(-40)).toBe(0); expect(laneAt(0)).toBe(ROAD.lanes - 1); });
  /** Drives past the strip at 60 m/s on `offset`. */
  const past = (offset: number, t0 = 25_000, s: Spikes = strip, ghost = false): Tyres | null => { const y = new Tyres(); let hits = 0; for (let i = 0; i < 40; i++) if (y.step(s, t0 + i * 16.7, 2980 + i, offset, 0.9, ghost)) hits++; expect(hits).toBeLessThan(2); return hits ? y : null; };
  it('catch a car on their lane, also with one wheel, and nobody else', () => {
    expect(past(mid)).not.toBeNull(); expect(past(mid + ROAD.laneWidth / 2 + 0.8)).not.toBeNull(); expect(past(mid + ROAD.laneWidth / 2 + 1)).toBeNull(); expect(past(ROAD.laneOffset(0, -1))).toBeNull(); expect(past(ROAD.laneOffset(2, -1))).toBeNull();
    expect(past(mid, 25_000, { ...strip, z: 9000 })).toBeNull(); expect(past(mid, 25_000, strip, true)).toBeNull(); expect(past(mid, 51_000)).toBeNull(); expect(past(mid, 19_000)).toBeNull();
  });
  it('are felt for four seconds, once for each strip', () => {
    const y = past(mid)!, at = y.until - SPIKES.flat; expect(y.flat(at + 3900)).toBe(true); expect(y.flat(at + 4100)).toBe(false);
    y.step(strip, at + 100, 2990, mid, 0.9, false); expect(y.step(strip, at + 200, 3001, mid, 0.9, false)).toBe(false); // (rolled back and over it again)
    const next = { ...strip, ms: 80_000, z: 4000 }; y.step(next, 81_000, 3999, mid, 0.9, false); expect(y.step(next, 81_100, 4001, mid, 0.9, false)).toBe(true); y.clear(); expect(y.flat(81_200)).toBe(false);
  });
  it('do nothing to a car that is put somewhere else beyond them', () => { const y = new Tyres(); y.step(strip, 25_000, 2700, mid, 0.9, false); expect(y.step(strip, 25_016, 3100, mid, 0.9, false)).toBe(false); });
  it('are taken from the network only if they are ones', () => {
    expect(pickSpikes(JSON.parse(JSON.stringify(strip)))).toEqual(strip);
    for (const bad of [null, 5, {}, { ...strip, lane: 3 }, { ...strip, lane: 0.5 }, { ...strip, by: 8 }, { ...strip, by: -1 }, { ...strip, z: '3' }, { ...strip, ms: null }]) expect(pickSpikes(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('the helicopter', () => {
  it('comes when half of the runners are caught, if there were two or more', () => {
    const c: Omit<ChaseState, 'runners'> = { first: 0b1, joined: [{ slot: 1, ms: 40_000, by: 0 }, { slot: 2, ms: 70_000, by: 0 }] };
    expect([1, 2, 3, 4, 5, 6].map((n) => helicopterFrom({ ...c, runners: n }))).toEqual([Infinity, 40_000, 70_000, 70_000, Infinity, Infinity]); expect(helicopterFrom({ first: 1, runners: 2, joined: [] })).toBe(Infinity);
  });
});

describe('the car', () => {
  beforeAll(async () => { await initPhysics(); });
  /** Full throttle on an empty road from `v`, m/s, for `seconds`; what it does then. */
  function drive(v: number, seconds: number, prepare: (s: Simulation) => void = () => {}): { sim: Simulation; v: number } {
    setTrafficDensityOverride(1); const sim = new Simulation(5), input: SimInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, analog: true, shift: 0 };
    sim.takeRoad(5); sim.restartRun(5, 0, 'brz', { weather: 'clear', time: 'day' }, 'normal', 'runner'); sim.putOnRoad(300, mid, v); prepare(sim);
    for (let i = 0; i < seconds * 60; i++) { const p = sim.road.pointAt(sim.worldZ() + 30, mid), q = sim.snapshot.carCurr, h = Math.atan2(2 * (q.qx * q.qz + q.qw * q.qy), 1 - 2 * (q.qx * q.qx + q.qy * q.qy)); input.steer = Math.max(-1, Math.min(1, 2.5 * (Math.atan2(p.x - q.x, p.z - sim.worldZ()) - h))); sim.step(input); }
    const u = sim.snapshot.velocity; setTrafficDensityOverride(null); return { sim, v: Math.hypot(u.x, u.z) };
  }
  it('is clearly faster with the boost, and as before after it', () => {
    const plain = drive(40, BOOST.seconds), fast = drive(40, BOOST.seconds, (s) => { s.boost.pass(9); s.boost.pass(9); expect(s.boost.use()).toBe(true); });
    expect(fast.v - plain.v).toBeGreaterThan(3); expect(fast.sim.boost.on).toBe(false); fast.sim.step({ steer: 0, throttle: 1, brake: 0, handbrake: false, analog: true, shift: 0 }); expect([fast.sim.car.power, fast.sim.car.faster]).toEqual([1, 1]); plain.sim.dispose(); fast.sim.dispose();
  });
  it('goes over the strip once, is slower for four seconds, and then as before', () => {
    const at: Spikes = { ms: 0, z: 500, lane: 1, by: 3 }, plain = drive(58, 7), hit = drive(58, 7, (s) => { s.spikes = at; });
    expect(plain.sim.spiked).toBe(0); expect(hit.sim.spiked).toBe(1); expect(plain.v - hit.v).toBeGreaterThan(5); expect(hit.sim.car.tyreGrip).toBe(SPIKES.grip);
    for (let i = 0; i < 240; i++) hit.sim.step({ steer: 0, throttle: 0, brake: 0, handbrake: false, analog: true, shift: 0 }); expect([hit.sim.car.tyreGrip, hit.sim.car.limp]).toEqual([1, Infinity]);
    hit.sim.restartRun(6, 0); expect([hit.sim.spikes, hit.sim.boost.level]).toEqual([undefined, 0]); plain.sim.dispose(); hit.sim.dispose();
  });
});
