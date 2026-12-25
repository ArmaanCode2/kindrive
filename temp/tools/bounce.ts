// How a friend's car looks to riders and watchers, in numbers (tests/net/watchedDrive.ts). Run: PROBE=bounce npx vitest run --config temp/tools/feel.config.ts
import { it } from 'vitest';
import { initPhysics } from '../../src/physics/physics';
import { beside, change, drive, errorOf, EVEN, LIKE_A_LAPTOP, peaks, rms, trafficBeside, watch, worst, column, type Drive, type PageTiming, type WatchOptions } from '../../tests/net/watchedDrive';

const f = (x: number, d = 2): string => x.toFixed(d).padStart(7), say = (s: string): void => { process.stdout.write(s + '\n'); };
const GOOD = { delayMs: 30, jitterMs: 6, loss: 0 }, SECONDS = Number(process.env.SECONDS ?? 40);
/** Inside: the picture against the world. Outside: the car on the picture. */
function row(name: string, d: Drive, o: Omit<WatchOptions, 'view' | 'seed'>): void {
  const a = watch(d, { ...o, view: 'cockpit', seed: 3 }), b = watch(d, { ...o, view: 'chase', seed: 3 });
  const up = errorOf(a, 3), high = errorOf(a, 12), along = errorOf(a, 13), speed = errorOf(a, 7), car = errorOf(b, 8), off = errorOf(b, 10);
  say(`| ${name.padEnd(34)} | ${f(a.delayMs, 0)} | ${f(rms(along) * 100)} ${f(worst(change(along)) * 100)} | ${f(worst(speed))} | ${f(rms(high) * 1000)} | ${f(rms(up))} ${f(worst(change(up)))} | ${f(rms(car))} ${f(worst(change(car)))} | ${f(rms(off) * 100)} ${f(worst(change(off)) * 100)} | ${peaks(up, a.hz).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')} | ${peaks(car, a.hz).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')} | ${a.starved} |`);
}
const HEAD = '| what | delay ms | along cm: rms, p99 step | speed m/s p99 | height mm rms | seat, picture up/down px: rms, p99 step | low view, car up/down px: rms, p99 step | low view, car nearer/further cm: rms, p99 step | seat peaks | low view peaks | starved |';
it('probe', async () => {
  await initPhysics();
  const page = (hz: number, p: PageTiming): PageTiming => ({ ...p, hz });
  say(`stamps: a sample's run time against its physics step`);
  for (const hz of [30, 59, 59.94, 60, 61, 75, 120, 144, 165]) for (const [n, p] of [['even', EVEN], ['laptop', LIKE_A_LAPTOP]] as const) {
    const d = drive({ seed: 42, kmh: 110, seconds: 30, page: page(hz, p) }), late = d.sent.filter((s) => s.at > 5000), e = Float64Array.from(late, (s) => s.exact.runMs - s.exact.tick * (1000 / 60) - d.stampMs), old = Float64Array.from(late, (s) => s.clockMs - s.exact.tick * (1000 / 60) - d.stampMs), off = late.reduce((a, s) => a + s.exact.runMs - s.clockMs, 0) / late.length;
    say(`| driver ${hz} Hz ${n} | before: rms ${f(rms(old))} worst ${f(worst(old, 1))} ms, ${peaks(old, 20, 1, 0.1, 10).map((q) => `${q.hz.toFixed(2)}Hz ${q.size.toFixed(2)}ms`).join(' ')} | now: rms ${f(rms(e))} worst step ${f(worst(change(e), 1))} ms, off the run clock on average ${f(off)} ms |`);
  }
  say(HEAD);
  for (const hz of [59, 59.94, 60, 61, 75, 144, 30, 20]) {
    const d = drive({ seed: 42, kmh: 110, seconds: SECONDS, page: page(hz, LIKE_A_LAPTOP) }), w = { page: LIKE_A_LAPTOP, way: GOOD };
    row(`driver ${hz}: before`, d, { ...w, before: true });
    row(`driver ${hz}: now`, d, w);
    if (hz === 60 || hz === 144) row(`driver ${hz}: exact`, d, { ...w, exact: true });
  }
  say('| beside: friend / me Hz | before cm: rms, p99 step | now cm: rms, p99 step |');
  for (const [a, b] of [[60, 60], [59, 60], [60, 59], [59.94, 59.94], [144, 60], [60, 144], [75, 75], [30, 60]]) {
    const d = drive({ seed: 42, kmh: 110, seconds: SECONDS, page: page(a, LIKE_A_LAPTOP) }), me = drive({ seed: 43, kmh: 110, seconds: SECONDS, page: page(b, LIKE_A_LAPTOP) }), x = beside(d, me, GOOD, 2, true), y = beside(d, me, GOOD, 2);
    say(`| ${a} / ${b} | ${f(rms(x) * 100)} ${f(worst(change(x)) * 100)} | ${f(rms(y) * 100)} ${f(worst(change(y)) * 100)} |`);
  }
  say('| traffic car beside us, our screen Hz | its speed km/h, gap m | drawn at the run clock, cm: rms, most, p99 step, peaks | drawn at the time of our step, cm: rms, most, p99 step |');
  for (const [n, p] of [['even', EVEN], ['laptop', LIKE_A_LAPTOP]] as const) for (const hz of [59, 59.94, 60, 61, 75, 120, 144, 30]) {
    let me = drive({ seed: 42, kmh: 90, seconds: 12, page: page(hz, p), steady: true }), v = trafficBeside(me, true).speed;
    me = drive({ seed: 42, kmh: v * 3.6, seconds: SECONDS, page: page(hz, p), steady: true });
    const x = trafficBeside(me, true), y = trafficBeside(me);
    say(`| ${hz} ${n} | ${f(x.speed * 3.6, 0)} ${f(x.gap, 1)} | ${f(rms(x.shakes) * 100)} ${f(worst(x.shakes, 1) * 100)} ${f(worst(change(x.shakes)) * 100)} ${peaks(x.shakes, hz > 90 ? 60 : hz, 2).map((q) => `${q.hz.toFixed(1)}Hz ${(q.size * 100).toFixed(1)}`).join(' ')} | ${f(rms(y.shakes) * 100)} ${f(worst(y.shakes, 1) * 100)} ${f(worst(change(y.shakes)) * 100)} |`);
  }
  const d = drive({ seed: 42, kmh: 110, seconds: SECONDS, page: LIKE_A_LAPTOP }), a = watch(d, { page: LIKE_A_LAPTOP, way: GOOD, view: 'cockpit', seed: 3 }), b = watch(d, { page: LIKE_A_LAPTOP, way: GOOD, view: 'chase', seed: 3 });
  say(`the car itself, as the driver's physics has it: seat px step p99 ${f(worst(change(column(a, 3, true))))}, shown ${f(worst(change(column(a, 3))))}; low view car px step p99 ${f(worst(change(column(b, 8, true))))}, shown ${f(worst(change(column(b, 8))))}`);
  say(`seat, real: ${peaks(column(a, 3, true), 60).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')} ; shown: ${peaks(column(a, 3), 60).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')}`);
}, 600000);
