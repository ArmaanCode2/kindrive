// An hour of endless respawns with a full room, in fast time: hits and crashes by the hundred, each of them told to everybody, and
// nothing that grows with them: not what the room keeps, not what it writes, not what somebody hears who opens the page again.
import { describe, expect, it } from 'vitest';
import { ClaimSender } from '../../src/game/runEvents';
import { CAR_STATE_BYTES, CAR_STATE_TYPE, MAX_GONE_IDS, type BodyState } from '../../src/net/protocol';
import { Harness } from './harness';

const MINUTE = 60_000, STEP = 500, V = 40;
const body = (z: number): BodyState => ({ px: 0, py: 0.6, pz: z, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: V, wx: 0, wy: 0, wz: 0 });
function frameAt(z: number, runMs: number): ArrayBuffer {
  const b = new Uint8Array(CAR_STATE_BYTES), dv = new DataView(b.buffer);
  b[0] = CAR_STATE_TYPE;
  dv.setInt32(1, runMs, true); dv.setInt32(13, Math.round(z * 100), true); dv.setInt16(17, 60, true); dv.setInt16(27, V * 100, true);
  return b.buffer;
}

describe('an hour of endless respawns with eight cars', () => {
  it('no hit is refused, no list grows, little is written, and whoever comes back to the room hears little', () => {
    const h = new Harness(), socks = Array.from({ length: 8 }, () => h.join());
    h.send(socks[0], { t: 'endless', endless: true });
    h.advance(11_000);
    for (const s of socks) h.send(s, { t: 'ready', ready: true });
    h.toT0();
    const hits = socks.map(() => new ClaimSender()), z = socks.map((_, i) => 100 * i), back = socks.map(() => 0), life = socks.map(() => 0);
    const heard = new Set<number>(), wrote = h.writes, alarms = h.setAlarms;
    let id = 0, crashes = 0, told = 0, most = 0, what = '';
    /** Everything the room keeps as a list, but for the cars that have left the schedule: those have a limit of their own. */
    const lists = (): void => {
      for (const [name, v] of Object.entries(h.room)) {
        const n = v instanceof Map || v instanceof Set ? v.size : Array.isArray(v) ? v.length : 0, limit = name === 'cleared' || name === 'claimed' ? MAX_GONE_IDS + 256 : Infinity;
        expect(n, name).toBeLessThanOrEqual(limit);
        if (limit === Infinity && n > most) { most = n; what = name; }
      }
    };
    const late = (): number => { const s = h.join(socks[3].name), bytes = s.sent.reduce((n, d) => n + (typeof d === 'string' ? d.length : d.byteLength), 0); socks[3] = s; return bytes; };
    let first = 0;
    for (let t = STEP; t <= 60 * MINUTE; t += STEP) {
      h.advance(STEP);
      for (let i = 0; i < 8; i++) {
        if (t < back[i]) continue; // (it lies there)
        z[i] += (V * STEP) / 1000;
        h.frameFrom(socks[i], frameAt(z[i], t));
        const at = (t / STEP + 13 * i) % 120, send = (car: number, runMs: number, state: BodyState): boolean => { h.send(socks[i], { t: 'claim', id: car, runMs, state }); return true; };
        if (at % 11 === 5) expect(hits[i].queue(id++, t, body(z[i] + 3))).toBe(true);
        hits[i].flush(h.t, send, at === 119);
        if (at !== 119) continue;
        h.send(socks[i], { t: 'crash', runMs: t, state: { ...body(z[i]), dx: 0, dy: 0, dz: 1 }, ...(life[i] > 0 ? { life: life[i] } : {}) });
        const p = h.player(i)!;
        expect([p.status, p.back?.life]).toEqual(['driving', ++life[i]]);
        back[i] = p.back!.ms; z[i] -= 50; crashes++;
      }
      for (const d of socks[7].sent) if (typeof d === 'string' && d.includes('"claim"')) heard.add((JSON.parse(d) as { id: number }).id); else if (typeof d === 'string' && d.includes('"kind":"crash"')) told++;
      for (const s of socks) { expect(s.closed).toBeNull(); s.clear(); }
      if (t % MINUTE === 0) lists();
      if (t === 5 * MINUTE) first = late();
    }
    expect([crashes, id]).toEqual([expect.any(Number), expect.any(Number)]);
    expect(crashes).toBeGreaterThan(400); expect(id).toBeGreaterThan(4096);
    expect([heard.size, told]).toEqual([id, crashes]);
    expect(most, what).toBeLessThan(200);
    const last = late();
    expect(first).toBeLessThan(40_000); expect(last).toBeLessThan(40_000);
    expect(h.writes - wrote).toBeLessThan(200); // (one row every 20 s)
    expect(h.setAlarms - alarms).toBeLessThan(400);
  }, 120_000);
});
