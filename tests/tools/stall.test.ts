import { describe, expect, it } from 'vitest';
import { StallWatch, type StallClock } from '../../tools/stall';

/** A clock the test moves: wall time, processor time of this process, garbage collection, and the PC's cores (busy, all). */
function fake() {
  const t = { wall: 0, own: 0, gc: 0, busy: 0, all: 0 };
  const clock: StallClock = { wall: () => t.wall, own: () => t.own, gc: () => t.gc, pc: () => ({ busy: t.busy, all: t.all }) };
  const pass = (wall: number, own: number, pcBusy: number, gc = 0) => { t.wall += wall; t.own += own; t.gc += gc; t.busy += pcBusy * wall * 16; t.all += wall * 16; };
  return { clock, pass };
}

describe('StallWatch', () => {
  it('says nothing about passes that take a normal time', () => {
    const { clock, pass } = fake(); const lines: string[] = []; const watch = new StallWatch(clock, (l) => lines.push(l));
    for (let i = 0; i < 200; i++) { pass(16, 8, 0.2); watch.pass(); }
    expect(lines).toEqual([]);
    expect(watch.summary()).toBe('the bots\' process never stood still for more than 100 ms');
  });

  it('blames the PC when the process hardly ran during the gap', () => {
    const { clock, pass } = fake(); const lines: string[] = []; const watch = new StallWatch(clock, (l) => lines.push(l));
    pass(200, 10, 0.3); watch.pass(); expect(lines.pop()).toContain('30% busy: the PC did not let it run');
    pass(400, 31, 1); watch.pass(); pass(16, 8, 0.2); watch.pass();
    expect(lines).toEqual(['the bots\' process stood still for 400 ms: it ran for 31 ms of them (garbage collection 0 ms), the PC was 100% busy: the PC was overloaded']);
    expect(watch.summary()).toContain('stood still 2 times, 600 ms in all, 600 ms of it because of the PC');
  });

  it('blames the PC when every core was busy, even if the process ran: the same work then takes several times as long', () => {
    const { clock, pass } = fake(); const lines: string[] = []; const watch = new StallWatch(clock, (l) => lines.push(l));
    pass(300, 218, 0.97); watch.pass();
    expect(lines[0]).toContain('the PC was overloaded');
    expect(watch.summary()).toContain('300 ms of it because of the PC');
  });

  it('blames the process when it ran the whole time, and names garbage collection', () => {
    const { clock, pass } = fake(); const lines: string[] = []; const watch = new StallWatch(clock, (l) => lines.push(l));
    pass(300, 290, 0.2, 5); watch.pass(); pass(250, 250, 0.2, 220); watch.pass();
    expect(lines[0]).toContain('its own work');
    expect(lines[1]).toContain('garbage collection 220 ms');
    expect(watch.summary()).toContain('stood still 2 times, 550 ms in all, 0 ms of it because of the PC');
  });
});
