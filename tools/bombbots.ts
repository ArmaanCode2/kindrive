// Pass the Bomb against a running room server, with traffic: the bomb car goes after the nearest one still in and rams it, R when nobody
// is ahead. Every page must see the same bombs, the timers must be those of the rules, nobody hits back at once, a pass must have
// happened where the two cars really were close (each bot's own simulation), and one is left in the end.
import { DODGE_WITHIN_M, fuseMs, holdAt, NO_BACK_MS, ROUND_MS, type BombState, type Hold } from '../src/game/bomb';
import { choiceOf } from '../src/game/race';
import { START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

const SPEEDS = [36, 40, 33, 38, 42, 35, 39, 37];
/** After so many passes of one bomb whoever has it stops chasing: nobody here dodges, and two of them would pass it back and forth for ever (2026-12-29: every 7 s, for as long as one looked). */
const TIRED = 6;
/** What a place may be off between two of them, m. */
const SLACK_M = 8;

/** What went wrong (empty: nothing). `lagMs`: everybody's way to the room takes so long. */
export async function runBombBots(env: ScenarioEnv, build?: string, drivers = 3, lagMs = 0): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} bomb, ${drivers}: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [], at = { ms: 0, x: 0, z: 0, vx: 0, vz: 0 };
  const places: { ms: number; z: number }[][] = Array.from({ length: drivers }, () => []);
  /** Per page: every hold it was told of, in the order they came. By its run time and who had it: in a crowd it goes on twice in the same millisecond. */
  const holds: Map<string, Hold>[] = Array.from({ length: drivers }, () => new Map<string, Hold>()), keyOf = (h: Hold): string => `${h.ms} ${h.slot}`;
  let last: BombState | null = null, leaps = 0, asked = 0;
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => {
      b.advance(now);
      const bomb = b.room?.play?.bomb;
      if (!bomb) return;
      if (i === 0) last = bomb;
      if (i === 0) for (const h of bomb.holds) if (!holds[0].has(keyOf(h)) && h.by >= 0) {
        const was = [...holds[0].values()].pop(), gap = (bots.find((o) => o.you === h.slot)?.worldZ ?? NaN) - (bots.find((o) => o.you === h.by)?.worldZ ?? NaN);
        env.log(`bomb: ${(h.ms / 1000).toFixed(1)} s, ${h.by} to ${h.slot}, had it for ${was ? ((h.ms - was.ms) / 1000).toFixed(1) : '?'} s of ${was ? ((was.zero - was.ms) / 1000).toFixed(0) : '?'}, now ${gap.toFixed(0)} m apart, ${bots.filter((o) => o.driving).length} left`);
      }
      for (const h of bomb.holds) holds[i].set(keyOf(h), h);
      const mine = places[i];
      if (!b.offRoad && b.ownPlace(at) && at.ms > 0 && !(at.ms < (mine[mine.length - 1]?.ms ?? -100) + 50)) mine.push({ ms: at.ms, z: at.z });
      const h = holdAt(bomb, b.runTimeSec() * 1000);
      let to = -1;
      if (b.driving && h?.slot === b.you && bomb.passes < TIRED) {
        let least = Infinity;
        for (const o of bots) {
          if (o === b || !o.driving || o.offRoad || (o.you === h.by && b.runTimeSec() * 1000 < h.ms + NO_BACK_MS)) continue;
          const d = o.worldZ - b.worldZ, far = d < -10 ? 1000 - d : Math.abs(d); // (rather one ahead)
          if (far < least) { least = far; to = o.you; }
        }
        if (b.nobodyAhead && now >= asked) { asked = now + 1000; leaps++; b.catchUp(); }
      }
      if (to >= 0) b.ram(to); else b.chase(-1);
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
        car: env.cars?.[i % env.cars.length] ?? (i % 2 ? 'swift' : undefined), name: `bomb${i}`, clientId: `kindrive-bomb${drivers}-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 171 + i, cruise: SPEEDS[i], build,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer?.(i) ?? null, log: (line) => env.log(line),
        WebSocketImpl: lagMs > 0 ? env.faultSocket({ delayMs: lagMs, jitterMs: 40, stallEveryMs: 0, stallMs: 0, seed: 7 + i }) : undefined,
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    bots[0].chooseRace(choiceOf('bomb'));
    check('all see the mode', await waitFor(() => bots.every((b) => b.room?.race.mode === 'bomb'), 3000));
    for (const b of bots) b.setReady(true);
    if (!check('all drive', await waitFor(() => bots.every((b) => b.driving), START_DELAY_MS + 10_000))) return failures;
    if (!check('one is left in the end', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), 120_000 + drivers * 60_000))) return failures;
    const results = bots[0].room?.results ?? [], all = bots.map((b) => JSON.stringify(b.room?.results?.map((r) => [r.id, r.outcome, r.passes ?? 0, r.held ?? 0, r.by])));
    check('the same results for all, one winner, the others blown up', all.every((r) => r === all[0]) && results.length === drivers && results.filter((r) => r.outcome === 'won').length === 1 && results.every((r) => r.outcome === 'won' || r.outcome === 'bombed'), all[0]);
    check('the winner has the win', bots[0].room!.players.filter((p) => p.wins === 1).map((p) => p.id).join() === String(results.find((r) => r.outcome === 'won')?.id));
    const list = [...holds[0].values()].sort((a, c) => a.ms - c.ms), key = (m: Map<string, Hold>): string => JSON.stringify([...m.values()].sort((a, c) => a.ms - c.ms).map((h) => [h.slot, h.ms, h.zero, h.by]));
    const other = holds.findIndex((m) => key(m) !== key(holds[0]));
    check('every page saw the same bombs', other < 0, other < 0 ? `${list.length} times somebody had it` : `${key(holds[0])} and page ${other}: ${key(holds[other])}`);
    const wrong: string[] = [];
    let passes = 0, far = 0;
    list.forEach((h, i) => {
      const was = list[i - 1];
      passes = h.by < 0 ? 0 : passes + 1;
      if (h.zero !== Math.min(h.ms + fuseMs(drivers, passes), ROUND_MS)) wrong.push(`at ${h.ms}: ${h.zero - h.ms} ms after ${passes} passes`);
      if (h.by < 0) return;
      if (was?.slot !== h.by || h.ms >= was.zero) wrong.push(`at ${h.ms}: from ${h.by}, but ${was?.slot} had it until ${was?.zero}`);
      if (was?.by === h.slot && h.ms - was.ms < NO_BACK_MS) wrong.push(`at ${h.ms}: hit back after ${h.ms - was.ms} ms`);
      const a = placeAt(places[bots.findIndex((b) => b.you === h.by)], h.ms), c = placeAt(places[bots.findIndex((b) => b.you === h.slot)], h.ms);
      if (a === a && c === c) { far = Math.max(far, Math.abs(c - a)); if (Math.abs(c - a) > DODGE_WITHIN_M + SLACK_M) wrong.push(`at ${h.ms}: ${(c - a).toFixed(0)} m apart`); }
    });
    check('timers, passes and distances are those of the rules', wrong.length === 0, wrong.join('; ') || `${list.filter((h) => h.by >= 0).length} passes, at most ${far.toFixed(0)} m apart, R ${leaps} times`);
    check('somebody has passed it on', list.some((h) => h.by >= 0));
    check('nobody has it any more', last !== null && (last as BombState).won >= 0);
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}

/** Where that car was along the road at `ms` (NaN: not on it). */
function placeAt(list: readonly { ms: number; z: number }[] | undefined, ms: number): number {
  let best = Number.NaN, off = 200;
  for (const p of list ?? []) if (Math.abs(p.ms - ms) < off) { off = Math.abs(p.ms - ms); best = p.z; }
  return best;
}
