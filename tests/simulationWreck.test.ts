// The wreck other players see against the real one: the crash report carries how the car moved on after the
// impact, and the ghost model coasts from there with friction fitted to the simulated wrecks.
import { beforeAll, describe, expect, it } from 'vitest';
import { newWorldPose } from '../src/game/crashPorts';
import { Simulation } from '../src/game/simulation';
import { WreckNotes } from '../src/game/wreckNotes';
import { GhostWrecks, type WreckModel } from '../src/game/wrecks';
import { MAX_WRECK_NOTES, type BodyState } from '../src/net/protocol';
import { initPhysics } from '../src/physics/physics';
import { crashWreckStart, ghostWreckPose, newBodyState } from '../src/render/ghostWreck';

beforeAll(async () => {
  await initPhysics();
});

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const errors: number[] = [], before: number[] = [], told: number[] = [], notes: number[] = [];
const bySecond: number[][] = [[], [], [], [], [], []], turned: { off: number; dv: number }[] = [];

/** Crashes on one road: how far the drawn wreck is from the real one after six seconds, into `errors`; from the impact alone, into `before`. */
function crashOn(road: number, crashes: number): void {
  const sim = new Simulation(road), out = newBodyState(), mine: string[] = [];
  for (let s = 0; mine.length < crashes && s < 30; s++) {
    sim.restartRun(100 + s * 13, s % 4);
    // Steered off the road after a while. Harder than the / 60 this began with: the car of P6 turns less for a small
    // input, so too few runs ended in a crash. Gentle crashes slide further and are drawn less exactly: median 6.2 m
    // off at / 60, 2.3 m at / 15, worst 7.4 m at both (STEER=60 in temp/tools/p6wreck.ts).
    // (/ 8 since the road has three lanes: with less room to the side the car meets the rail at a smaller angle.)
    const steer = (((s * 7) % 11) - 5) / 8;
    for (let i = 0; i < 60 * 25 && !sim.snapshot.crash; i++) sim.step({ ...idle, throttle: 1, steer: i > 60 * (3 + (s % 9)) ? steer : 0 });
    const crash = sim.snapshot.crash;
    if (!crash) continue;
    // The motion it reports is the car's own right after the impact.
    const v = sim.car.body.linvel();
    expect(Math.hypot(crash.after.vx - v.x, crash.after.vz - v.z)).toBeLessThan(0.01);
    const report = { ...crash, after: { ...crash.after } };
    // What the others see with the notes this page sends them, half a second under way: looked at ten times a second.
    const others = new GhostWrecks(), follow = new WreckNotes(), wait: { at: number; ms: number; state: BodyState }[] = [], seen = newWorldPose(), start = newBodyState(), t0 = sim.snapshot.runTime * 1000;
    const model: WreckModel = (from, t, rest, to, kind) => ghostWreckPose(from, t, (z) => sim.road.elevation(z), to, rest, (z) => sim.road.lateral(z), kind);
    others.startPlayer(0, report, t0, t0, null, report.after); follow.follow(-1, -1, t0, crashWreckStart(report, start, report.after));
    let sent = 0;
    const past: { x: number; z: number }[] = [];
    for (let i = 1; i <= 60 * 6; i++) {
      sim.step(idle);
      const now = sim.snapshot.runTime * 1000;
      follow.look(now, sim, model, (_id, ms, state) => { sent++; wait.push({ at: now + 150, ms, state: { ...state } }); return true; });
      while (wait.length > 0 && wait[0].at <= now) { const w = wait.shift()!; others.correctPlayer(0, w.state, w.ms, now, now, model); }
      if (i % 6 !== 0) continue;
      others.playerPose(0, now, now, model, seen);
      const off = Math.hypot(seen.px - sim.snapshot.carCurr.x, seen.pz - sim.worldZ()), m = sim.car.body.linvel();
      told.push(off); bySecond[Math.floor((i - 1) / 60)].push(off);
      past.push({ x: m.x, z: m.z }); // how much its motion changed in the last 0.4 s: what the others can't know yet
      const p = past[Math.max(0, past.length - 5)]; turned.push({ off, dv: Math.hypot(m.x - p.x, m.z - p.z) });
    }
    notes.push(sent);
    const real = { x: sim.snapshot.carCurr.x, z: sim.worldZ() };
    const err = (after: typeof report.after | null): number => {
      ghostWreckPose(crashWreckStart(report, newBodyState(), after), 6, null, out, undefined, (z) => sim.road.lateral(z));
      return Math.hypot(out.px - real.x, out.pz - real.z);
    };
    before.push(err(null));
    errors.push(err(report.after));
    mine.push(`${errors[errors.length - 1].toFixed(1)} (along ${(out.pz - real.z).toFixed(1)}, across ${(out.px - real.x).toFixed(1)}, at ${Math.hypot(report.after.vx, report.after.vz).toFixed(0)} m/s)`);
  }
  console.log(`road ${road}: ${mine.join('; ')}`);
  expect(mine.length).toBe(crashes);
  sim.dispose();
}

describe('a crashed car on the other screens', () => {
  // Every run has a road of its own: more than one of them.
  for (const road of [5, 11, 23, 42, 77]) it(`crashes on road ${road}`, () => crashOn(road, 4), 60_000);

  it('ends near the real wreck, crash after crash (it used to stop dead or roll back)', () => {
    console.log(`wreck error, ${errors.length} crashes: median ${median(errors).toFixed(1)} m, max ${Math.max(...errors).toFixed(1)} m; `
      + `estimated from the impact only: ${median(before).toFixed(1)} m, max ${Math.max(...before).toFixed(1)} m`);
    expect(median(errors)).toBeLessThan(8);
    expect(median(errors)).toBeLessThan(median(before));
  });

  it('and with what its page tells the others it is drawn within a metre of it nearly all the time, for a few messages', () => {
    const sorted = [...told].sort((a, b) => a - b), p95 = sorted[Math.floor(sorted.length * 0.95)];
    console.log(`with notes: median ${median(told).toFixed(2)} m, 95 % ${p95.toFixed(2)} m, worst ${sorted.at(-1)!.toFixed(2)} m; ${median(notes)} messages for a crash, at most ${Math.max(...notes)}`);
    const at = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;
    console.log(`with notes, by second (half, 90 %, 95 %, worst): ${bySecond.map((a) => [0.5, 0.9, 0.95, 1].map((q) => at(a, q).toFixed(2)).join('/')).join('  ')}`);
    for (const [lo, hi] of [[0, 2], [2, 5], [5, 9], [9, 99]]) { const a = turned.filter((x) => x.dv >= lo && x.dv < hi).map((x) => x.off); console.log(`with notes, motion changed by ${lo}-${hi} m/s in 0.4 s: ${a.length} looks, half ${at(a, 0.5).toFixed(2)}, 95 % ${at(a, 0.95).toFixed(2)}, worst ${at(a, 1).toFixed(2)}`); }
    expect(median(told)).toBeLessThan(0.6);
    expect(p95).toBeLessThan(2);
    expect(Math.max(...notes)).toBeLessThanOrEqual(MAX_WRECK_NOTES);
  });
});
