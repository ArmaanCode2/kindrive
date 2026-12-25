// The guide's road notes: they name the bends that are there, on the right side, in time.
import { describe, expect, it } from 'vitest';
import { NOTES_FAR, noteText, RoadNotes } from '../../src/game/roadNotes';
import { Road } from '../../src/world/road';
import { firstWorks, inTunnel } from '../../src/world/works';

/** A road with one bend from `from` to `to`, `k` 1/m to the left. */
const bendy = (...bends: [number, number, number][]) => ({ seed: 5, lateralBend: (z: number) => bends.find(([a, b]) => z >= a && z <= b)?.[2] ?? 0 });

describe('road notes', () => {
  it('say side, sharpness and length, and how far it is', () => {
    const n = new RoadNotes(); n.look(bendy([400, 560, 1 / 300], [700, 1200, -1 / 1200]), 100, Infinity);
    expect(n.count).toBe(2); expect(n.list[0].kind).toBe('left'); expect(Math.abs(n.list[0].at - 300)).toBeLessThan(10); expect(noteText(n.list[0])).toBe('Sharp left bend');
    expect(n.list[1].kind).toBe('right'); expect(Math.abs(n.list[1].at - 600)).toBeLessThan(10); expect(noteText(n.list[1])).toBe('Easy right bend');
    n.look(bendy([400, 900, 1 / 500]), 100, Infinity); expect(noteText(n.list[0])).toBe('Left bend, long');
    n.look(bendy([400, 900, 1 / 500]), 500, Infinity); expect(n.list[0].at).toBe(0); // we are in it
    n.look(bendy([400, 560, -1 / 220]), 100, Infinity); expect(noteText(n.list[0])).toBe('Brake, sharp right bend');
    n.look(bendy(), 100, Infinity); expect(n.count).toBe(0); n.look(bendy([400, 900, 1 / 3000]), 100, Infinity); expect(n.count).toBe(0);
  });
  it('take a short straight inside a bend as part of it, and an S as two', () => {
    const n = new RoadNotes(); n.look(bendy([300, 400, 1 / 400], [420, 560, 1 / 400]), 0, Infinity); expect(n.count).toBe(1); expect(n.list[0].length).toBeGreaterThan(240);
    n.look(bendy([300, 400, 1 / 400], [401, 560, -1 / 400]), 0, Infinity); expect(n.list.slice(0, n.count).map((x) => x.kind)).toEqual(['left', 'right']);
  });
  it('end at the gate', () => {
    const n = new RoadNotes(); n.look(bendy([300, 400, 1 / 400], [700, 800, 1 / 400]), 0, 500); expect(n.list.slice(0, n.count).map((x) => x.kind)).toEqual(['left', 'gate']); expect(n.list[1].at).toBe(500); expect(noteText(n.list[1])).toBe('Finish');
  });
  it('on real roads: every bend that pulls is announced before one is in it, on its side, and so is a tunnel', () => {
    let bends = 0, tunnels = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const road = new Road(seed), n = new RoadNotes(), from = firstWorks(seed).tunnel;
      for (let z = 200; z < 12_000; z += 90) {
        const k = road.lateralBend(z + 150);
        if (Math.abs(k) < 1 / 700) continue;
        n.look(road, z, Infinity); const it = n.list.slice(0, n.count).filter((x) => x.kind === (k > 0 ? 'left' : 'right') && x.at <= 150 && x.at + x.length >= 130);
        if (n.count === n.list.length && it.length === 0) continue; // (three other things come first)
        bends++; expect(it.length, `road ${seed} at ${z}`).toBeGreaterThan(0);
      }
      if (from >= 0 && !inTunnel(seed, from - 300)) { n.look(road, from - 300, Infinity); if (n.list.slice(0, n.count).some((x) => x.kind === 'tunnel')) tunnels++; }
    }
    expect(bends).toBeGreaterThan(60); expect(tunnels).toBeGreaterThan(0); expect(NOTES_FAR).toBeGreaterThan(56 * 15); // (15 s at 200 km/h)
  });
});
