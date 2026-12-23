// Last one out against a running room server: three bots with traffic, one of them slow. At the first cut the car goes that
// was really last, for every page the same one, and the run ends with one winner. About 100 s of real time.
import { FIRST_CUT_MS } from '../src/game/lastOut';
import { choiceOf } from '../src/game/race';
import { START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

const SPEEDS = [44, 34, 39];

/** What went wrong (empty: nothing). */
export async function runLastBots(env: ScenarioEnv, build?: string): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} last one out: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [], at = SPEEDS.map(() => Number.NaN);
  let cutRun = Infinity;
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => { b.advance(now); if (Number.isNaN(at[i]) && b.driving && b.runTimeSec() * 1000 >= cutRun) at[i] = b.worldZ; });
  });
  const waitFor = async (cond: () => boolean, ms: number): Promise<boolean> => {
    for (const end = env.now() + ms; !cond();) {
      if (env.now() >= end) return false;
      await env.sleep(20);
    }
    return true;
  };
  try {
    for (let i = 0; i < SPEEDS.length; i++) {
      const bot = new Bot({
        name: `last${i}`, clientId: `kindrive-last-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 31 + i, cruise: SPEEDS[i], build,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer?.(i) ?? null, log: (line) => env.log(line),
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    bots[0].chooseRace(choiceOf('last'));
    check('all see the mode', await waitFor(() => bots.every((b) => b.room?.race.mode === 'last'), 3000));
    for (const b of bots) b.setReady(true);
    if (!check('all drive', await waitFor(() => bots.every((b) => b.driving), START_DELAY_MS + 10_000))) return failures;
    const { run, play } = bots[0].room!;
    cutRun = play!.cut!.at! - run!.t0;
    check('the first cut is a minute after the start', cutRun === FIRST_CUT_MS, `${cutRun} ms`);
    // (One that crashed before it is out already: then the race is between the others.)
    if (!check('somebody goes at the cut', await waitFor(() => bots.every((b) => (b.room?.play?.cut?.n ?? 0) > 0 || b.room?.phase === 'lobby'), FIRST_CUT_MS + 5000))) return failures;
    const outs = bots.map((b) => b.room?.play?.cut?.out ?? -1), known = at.map((z, i) => (Number.isNaN(z) ? Infinity : z)), least = known.indexOf(Math.min(...known));
    check('it is the car that was last, on every page', outs.every((o) => o === bots[least].you), `out: ${outs.join(' ')}; places at the cut: ${at.map((z) => z.toFixed(1)).join(' ')} m`);
    if (!check('the run ends', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), 50_000))) return failures;
    const results = bots.map((b) => JSON.stringify(b.room?.results?.map((r) => [r.id, r.outcome])));
    check('one winner, the same results for all', results.every((r) => r === results[0]) && (bots[0].room?.results?.filter((r) => r.outcome === 'won').length ?? 0) === 1, results[0]);
    check('the win counts for the evening', bots[0].room!.players.reduce((n, p) => n + (p.wins ?? 0), 0) === 1);
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}
