// "The car seems a little bouncy, and it is like it is bumping every second, whenever I spectate or I am a passenger": a
// friend's car as riders and watchers see it, picture by picture, against how the driver's physics moved it
// (watchedDrive.ts). The driver never saw it. Pixels are those of a picture 1080 high.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../src/physics/physics';
import { beside, change, drive, errorOf, LIKE_A_LAPTOP, passing, rms, trafficBeside, watch, worst, type Drive, type PageTiming, type Way, type WatchOptions } from './watchedDrive';

beforeAll(async () => { await initPhysics(); });

const page = (hz: number, more: Partial<PageTiming> = {}): PageTiming => ({ ...LIKE_A_LAPTOP, hz, ...more });
const GOOD: Way = { delayMs: 30, jitterMs: 6, loss: 0 };
const drives = new Map<string, Drive>();
/** 25 s of driving at about 110 km/h. */
const by = (p: PageTiming): Drive => { const k = JSON.stringify(p); let d = drives.get(k); if (!d) drives.set(k, d = drive({ seed: 42, kmh: 110, seconds: 25, page: p })); return d; };

/** From the seat: how far the picture goes up and down against the right one. From low behind: how far the car does on it. And how fast the car seems to be, m/s. */
function look(d: Drive, o: Omit<WatchOptions, 'view' | 'seed'>): { seat: number; car: number; speed: number; along: number } {
  const seat = watch(d, { ...o, view: 'cockpit', seed: 3 }), low = watch(d, { ...o, view: 'chase', seed: 3 });
  expect(seat.starved).toBeLessThan(0.002 * seat.pictures);
  return { seat: rms(errorOf(seat, 3)), car: rms(errorOf(low, 8)), speed: worst(errorOf(seat, 7)), along: worst(change(errorOf(seat, 13))) };
}

describe("a friend's car, for who rides in it or watches it", () => {
  it('bounced: the seat and the car behind which the camera goes moved by pixels, with the timing and the numbers as they were', () => {
    const steady = look(by(page(60)), { page: page(60), way: GOOD, before: true }), saw = look(by(page(59)), { page: page(60), way: GOOD, before: true });
    expect(steady.seat).toBeGreaterThan(1.8); expect(steady.car).toBeGreaterThan(3); expect(steady.speed).toBeGreaterThan(2);
    expect(saw.seat).toBeGreaterThan(5); expect(saw.car).toBeGreaterThan(8);
  });

  it.each([59, 60, 61, 75, 120, 144, 30, 20])('goes as it is driven, whatever screen the driver has (%i Hz)', (hz) => {
    const now = look(by(page(hz)), { page: page(60), way: GOOD });
    expect(now.seat).toBeLessThan(0.35); expect(now.car).toBeLessThan(0.45); expect(now.speed).toBeLessThan(0.3); expect(now.along).toBeLessThan(0.012);
  });

  it.each([60, 75, 120, 144])('and whatever screen who watches has (%i Hz)', (hz) => {
    const now = look(by(page(60)), { page: page(hz), way: GOOD });
    expect(now.seat).toBeLessThan(0.15); expect(now.car).toBeLessThan(0.3); expect(now.along).toBeLessThan(0.012);
  });

  it.each([
    ['next door', { delayMs: 1, jitterMs: 1, loss: 0 }], ['good', GOOD], ['shaky', { delayMs: 60, jitterMs: 60, loss: 0.02 }], ['far', { delayMs: 250, jitterMs: 30, loss: 0 }], ['far and bad', { delayMs: 250, jitterMs: 60, loss: 0.05 }],
    ['through the room', { delayMs: 120, jitterMs: 40, loss: 0, room: true }],
  ] as [string, Way][])('on a connection that is %s, and no further behind than it was', (_name, way) => {
    const d = by(page(60)), o = { page: page(60), way }, now = look(d, o);
    expect(now.seat).toBeLessThan(0.5); expect(now.car).toBeLessThan(0.8); expect(now.along).toBeLessThan(0.02);
    expect(watch(d, { ...o, view: 'cockpit', seed: 3 }).delayMs).toBeLessThan(watch(d, { ...o, view: 'cockpit', seed: 3, before: true }).delayMs + 6);
  });

  it('does not shake while the picture catches up after a standstill of the line', () => {
    const d = by(page(60)), o = { page: page(60), way: { ...GOOD, standstill: [8000, 1600] } as Way, seed: 3, ownTime: true }, back = 9.6;
    const seat = watch(d, { ...o, view: 'cockpit' }), low = watch(d, { ...o, view: 'chase' }), late = (s: number): number => { let i = 0; while (seat.at[i] < s * 1000) i++; return seat.at[i] - seat.playback[i]; };
    // (From a little after it began again: that the car goes on at once is no shaking. How evenly the time goes on: playbackClock.test.ts.)
    const from = back + 1.2, to = back + 8, up = rms(errorOf(seat, 3, from, to)), car = rms(errorOf(low, 8, from, to));
    const steps = ([[seat, 3], [low, 8], [low, 9]] as const).map(([w, k]) => worst(change(errorOf(w, k, from, to)), 1)); // (from one picture to the next)
    // Across it is the moment somebody starts to steer, a little rounded between two places: so it is on a line that never stood still, and here it goes by up to half as fast again.
    const usual = worst(change(errorOf(watch(d, { page: page(60), way: GOOD, seed: 3, ownTime: true, view: 'chase' }), 9)), 1);
    console.log(`after a standstill of 1.6 s: ${late(back + 0.1).toFixed(0)} ms late, after 4 s ${late(back + 4).toFixed(0)}, after 6 s ${late(back + 6).toFixed(0)}; seat ${up.toFixed(2)} px, car on the picture ${car.toFixed(2)} px; from one picture to the next at most seat ${steps[0].toFixed(2)}, car ${steps[1].toFixed(2)} up and down, ${steps[2].toFixed(2)} across (without a standstill ${usual.toFixed(2)})`);
    expect(late(back + 0.1)).toBeGreaterThan(1200); expect(late(back + 4.2)).toBeLessThan(500); expect(late(back + 6)).toBeLessThan(200);
    expect(up).toBeLessThan(0.5); expect(car).toBeLessThan(0.8); expect(steps[0]).toBeLessThan(0.5); expect(steps[1]).toBeLessThan(0.5); expect(steps[2]).toBeLessThan(1.5 * usual);
  });

  it('does not shake beside a friend who drives, either: it did by a hand and more from picture to picture', () => {
    for (const [a, b] of [[60, 60], [59, 60], [60, 59], [144, 75]]) {
      const d = by(page(a)), me = drive({ seed: 43, kmh: 110, seconds: 25, page: page(b) }), was = beside(d, me, GOOD, 2, true), now = beside(d, me, GOOD, 2);
      expect(worst(change(was)), `${a}/${b}`).toBeGreaterThan(0.05);
      expect(worst(change(now)), `${a}/${b}`).toBeLessThan(0.012);
      expect(rms(now), `${a}/${b}`).toBeLessThan(0.02);
    }
  });

  // (After a stall the run clock catches up by a tenth, and the places after it a few milliseconds later.)
  it.each([['59 Hz', page(59)], ['60 Hz', page(60)], ['144 Hz', page(144)], ['30 pictures a second', page(30)], ['a page that stands still for 0.2 s every 7 s', page(60, { stalls: [7000, 200] })], ['12 pictures a second', page(12)]])(
    'its places keep to the run clock, so that it stands right against the traffic: %s', (_name, p) => {
      const off = by(p).sent.filter((s) => s.at > 1000).map((s) => s.exact.runMs - s.clockMs);
      for (const x of off) expect(Math.abs(x)).toBeLessThanOrEqual(17.001);
      for (let i = 0; i + 100 <= off.length; i += 100) expect(Math.abs(off.slice(i, i + 100).reduce((a, b) => a + b, 0) / 100)).toBeLessThan(p.stalls ? 11 : 6);
      expect(Math.abs(off.reduce((a, b) => a + b, 0) / off.length)).toBeLessThan(p.stalls ? 8 : 1.5);
    });

  it.each([59, 60, 61, 75, 144])('nor does a traffic car beside us, as fast as we are (%i Hz)', (hz) => {
    const me = (kmh: number, seconds: number): Drive => drive({ seed: 42, kmh, seconds, page: page(hz), steady: true });
    const d = me(3.6 * trafficBeside(me(90, 10)).speed, 25), was = trafficBeside(d, true), now = trafficBeside(d);
    expect(Math.abs(now.gap)).toBeLessThan(30);
    // By the clock it went ahead and back by a hand and more on a screen a little off 60 Hz, and by some centimetres from one picture to the next on any.
    expect(rms(was.shakes)).toBeGreaterThan(hz === 59 || hz === 61 ? 0.08 : 0.018);
    expect(worst(change(was.shakes))).toBeGreaterThan(0.04);
    expect(rms(now.shakes)).toBeLessThan(0.006);
    expect(worst(change(now.shakes))).toBeLessThan(0.003);
  });

  it.each([59, 60, 61, 75, 144])('nor does one we drive past: it is drawn where its body is, also while that is made ready for a blow and let go again (%i Hz)', (hz) => {
    const p = passing(42, 20, page(hz));
    console.log(`passing at ${hz} Hz: ${p.modes}; from one picture to the next ${(100 * worst(change(p.strays), 1)).toFixed(1)} cm at most, shakes by ${(100 * rms(p.strays)).toFixed(1)} cm, picture and body ${(100 * p.apart).toFixed(1)} cm apart at most`);
    expect(p.modes).toBe('kinematic, promoted, kinematic');
    expect(p.apart).toBeLessThan(0.02);
    expect(worst(change(p.strays), 1)).toBeLessThan(0.02);
  });
});
