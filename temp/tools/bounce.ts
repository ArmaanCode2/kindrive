// How a friend's car looks to riders and watchers, in numbers (tests/net/watchedDrive.ts). Run: PROBE=bounce npx vitest run --config temp/tools/feel.config.ts
import { it } from 'vitest';
import { initPhysics } from '../../src/physics/physics';
import { change, drive, errorOf, EVEN, LIKE_A_LAPTOP, peaks, rms, watch, worst, column, type Drive, type PageTiming, type WatchOptions } from '../../tests/net/watchedDrive';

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
    const d = drive({ seed: 42, kmh: 110, seconds: 30, page: page(hz, p) }), e = Float64Array.from(d.sent.filter((s) => s.at > 5000).map((s) => s.exact.runMs - s.exact.tick * (1000 / 60) - d.stampMs));
    say(`| driver ${hz} Hz ${n} | rms ${f(rms(e))} ms | worst ${f(worst(e, 1))} ms | ${peaks(e, 20, 3, 0.1, 10).map((q) => `${q.hz.toFixed(2)}Hz ${q.size.toFixed(2)}ms`).join(' ')} |`);
  }
  say(HEAD);
  for (const hz of [60, 59.94, 144]) {
    const d = drive({ seed: 42, kmh: 110, seconds: SECONDS, page: page(hz, LIKE_A_LAPTOP) }), w = { page: LIKE_A_LAPTOP, way: GOOD };
    row(`driver ${hz}: the game`, d, w);
    row(`driver ${hz}: times by step`, d, { ...w, steps: true });
    row(`driver ${hz}: + even pictures`, d, { ...w, steps: true, even: true });
    row(`driver ${hz}: + exact turn`, d, { ...w, steps: true, even: true, exact: 'turn' });
    row(`driver ${hz}: + exact height`, d, { ...w, steps: true, even: true, exact: 'height' });
    row(`driver ${hz}: + all exact`, d, { ...w, steps: true, even: true, exact: 'all' });
    row(`driver ${hz}: only exact numbers`, d, { ...w, exact: 'all' });
  }
  for (const kmh of [40, 160]) { const d = drive({ seed: 42, kmh, seconds: SECONDS, page: page(60, LIKE_A_LAPTOP) }); row(`${kmh} km/h: the game`, d, { page: LIKE_A_LAPTOP, way: GOOD }); }
  const d = drive({ seed: 42, kmh: 110, seconds: SECONDS, page: LIKE_A_LAPTOP }), a = watch(d, { page: LIKE_A_LAPTOP, way: GOOD, view: 'cockpit', seed: 3 }), b = watch(d, { page: LIKE_A_LAPTOP, way: GOOD, view: 'chase', seed: 3 });
  say(`the car itself, as the driver's physics has it: seat px step p99 ${f(worst(change(column(a, 3, true))))}, shown ${f(worst(change(column(a, 3))))}; low view car px step p99 ${f(worst(change(column(b, 8, true))))}, shown ${f(worst(change(column(b, 8))))}`);
  say(`seat, real: ${peaks(column(a, 3, true), 60).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')} ; shown: ${peaks(column(a, 3), 60).map((p) => `${p.hz.toFixed(1)}Hz ${p.size.toFixed(2)}`).join(' ')}`);
}, 600000);
