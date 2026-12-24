// Co-pilot against a running room server, with traffic: teams made by the room, drivers who only get late and rough orders
// (copilottrial.ts), guides who tap their shoulders. All pages agree on hearts, times and winners; then the seats have moved on.
// Three kilometres take about a minute and a half.
import { HEARTS, PEEK_COST_MS, type BlindCar } from '../src/game/copilot';
import { choiceOf } from '../src/game/race';
import { START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

/** What went wrong (empty: nothing). */
export async function runCopilotBots(env: ScenarioEnv, build?: string, players = 4): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} co-pilot, ${players}: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [], seen: (readonly BlindCar[] | null)[] = Array.from({ length: players }, () => null);
  let sent = 0, next = 0, fastest = 0;
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => {
      b.advance(now);
      const blind = b.room?.play?.blind;
      if (blind) seen[i] = blind;
      if (b.blindfold) fastest = Math.max(fastest, Math.hypot(b.sim.snapshot.velocity.x, b.sim.snapshot.velocity.z));
    });
    if (now < next) return;
    next = now + 700;
    // (Who rides has no run time of their own.)
    if (bots.some((d) => d.driving && d.runTimeSec() > 3)) for (const b of bots) if (b.guiding && b.tap(sent % 2 ? 'left' : 'faster')) sent++;
  });
  const waitFor = async (cond: () => boolean, ms: number): Promise<boolean> => {
    for (const end = env.now() + ms; !cond();) {
      if (env.now() >= end) return false;
      await env.sleep(20);
    }
    return true;
  };
  try {
    for (let i = 0; i < players; i++) {
      const bot = new Bot({
        name: `blind${i}`, clientId: `kindrive-blind${players}-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 71 + i, build,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer?.(i) ?? null, log: (line) => env.log(line),
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    bots[0].chooseRace(choiceOf('copilot', 3));
    check('all see the mode', await waitFor(() => bots.every((b) => b.room?.race.mode === 'copilot'), 3000));
    bots[players - 1].makeTeams();
    const teams = Math.floor(players / 2);
    check('everybody has a seat in a team', await waitFor(() => bots.filter((b) => b.role === 'driver').length === teams && bots.every((b) => b.role !== 'spectator'), 3000));
    for (const b of bots) b.setReady(true);
    if (!check('the run starts', await waitFor(() => bots.every((b) => b.inRun), START_DELAY_MS + 10_000))) return failures;
    const drivers = bots.filter((b) => b.driving), guides = bots.filter((b) => b.guiding);
    check('one drives, one guides', drivers.length === teams && guides.length === teams && drivers.every((b) => b.blindfold));
    await waitFor(() => drivers[0].runTimeSec() > 15, 40_000);
    check('the peek counts once', drivers[0].peek() && !drivers[0].peek());
    if (!check('the run ends', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), 330_000))) return failures;
    const told = seen.map((c) => JSON.stringify(c)), last = seen[0]!, results = bots[0].room?.results ?? [];
    check('every page saw the same hearts and peeks', told.every((t) => t === told[0]), told[0]);
    check('the first team has peeked', last.find((c) => c.slot === drivers[0].you)?.peek !== undefined);
    const all = bots.map((b) => JSON.stringify(b.room?.results));
    check('the same results for all, with the names of the guides', all.every((r) => r === all[0]) && results.length === teams && results.every((r) => (r.with?.length ?? 0) >= 1), all[0]);
    check('most teams reach the gate, the others have no heart left', results.every((r) => r.outcome === 'finished' || last.find((c) => c.slot === r.id)!.hits === HEARTS) && results.some((r) => r.outcome === 'finished'));
    const peeked = results.find((r) => r.id === drivers[0].you);
    if (peeked?.raceMs !== undefined) check('the peek is in the time', peeked.raceMs > peeked.timeMs * 0.9 + PEEK_COST_MS && peeked.raceMs <= peeked.timeMs + PEEK_COST_MS + 200, `${peeked.timeMs} ms on the road, ${peeked.raceMs} ms count`);
    const felt = drivers.reduce((n, b) => n + b.felt.length, 0);
    check('the taps arrive', felt > sent * 0.9 && felt <= sent, `${felt} of ${sent}`);
    check('nobody was faster than 130 km/h and a little', fastest * 3.6 < 137, `${(fastest * 3.6).toFixed(0)} km/h`);
    if (teams > 1) check('the whole team has won', bots[0].room!.players.filter((p) => p.wins === 1).length >= 2);
    check('the seats have moved on', guides.every((g) => g.role === 'driver') && drivers.every((d) => d.role === 'passenger'));
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}
