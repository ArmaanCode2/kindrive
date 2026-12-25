// Police chase as one page sees it: how long a police car has been right behind each runner. The same rules as the room's
// (chase.ts), on the cars as they are drawn here. Only to show it: the clock stands just before the end until the room has
// decided. No allocation after construction.
import type { RemoteCar } from './multiplayer';
import type { PlayerInfo } from '../net/protocol';
import { hasCar } from '../ui/lobbyState';
import { behind, CATCH_MS, CatchClocks, catchesFrom, FRESH_MS, isPolice, type ChaseState, type Reach } from './chase';
import type { SimSnapshot } from './snapshot';

/** From this much on the clock, the places of the two cars are wanted sooner. */
const NEAR_MS = 6000;
/** A police car that has been right behind a runner for so long is heard on the others' radio. */
const CALL_MS = 1500;
/** Police switch on lamps and siren this near to a runner, and off again this far away, m. */
const LIT_M = 350;
const UNLIT_M = 450;
/** What the page shows at most before the room's word. */
const MOST_MS = CATCH_MS - 1;

export class ChaseSight {
  private readonly clocks = new CatchClocks();
  /** Police cars with lamps and siren on: a bit per slot. */
  lit = 0;
  /** When it looked last, and what counted as right behind, m. */
  private t = 0;
  private within = 0;

  /**
   * At time `t` of this page: `own` is our own car in the simulation (-1: we only watch), everybody else is where they are drawn. `down`: who lies
   * there after a crash, a bit per slot. (That the room will bring them back comes later, on a slow line too late for their clock.)
   */
  look(chase: Readonly<ChaseState>, players: readonly PlayerInfo[], remotes: readonly RemoteCar[], own: number, sim: Readonly<SimSnapshot>, t: number, reach: Reach, down = 0): void {
    if (!(t >= 0)) return;
    this.t = t;
    this.within = reach.within;
    this.clocks.gap = reach.gap;
    this.light(chase, players, remotes, own, sim, t);
    for (const p of players) {
      if (p.back?.with !== undefined) this.clocks.takes(p.back.with, p.id, p.back.ms);
      if (p.back && t < p.back.ms && isPolice(chase, p.id, t)) this.clocks.leaves(p.id);
    }
    for (let i = 0; i < players.length; i++) {
      const r = players[i];
      if (!hasCar(r) || isPolice(chase, r.id, t) || r.finish !== undefined) { this.clocks.stop(r.id); continue; }
      if (!this.chased(r, remotes, own)) { if ((r.back && t < r.back.ms) || ((down >> r.id) & 1) === 1) this.clocks.away(r.id, t); else this.clocks.step(r.id, t, -1); continue; } // (a wreck: the clock stands)
      let by = -1, least = Infinity, any = false;
      const z = this.z(r.id, remotes, own, sim);
      for (let k = 0; k < players.length; k++) {
        const p = players[k];
        // (Police on their way back from far behind are seen until they leap, but catch nobody: the room does not count them.)
        if (p.id === r.id || !(t >= catchesFrom(chase, p.id)) || (p.back?.far && t < p.back.ms) || !this.chased(p, remotes, own)) continue;
        if (this.z(p.id, remotes, own, sim) <= z) any = true;
        const d = this.apart(p.id, r.id, remotes, own, sim);
        if (d >= 0) this.clocks.sees(r.id, p.id, t);
        if (d >= 0 && d < least) { least = d; by = p.id; }
      }
      this.clocks.step(r.id, t, by, any);
    }
  }

  /** How long somebody has been right behind the runner in `slot`, ms; 0: nobody is. */
  clock(slot: number): number { return slot < 0 ? 0 : Math.min(MOST_MS, this.clocks.ms[slot]); }

  /** That runner has crashed: so long the clock still waits for police behind them, ms; 0: it does not. */
  waits(slot: number): number { return slot < 0 ? 0 : this.clocks.waits(slot, this.t); }

  /** And that time does not run out, since all police are ahead of them. */
  stands(slot: number): boolean { return slot >= 0 && this.clocks.stands(slot, this.t); }

  /** The runner police car `slot` was right behind as they crashed, and may come back with; -1: there is none, or it is right behind somebody else by now. */
  lost(slot: number): number {
    const at = this.clocks.lost(slot, this.t), now = at < 0 ? -1 : this.catching(slot);
    return now >= 0 && now !== at && this.waits(now) === 0 ? -1 : at;
  }

  /** Seconds until that runner is caught, at least 1. */
  secondsLeft(slot: number): number { return Math.max(1, Math.ceil((CATCH_MS - this.clock(slot)) / 1000)); }

  /** The runner police car `slot` is catching (the one it has been behind longest; a clock that only waits after a crash comes last); -1: nobody. */
  catching(slot: number): number {
    let at = -1, most = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.clocks.ms.length; i++) {
      if (!(this.clocks.ms[i] > 0) || this.clocks.by[i] !== slot) continue;
      const ms = this.clocks.ms[i] - (this.waits(i) > 0 ? CATCH_MS : 0);
      if (ms > most) { most = ms; at = i; }
    }
    return at;
  }

  /** A runner somebody else than police car `slot` is right behind, the one for longest; -1: nobody is. */
  helped(slot: number): number {
    let at = -1;
    for (let i = 0; i < this.clocks.ms.length; i++) if (this.clocks.ms[i] >= CALL_MS && this.clocks.by[i] >= 0 && this.clocks.by[i] !== slot && this.waits(i) === 0 && (at < 0 || this.clocks.ms[i] > this.clocks.ms[at])) at = i;
    return at;
  }

  /** Who is right behind the runner in `slot`; -1: nobody. */
  behind(slot: number): number { return slot < 0 || !(this.clocks.ms[slot] > 0) ? -1 : this.clocks.by[slot]; }

  /** How much of the time to catch the runner in `slot` has passed, 0..1. */
  share(slot: number): number { return this.clock(slot) / CATCH_MS; }

  /** `slot` is about to be caught, or about to catch somebody. */
  near(slot: number): boolean {
    for (let i = 0; i < this.clocks.ms.length; i++) if (this.clocks.ms[i] >= NEAR_MS && (i === slot || this.clocks.by[i] === slot)) return true;
    return false;
  }

  clear(): void { this.clocks.clear(); this.lit = 0; }

  /** Lamps and siren are for those who are after somebody: all day long they would only be noise. */
  private light(chase: Readonly<ChaseState>, players: readonly PlayerInfo[], remotes: readonly RemoteCar[], own: number, sim: Readonly<SimSnapshot>, t: number): void {
    let lit = 0;
    for (const p of players) {
      if (!(t >= catchesFrom(chase, p.id) - FRESH_MS) || !this.chased(p, remotes, own)) continue;
      const within = ((this.lit >> p.id) & 1) === 1 ? UNLIT_M : LIT_M;
      for (const r of players) if (!isPolice(chase, r.id, t) && this.chased(r, remotes, own) && Math.abs(this.z(r.id, remotes, own, sim) - this.z(p.id, remotes, own, sim)) < within) { lit |= 1 << p.id; break; }
    }
    this.lit = lit;
  }

  private z(id: number, remotes: readonly RemoteCar[], own: number, sim: Readonly<SimSnapshot>): number {
    return id === own ? sim.carCurr.z + sim.originZ : remotes[id].pose.pz;
  }

  private chased(p: Readonly<PlayerInfo>, remotes: readonly RemoteCar[], own: number): boolean {
    return hasCar(p) && p.finish === undefined && (p.id === own || remotes[p.id].visible);
  }

  private apart(police: number, runner: number, remotes: readonly RemoteCar[], own: number, sim: Readonly<SimSnapshot>): number {
    const c = sim.carCurr, v = sim.velocity, z = c.z + sim.originZ;
    if (police === own) { const r = remotes[runner].pose; return behind(c.x, z, v.x, v.z, r.px, r.pz, r.vx, r.vz, this.within); }
    const p = remotes[police].pose;
    if (runner === own) return behind(p.px, p.pz, p.vx, p.vz, c.x, z, v.x, v.z, this.within);
    const r = remotes[runner].pose;
    return behind(p.px, p.pz, p.vx, p.vz, r.px, r.pz, r.vx, r.vz, this.within);
  }
}
