// What a page tells the others about a wreck only it simulates.
import { describe, expect, it } from 'vitest';
import { newBodyState } from '../../src/game/runEvents';
import { WreckNotes, type WreckSource } from '../../src/game/wreckNotes';
import type { WreckModel } from '../../src/game/wrecks';
import type { BodyState } from '../../src/net/protocol';

/** Goes on at its speed for ever. */
const coast: WreckModel = (from, t, _rest, out) => Object.assign(out, from, { pz: from.pz + from.vz * t });

function follow(at: (ms: number) => { z: number; v: number }) {
  const notes = new WreckNotes(), sent: { ms: number; pz: number; vz: number }[] = [];
  let now = 0;
  const sim: WreckSource = {
    wreckPose: (_id, out) => { Object.assign(out, newBodyState(), { pz: at(now).z }); return true; },
    wreckMotion: (_id, out: BodyState) => { out.vz = at(now).v; },
  };
  notes.follow(-1, -1, 0, { ...newBodyState(), pz: at(0).z, vz: at(0).v });
  for (now = 1000 / 60; now < 61_000; now += 1000 / 60) notes.look(now, sim, coast, (_id, ms, s) => { sent.push({ ms, pz: s.pz, vz: s.vz }); return true; });
  return { sent, notes };
}

describe('notes about a wreck', () => {
  it('none while the others draw it right', () => {
    expect(follow((ms) => ({ z: 5 * (ms / 1000), v: 5 })).sent).toEqual([]);
  });

  it('one that lies still is told once', () => {
    const { sent } = follow((ms) => (ms < 2000 ? { z: 5 * (ms / 1000), v: 5 } : { z: 10, v: 0 }));
    expect(sent.at(-1)).toMatchObject({ pz: 10, vz: 0 });
    expect(sent.length).toBeLessThanOrEqual(2);
  });

  it('and again when a car pushes it on afterwards', () => {
    // At rest from 1 s on; hit at 5 s, 8 m further by 6 s, and at rest there.
    const { sent, notes } = follow((ms) => (ms < 1000 ? { z: ms / 200, v: 5 } : ms < 5000 ? { z: 5, v: 0 } : ms < 6000 ? { z: 5 + (ms - 5000) / 125, v: 8 } : { z: 13, v: 0 }));
    expect(sent.some((n) => n.ms < 5000 && n.pz === 5 && n.vz === 0)).toBe(true);
    expect(sent.some((n) => n.ms > 5000 && n.ms < 5300 && n.vz === 8)).toBe(true);
    expect(sent.at(-1)).toMatchObject({ pz: 13, vz: 0 });
    expect(sent.length).toBeLessThanOrEqual(5);
    expect(notes.following).toBe(0); // not for ever
  });
});
