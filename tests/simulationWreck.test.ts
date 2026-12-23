// The wreck other players see against the real one: the crash report carries how the car moved on after the
// impact, and the ghost model coasts from there with friction fitted to the simulated wrecks.
import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { initPhysics } from '../src/physics/physics';
import { crashWreckStart, ghostWreckPose, newBodyState } from '../src/render/ghostWreck';

beforeAll(async () => {
  await initPhysics();
});

const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const errors: number[] = [], before: number[] = [];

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
    for (let i = 0; i < 60 * 6; i++) sim.step(idle);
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
    expect(median(errors)).toBeLessThan(12);
    expect(median(errors)).toBeLessThan(median(before));
  });
});
