// Police chase against a running room server, with traffic: the police go after the nearest runner, whoever is caught joins
// them, crashed cars come back. The room's catches are checked against where the cars really were (each bot's own simulation),
// and all pages must have seen the same ones. Ends when everybody is caught or through the gate: at most the time limit.
import { behind, CATCH_MS, CatchClocks, catchesFrom, HEAD_START_MS, isPolice, type ChaseState } from '../src/game/chase';
import { choiceOf } from '../src/game/race';
import { speedBack } from '../src/game/lives';
import { SPIKES } from '../src/game/spikes';
import { COME_BACK_MS, START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

const SPEEDS = [36, 40, 33, 38, 42, 35, 39, 37];
/** The room's moment of a catch and the one worked out from the true places may be this far apart, ms: gaps of a moment look different over the network. */
const SAME_MS = 1300;
interface Place { ms: number; x: number; z: number; vx: number; vz: number }

/** What went wrong (empty: nothing). `lagMs`: everybody's way to the room takes so long. */
export async function runChaseBots(env: ScenarioEnv, build?: string, drivers = 3, lagMs = 0): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} chase, ${drivers}: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [];
  const places: Place[][] = Array.from({ length: drivers }, () => []);
  /** Per page, what it saw last of the chase. */
  const seen: (ChaseState | null)[] = Array.from({ length: drivers }, () => null);
  let asked = 0;
  const at: Place = { ms: 0, x: 0, z: 0, vx: 0, vz: 0 };
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => {
      b.advance(now);
      const c = b.room?.play?.chase;
      if (!c) return;
      seen[i] = c;
      const mine = places[i];
      if (!b.offRoad && b.ownPlace(at) && at.ms > 0 && !(at.ms < (mine[mine.length - 1]?.ms ?? -100) + 100)) mine.push({ ...at });
      // The police go after the nearest runner.
      const t = b.runTimeSec() * 1000;
      let to = -1;
      if (isPolice(c, b.you, t)) {
        let least = Infinity;
        for (const o of bots) {
          if (o === b || !o.driving || isPolice(c, o.you, t) || o.room?.players.find((p) => p.id === o.you)?.finish !== undefined) continue;
          const d = Math.abs(o.worldZ - b.worldZ);
          if (d < least) { least = d; to = o.you; }
        }
        if ((to >= 0 && b.farBehind) || b.lostRunner >= 0) b.catchUp();
        if (to >= 0 && t > HEAD_START_MS + 3000 && b.laySpikes()) asked++;
      }
      b.chase(to);
    });
  });
  const waitFor = async (cond: () => boolean, ms: number): Promise<boolean> => {
    for (const end = env.now() + ms; !cond();) {
      if (env.now() >= end) return false;
      await env.sleep(20);
    }
    return true;
  };
  try {
    for (let i = 0; i < drivers; i++) {
      const bot = new Bot({
        car: env.cars?.[i % env.cars.length] ?? (i % 2 ? 'swift' : undefined), name: `chase${i}`, clientId: `kindrive-chase${drivers}-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 131 + i, cruise: SPEEDS[i], build,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer?.(i) ?? null, log: (line) => env.log(line),
        WebSocketImpl: lagMs > 0 ? env.faultSocket({ delayMs: lagMs, jitterMs: 40, stallEveryMs: 0, stallMs: 0, seed: 7 + i }) : undefined,
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    bots[0].chooseRace(choiceOf('chase', 5));
    check('all see the mode', await waitFor(() => bots.every((b) => b.room?.race.mode === 'chase'), 3000));
    for (const b of bots) b.setReady(true);
    if (!check('all drive', await waitFor(() => bots.every((b) => b.driving), START_DELAY_MS + 10_000))) return failures;
    const limit = bots[0].room!.raceEnds! - bots[0].room!.run!.t0;
    if (!check('the chase ends', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), limit + 25_000))) return failures;
    const told = seen.map((c) => JSON.stringify(c));
    check('every page saw the same police and the same catches', told.every((t) => t === told[0]), told[0]);
    // (With the last runner caught before that there is nobody to lay them for: a page on a slow line still asks.)
    const { joined, runners } = seen[0]!;
    if (asked > 0 && (joined.length < runners || joined[joined.length - 1].ms > SPIKES.first + 2 * lagMs + 1000)) check('the spikes lie ahead of the runners, the same ones on every page', seen[0]!.spikes !== undefined, `${asked} asked for, ${bots.reduce((n, b) => n + b.sim.spiked, 0)} cars over one`);
    const c = seen[0]!, results = bots[0].room?.results ?? [];
    const all = bots.map((b) => JSON.stringify(b.room?.results?.map((r) => [r.id, r.outcome, r.catches ?? 0])));
    check('the same results for all', all.every((r) => r === all[0]) && results.length === drivers, all[0]);
    check('somebody has won', bots[0].room!.players.some((p) => (p.wins ?? 0) > 0));
    check('nobody is police but by a police car', c.joined.every((j) => j.by >= 0), JSON.stringify(c.joined));
    checkBacks(bots, check);
    checkCatches(c, bots.map((b) => b.you), places, bots.map((b) => b.backs), check);
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}

/** Whoever crashed is back a little behind the place, at half the speed, and does not hit the same accident again. */
export function checkBacks(bots: readonly Bot[], check: (name: string, ok: boolean, detail?: string) => boolean, away = COME_BACK_MS): void {
  const all = bots.flatMap((b) => b.backs.filter((x) => x.crash === x.crash)), wrong = all.filter((x) => x.gap < 40 || x.gap > 60 + 12 * bots.length + 96 * 3 || Math.abs(x.speed - speedBack(x.before)) > 0.5 || x.at - x.crash < away - 50 || x.at - x.crash > away + 1500);
  // (Also police who went back to the others without a crash: they come back among the traffic just the same.)
  const every = bots.reduce((n, b) => n + b.backs.length, 0), again = bots.flatMap((b) => b.backs.filter((x) => b.metrics.ownCrashes.some((c) => c.runMs > x.at && c.runMs - x.at < 6000)));
  check('whoever crashed is back behind the place, half as fast', wrong.length === 0, `${all.length} times, ${all.map((x) => `${x.gap.toFixed(0)} m and ${(x.speed * 3.6).toFixed(0)} of ${(x.before * 3.6).toFixed(0)} km/h`).join(', ')}`);
  check('and seldom crashes again right away', again.length <= Math.max(1, 0.2 * every), `${again.length} of ${every}, ${all.length} of them after a crash`);
}

/** The room's catches against the same rules on the true places. */
function checkCatches(c: ChaseState, slots: number[], places: Place[][], backs: readonly Bot['backs'][], check: (name: string, ok: boolean, detail?: string) => boolean): void {
  const clocks = new CatchClocks(), next = places.map(() => 0), done = new Set<number>(), wrong: string[] = [];
  const caught = c.joined.filter((j) => j.by >= 0);
  const end = Math.max(...places.map((p) => p[p.length - 1]?.ms ?? 0));
  const where = (i: number, t: number): Place | null => {
    const list = places[i];
    while (next[i] < list.length && list[next[i]].ms <= t) next[i]++;
    const p = list[next[i] - 1];
    return p && t - p.ms < 300 ? p : null; // (no place: a wreck, or not back yet)
  };
  let longest = 0;
  for (let t = 0; t <= end; t += 100) {
    const now = places.map((_, i) => where(i, t));
    slots.forEach((slot, i) => {
      const r = now[i], join = c.joined.find((j) => j.slot === slot);
      if (isPolice(c, slot, t)) return;
      if (backs[i].some((b) => t >= b.crash && t < b.at)) { clocks.away(slot, t); return; }
      if (!r) return;
      let by = -1, any = false;
      slots.forEach((q, k) => { const p = now[k]; if (p && t >= catchesFrom(c, q) && p.z <= r.z) any = true; if (by < 0 && p && t >= catchesFrom(c, q) && behind(p.x, p.z, p.vx, p.vz, r.x, r.z, r.vx, r.vz) >= 0) by = q; });
      const ms = clocks.step(slot, t, by, any);
      if (!join || join.ms > t) longest = Math.max(longest, ms);
      if (ms >= CATCH_MS && !done.has(slot)) {
        done.add(slot);
        if (!join || Math.abs(join.ms - t) > SAME_MS) wrong.push(`${slot} should be caught at ${t} ms, the room says ${join ? join.ms : 'never'}`);
      }
    });
  }
  // The other way round: nobody caught whom the true clock had nowhere near the end.
  for (const j of caught) if (!done.has(j.slot) && clocks.ms[j.slot] < CATCH_MS - SAME_MS) wrong.push(`${j.slot} was caught at ${j.ms} ms with a true clock of ${clocks.ms[j.slot]} ms`);
  check('the catches are the true ones', wrong.length === 0, wrong.join('; ') || `${caught.length} caught, ${c.joined.length - caught.length} took over, longest clock ${(longest / 1000).toFixed(1)} s`);
}
