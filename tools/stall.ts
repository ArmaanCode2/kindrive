// Why a bot run stood still. All bots share one process, so a pause of that process looks like every car jumping at once.
// This tells apart the two causes the jumps themselves cannot: the PC gave the processor to another program, or the
// process was busy itself (a fault of the game or of the tool, to be looked into).
import { cpus } from 'node:os';
import { PerformanceObserver } from 'node:perf_hooks';

/** A pass of the bots' loop longer than this is reported, ms (a frame that still catches up takes at most 83 ms). */
export const STALL_MS = 100;
/** Below this share of the pause spent running, the PC is to blame. */
const OWN_SHARE = 0.5;
/** Above this share of busy cores the PC is to blame too: measured, a physics step then takes four times as long. */
const PC_FULL = 0.9;

/** Running totals, all in ms. */
export interface StallClock {
  wall(): number;
  /** Processor time of this process. */
  own(): number;
  /** Time in garbage collection. */
  gc(): number;
  /** Time of all cores together: busy, and in all. */
  pc(): { busy: number; all: number };
}

export function realStallClock(): StallClock {
  let gcMs = 0;
  new PerformanceObserver((list) => { for (const e of list.getEntries()) gcMs += e.duration; }).observe({ entryTypes: ['gc'] });
  return {
    wall: () => performance.now(),
    own: () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; },
    gc: () => gcMs,
    pc: () => {
      let busy = 0, all = 0;
      for (const { times: t } of cpus()) { const work = t.user + t.sys + t.irq + t.nice; busy += work; all += work + t.idle; }
      return { busy, all };
    },
  };
}

export class StallWatch {
  private wall: number;
  private own: number;
  private gc: number;
  private pc: { busy: number; all: number };
  private pcAt: number;
  private times = 0;
  private totalMs = 0;
  private pcMs = 0;

  constructor(private readonly clock: StallClock, private readonly log: (line: string) => void) {
    this.wall = this.pcAt = clock.wall(); this.own = clock.own(); this.gc = clock.gc(); this.pc = clock.pc();
  }

  /** Call after every pass of the loop. */
  pass(): void {
    const wall = this.clock.wall(), own = this.clock.own(), gc = this.clock.gc(), ms = wall - this.wall;
    if (ms > STALL_MS) {
      const ran = own - this.own, pc = this.clock.pc(), all = pc.all - this.pc.all;
      const load = all > 0 ? (pc.busy - this.pc.busy) / all : 0, full = load >= PC_FULL, byPc = full || ran < ms * OWN_SHARE;
      this.times++; this.totalMs += ms; if (byPc) this.pcMs += ms;
      this.log(`the bots' process stood still for ${ms.toFixed(0)} ms: it ran for ${ran.toFixed(0)} ms of them (garbage collection ${(gc - this.gc).toFixed(0)} ms), `
        + `the PC was ${(100 * load).toFixed(0)}% busy: ${full ? 'the PC was overloaded' : byPc ? 'the PC did not let it run' : 'its own work'}`);
      this.pc = pc; this.pcAt = wall;
    } else if (wall - this.pcAt > STALL_MS) { this.pc = this.clock.pc(); this.pcAt = wall; } // (asking for the cores' times costs too much for every pass, so the PC's share also covers up to 100 ms before the pause)
    this.wall = wall; this.own = own; this.gc = gc;
  }

  summary(): string {
    if (this.times === 0) return `the bots' process never stood still for more than ${STALL_MS} ms`;
    return `the bots' process stood still ${this.times} time${this.times === 1 ? '' : 's'}, ${this.totalMs.toFixed(0)} ms in all, ${this.pcMs.toFixed(0)} ms of it because of the PC`;
  }
}
