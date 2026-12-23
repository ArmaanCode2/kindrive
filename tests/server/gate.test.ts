// Phase 8: the gate that counts the day's free requests, and the limits for one visitor.
import { describe, expect, it } from 'vitest';
import { DAY_REQUESTS, dayOf, Gate, isDayOver, levelFor, NO_PLAYERS, NO_ROOMS, OPEN, REPORT_EVERY, ROOMS_BURST, ROOMS_PER_MINUTE, THRIFT, Usage, type GateState } from '../../server/gate';
import { household, LIMITS, MAX_VISITORS, Visitors } from '../../server/visitors';

const DAY = 86_400_000, NOON = 20_000 * DAY + DAY / 2;
function gate(start: number, stored?: GateState) {
  const w = { now: start, stored, saves: 0, gate: null as never as Gate };
  w.gate = new Gate({ now: () => w.now, load: () => w.stored, save: (s) => { w.stored = s; w.saves++; } });
  return w;
}
/** Reports of a room until the day has about `used`. */
const use = (w: ReturnType<typeof gate>, used: number): void => { while ((w.stored?.used ?? 0) < used) w.gate.report(1000); };

describe('the gate', () => {
  it('closes step by step: half, 85 %, 95 % of the day', () => {
    expect([0, 0.49, 0.5, 0.84, 0.85, 0.94, 0.95, 2].map((x) => levelFor(x * DAY_REQUESTS))).toEqual([OPEN, OPEN, THRIFT, THRIFT, NO_ROOMS, NO_ROOMS, NO_PLAYERS, NO_PLAYERS]);
    const w = gate(NOON);
    expect(w.gate.create()).toEqual({ level: OPEN, ok: true });
    use(w, 50_000); expect(w.gate.create()).toEqual({ level: THRIFT, ok: true });
    use(w, 85_000); expect(w.gate.create()).toEqual({ level: NO_ROOMS, ok: false });
    use(w, 95_000); expect(w.gate.level()).toBe(NO_PLAYERS);
  });

  it('opens again at midnight UTC', () => {
    const w = gate(NOON); use(w, 99_000);
    w.now = NOON + DAY / 2 - 1; expect(w.gate.level()).toBe(NO_PLAYERS);
    w.now++; expect(w.gate.level()).toBe(OPEN); expect(w.gate.create().ok).toBe(true);
  });

  it('remembers the count over a sleep, saved with every report', () => {
    const w = gate(NOON); use(w, 60_000);
    expect(w.saves).toBeLessThan(80);
    expect(gate(NOON, w.stored).gate.level()).toBe(THRIFT);
    expect(gate(NOON, { day: dayOf(NOON) - 1, used: 99_999 }).gate.level()).toBe(OPEN);
  });

  it('believes no nonsense: a report counts for a limited amount', () => {
    const w = gate(NOON);
    for (const n of [Number.NaN, -5000, Number.POSITIVE_INFINITY, 1e12]) w.gate.report(n);
    expect(w.stored!.used).toBeLessThan(3000); expect(w.stored!.used).toBeGreaterThan(0);
  });

  it('new rooms from everybody together: so many at once, then so many a minute', () => {
    const w = gate(NOON); let made = 0;
    for (let i = 0; i < 200; i++) if (w.gate.create().ok) made++;
    expect(made).toBe(ROOMS_BURST);
    w.now += 60_000; made = 0;
    for (let i = 0; i < 200; i++) if (w.gate.create().ok) made++;
    expect(made).toBe(ROOMS_PER_MINUTE);
  });

  it('counts what a Worker sent to rooms when it asks, and saves that', () => {
    const w = gate(NOON); w.gate.level(); expect(w.saves).toBe(0);
    w.gate.level(200); expect(w.stored!.used).toBe(202); w.gate.create(50); expect(w.stored!.used).toBe(253);
  });

  it('a room reports rarely: 20 messages are one request', () => {
    const u = new Usage(); let reports = 0, sum = 0;
    for (let i = 0; i < 100_000; i++) { u.message(); const n = u.due(); if (n) { reports++; sum += n; } }
    expect(sum).toBe(5000); expect(reports).toBe(5000 / REPORT_EVERY);
    for (let i = 0; i < 30; i++) u.request();
    expect(u.due()).toBe(0); expect(u.due(true)).toBe(30); expect(u.due(true)).toBe(0);
  });

  it('knows Cloudflare\'s words for a day that is used up', () => {
    expect(isDayOver(new Error('Exceeded allowed volume of requests in Durable Objects free tier.'))).toBe(true);
    expect(isDayOver(new Error('Exceeded allowed duration in Durable Objects free tier.'))).toBe(true);
    for (const other of ['Network connection lost.', "Durable Object's isolate exceeded its memory limit and was reset.", 'Durable Object exceeded its CPU time limit and was reset.']) expect(isDayOver(new Error(other)), other).toBe(false);
    expect(isDayOver('x')).toBe(false);
  });
});

describe('one visitor', () => {
  it('may make some rooms at once and more with time, and does not lock out others', async () => {
    let now = NOON; const v = new Visitors(() => now); let made = 0;
    for (let i = 0; i < 100; i++) if (await v.allow('203.0.113.7', 'room')) made++;
    expect(made).toBe(LIMITS.room.burst);
    expect(await v.allow('203.0.113.8', 'room')).toBe(true);
    expect(await v.allow('203.0.113.7', 'join')).toBe(true); // joining is another matter
    now += LIMITS.room.everyMs; expect(await v.allow('203.0.113.7', 'room')).toBe(true); expect(await v.allow('203.0.113.7', 'room')).toBe(false);
  });

  it('a household counts once with IPv6, whatever address of it is used', async () => {
    expect(household('2001:db8:1:2:aaaa::1')).toBe(household('2001:0DB8:0001:0002::9')); expect(household('2001:db8:1:3::1')).not.toBe(household('2001:db8:1:2::1'));
    expect(household('::1')).toBe('0:0:0:0'); expect(household('2001:db8::')).toBe('2001:db8:0:0'); expect(household('198.51.100.4')).toBe('198.51.100.4');
  });

  it('one customer with many IPv6 networks makes rooms as one, and joins as many', async () => {
    const v = new Visitors(() => NOON); let made = 0;
    for (let i = 0; i < 200; i++) if (await v.allow(`2001:db8:7:${i.toString(16)}::1`, 'room')) made++;
    expect(made).toBe(LIMITS.room.burst);
    expect(await v.allow('2001:db8:7:5::1', 'join')).toBe(true); expect(await v.allow('2001:db8:8:1::1', 'room')).toBe(true);
  });

  it('a local test server is not limited', async () => { const v = new Visitors(() => NOON); for (let i = 0; i < 500; i++) expect(await v.allow(i % 2 ? '127.0.0.1' : null, 'room')).toBe(true); });

  it('keeps no address, forgets the oldest first and everybody after a day', async () => {
    let now = NOON; const v = new Visitors(() => now), seen = (v as unknown as { seen: Map<string, unknown> }).seen;
    for (let i = 0; i < 25; i++) await v.allow('198.51.100.4', 'room');
    expect([...seen.keys()].join()).not.toMatch(/198|100\.4/); expect(JSON.stringify([...seen.values()])).not.toMatch(/198\.51/);
    for (let i = 0; i < MAX_VISITORS; i++) await v.allow(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, 'join');
    expect(seen.size).toBe(MAX_VISITORS);
    now += DAY + 1; await v.allow('198.51.100.9', 'join'); expect(seen.size).toBe(1);
  });
});
