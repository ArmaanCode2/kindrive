// Last one out against a running room server, with traffic: at every cut the car goes that was really last at that moment
// (as its own simulation says), all pages name the same cars in the same order, and one is left. With eight drivers it takes
// about four and a half minutes of real time, with two or three a minute and a half.
import { FIRST_CUT_MS } from '../src/game/lastOut';
import { choiceOf } from '../src/game/race';
import { START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

/** Speeds, m/s: apart enough that traffic does not make two of them equal by chance, near enough to be a race. */
const SPEEDS = [44, 34, 39, 36, 42, 32, 40, 37];
/** Two cars nearer to each other than this at a cut may go either way: the bots note their place once a step, the room works with what came over the network. */
const EVEN_M = 1;

/** What went wrong (empty: nothing). */
export async function runLastBots(env: ScenarioEnv, build?: string, drivers = 3): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} last one out, ${drivers}: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [];
  /** Per page: "number:slot" of every cut it saw. */
  const seen: string[][] = Array.from({ length: drivers }, () => []);
  /** Per cut announced (its run time): where each bot's own car was then. */
  const marks = new Map<number, number[]>();
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => {
      b.advance(now);
      const run = b.room?.run, cut = b.room?.play?.cut;
      if (!run || !cut) return;
      if (cut.at !== null && !marks.has(cut.at - run.t0)) marks.set(cut.at - run.t0, new Array<number>(drivers).fill(Number.NaN));
      if (b.driving) for (const [at, places] of marks) if (Number.isNaN(places[i]) && b.runTimeSec() * 1000 >= at && b.runTimeSec() * 1000 < at + 200) places[i] = b.worldZ;
      const line = `${cut.n}:${cut.out}`;
      if (cut.n > 0 && seen[i][seen[i].length - 1] !== line) seen[i].push(line);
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
        car: env.cars?.[i % env.cars.length] ?? (i % 2 ? 'swift' : undefined), name: `last${i}`, clientId: `kindrive-last${drivers}-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 31 + i, cruise: SPEEDS[i], build,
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
    check('the first cut is a minute after the start', play!.cut!.at! - run!.t0 === FIRST_CUT_MS, `${play!.cut!.at! - run!.t0} ms`);
    if (!check('the run ends', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), FIRST_CUT_MS + 45_000 * drivers + 20_000))) return failures;
    check('every page saw the same cars go, in the same order', seen.every((s) => s.join(' ') === seen[0].join(' ')), seen[0].join(' '));
    // (A cut that was moved, since somebody crashed, has places and nobody who went at it.)
    const results = bots[0].room?.results ?? [], wrong: string[] = [];
    let checked = 0;
    for (const r of results) {
      if (r.outcome !== 'cut') continue;
      const places = marks.get(r.timeMs), own = places?.[bots.findIndex((b) => b.you === r.id)] ?? Number.NaN;
      if (!places || Number.isNaN(own)) { wrong.push(`no place of ${r.id} at ${r.timeMs}`); continue; }
      const behind = Math.min(...places.filter((z) => !Number.isNaN(z)));
      checked++;
      if (own > behind + EVEN_M) wrong.push(`${r.id} went at ${r.timeMs} ms, ${(own - behind).toFixed(1)} m ahead of the last one`);
    }
    check('at each cut the car went that was really last', wrong.length === 0 && checked > 0, wrong.join('; ') || `${checked} cuts`);
    const told = bots.map((b) => JSON.stringify(b.room?.results?.map((r) => [r.id, r.outcome])));
    check('one winner, the same results for all', told.every((r) => r === told[0]) && results.filter((r) => r.outcome === 'won').length === 1, told[0]);
    check('the win counts for the evening', bots[0].room!.players.reduce((n, p) => n + (p.wins ?? 0), 0) === 1);
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}
