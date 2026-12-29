// Two Drivers against a running room server, with traffic: teams made by the room, one bot steers and sees where it goes, the other one has
// the pedals and presses what the first one would like, so it reaches the car only over the network. All pages agree on hearts, times and winners.
import { HEARTS, type TeamCar } from '../src/game/copilot';
import { choiceOf } from '../src/game/race';
import { START_DELAY_MS } from '../src/net/protocol';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

/** What went wrong (empty: nothing). */
export async function runDuoBots(env: ScenarioEnv, build?: string, players = 4): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} two drivers, ${players}: ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  const code = await env.createRoom(), bots: Bot[] = [], seen: (readonly TeamCar[] | null)[] = Array.from({ length: players }, () => null);
  let fastest = 0, outside = 0, tellAt = 0;
  const stop = env.startTicker((now) => {
    bots.forEach((b, i) => {
      if (b.duoPart === 'pedals') { const d = bots.find((o) => o.you === b.room?.players.find((p) => p.id === b.you)?.seat?.car); if (d) b.press(d.wish); }
      b.advance(now);
      const duo = b.room?.play?.duo;
      if (!duo) return;
      seen[i] = duo;
      if (b.duoPart === 'steers') fastest = Math.max(fastest, Math.hypot(b.sim.snapshot.velocity.x, b.sim.snapshot.velocity.z));
      if (b.driving && b.blindfold) outside++;
    });
    if (now < tellAt) return;
    tellAt = now + 4000;
    for (const b of bots) if (b.duoPart === 'steers' && b.driving) env.log(`${b.name}: ${b.runTimeSec().toFixed(1)} s, ${b.worldZ.toFixed(0)} m, ${(b.sim.snapshot.speed * 3.6).toFixed(0)} km/h, wants gas ${b.wish.throttle.toFixed(2)} brake ${b.wish.brake.toFixed(2)}, the car gets ${b.sim.snapshot.throttle.toFixed(2)} and ${b.sim.snapshot.brake.toFixed(2)}${b.sim.snapshot.handbrake ? ', handbrake' : ''}${b.pedalsHeard ? '' : ', no pedals heard'}${b.offRoad ? ', off the road' : ''}`);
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
        name: `duo${i}`, clientId: `kindrive-duo${players}-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 211 + i, build,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer?.(i) ?? null, log: (line) => env.log(line),
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    bots[0].chooseRace(choiceOf('duo', 3));
    check('all see the mode', await waitFor(() => bots.every((b) => b.room?.race.mode === 'duo'), 3000));
    const teams = Math.floor(players / 2);
    bots[players - 1].makeTeams();
    check('everybody has a seat in a team', await waitFor(() => bots.filter((b) => b.role === 'driver').length === teams && bots.every((b) => b.role !== 'spectator'), 3000));
    for (const b of bots) b.setReady(true);
    if (!check('the run starts', await waitFor(() => bots.every((b) => b.inRun), START_DELAY_MS + 10_000))) return failures;
    const steers = bots.filter((b) => b.duoPart === 'steers'), feet = bots.filter((b) => b.duoPart === 'pedals');
    check('one steers, one has the pedals, a third one sits in the back', steers.length === teams && feet.length === teams && bots.filter((b) => b.duoPart === 'back').length === players - 2 * teams);
    if (!check('the run ends', await waitFor(() => bots.every((b) => b.room?.phase === 'lobby'), 330_000))) return failures;
    const told = seen.map((c) => JSON.stringify(c)), last = seen[0]!, results = bots[0].room?.results ?? [], all = bots.map((b) => JSON.stringify(b.room?.results));
    check('every page saw the same hearts', told.every((t) => t === told[0]), told[0]);
    check('the same results for all, with the names of the others', all.every((r) => r === all[0]) && results.length === teams && results.every((r) => (r.with?.length ?? 0) >= 1), all[0]);
    check('most teams reach the gate, the others have no heart left', results.every((r) => r.outcome === 'finished' || last.find((c) => c.slot === r.id)!.hits === HEARTS) && results.some((r) => r.outcome === 'finished'));
    check('they drove, and not faster than 200 km/h and a little', fastest * 3.6 > 60 && fastest * 3.6 < 207, `${(fastest * 3.6).toFixed(0)} km/h`);
    check('nobody was blind', outside === 0);
    if (teams > 1) check('the whole team has won', bots[0].room!.players.filter((p) => p.wins === 1).length >= 2);
    check('the seats have moved on', feet.every((g) => g.role === 'driver') && steers.every((d) => d.role === 'passenger'));
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}
