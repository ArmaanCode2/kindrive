// Two bots in a room of their own who bump into each other: the leader's switch reaches both pages, they are linked
// directly, one is put behind the other and a little faster, and both pages feel the touch, each on its own. About 15 s.
// (Not part of the long scenario: its bots do not look out for each other, and a bump there would be an accident.)
import { START_DELAY_MS } from '../src/net/protocol';
import { trafficLevel } from '../src/traffic/conveyor';
import { Bot } from './bot';
import type { ScenarioEnv } from './scenario';

/** Later than the 5 s after the start in which nobody can be bumped into. */
const FROM_S = 6;
const TRIES = 3;

/** What went wrong (empty: nothing). */
export async function runBumpBots(env: ScenarioEnv, build?: string): Promise<string[]> {
  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail = ''): boolean => {
    env.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failures.push(detail ? `${name} (${detail})` : name);
    return ok;
  };
  if (!env.createPeer) return ['bumping needs direct links'];
  const code = await env.createRoom(), bots: Bot[] = [];
  const stop = env.startTicker((now) => { for (const b of bots) b.advance(now); });
  const waitFor = async (cond: () => boolean, ms: number): Promise<boolean> => {
    for (const end = env.now() + ms; !cond();) {
      if (env.now() >= end) return false;
      await env.sleep(20);
    }
    return true;
  };
  try {
    for (let i = 0; i < 2; i++) {
      const bot = new Bot({
        name: `bump${i}`, clientId: `kindrive-bump-${code}-${i}`, code, url: env.wsUrl(code), driveSeed: 77 + i, cruise: 32, build, car: i % 2 ? 'swift' : undefined,
        localNow: () => env.now(), deps: env.deps, createPeer: env.createPeer(i), log: (line) => env.log(line),
      });
      bots.push(bot);
      bot.connect();
      if (!check(`${bot.name} is in the room`, await waitFor(() => bot.welcomed, 10_000), bot.metrics.errors.join('; '))) return failures;
    }
    const [front, back] = bots;
    front.chooseBumping(true); // (the first one in leads the room)
    front.chooseTraffic('calm'); // (nearly nobody in the way of the two)
    check('both see that the leader turned bumping on, and the traffic down', await waitFor(() => bots.every((b) => b.room?.bumping === true && b.room.traffic === 'calm'), 3000));
    if (!check('the two are linked directly', await waitFor(() => front.linkTo(back.you)?.path === 'direct' && back.linkTo(front.you)?.path === 'direct', 15_000))) return failures;
    for (const b of bots) b.setReady(true);
    if (!check('both drive', await waitFor(() => bots.every((b) => b.driving && b.runTimeSec() > FROM_S), START_DELAY_MS + 1000 * FROM_S + 10_000))) return failures;
    check('the run has bumping on', bots.every((b) => b.run?.bumping === true));
    check('and the traffic that was picked', bots.every((b) => b.run?.traffic === 'calm') && trafficLevel() === 'calm', trafficLevel());
    front.driver.holdLane();
    const both = (): boolean => front.touchesOf(back.you) > 0 && back.touchesOf(front.you) > 0;
    let touched = false;
    for (let i = 0; i < TRIES && !touched; i++) touched = back.driveInto(front.you) && await waitFor(both, 3000);
    check('one drives into the other, and both pages feel it', touched, `touches: ${front.name} ${front.touchesOf(back.you)}, ${back.name} ${back.touchesOf(front.you)}`);
    check('nobody is out from it', bots.every((b) => b.status === 'driving'), bots.map((b) => `${b.name}=${b.status}`).join(' '));
    for (const b of bots) if (b.metrics.errors.length > 0) failures.push(`${b.name}: ${b.metrics.errors.join('; ')}`);
  } finally {
    stop();
    for (const b of bots) b.dispose();
  }
  return failures;
}
