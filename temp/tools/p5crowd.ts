// CODE=ABC234 BOTS=7 SECONDS=45: that many bots join the room, link up directly, get ready and drive.
import { it } from 'vitest';
import { initPhysics } from '../../src/physics/physics';
import { Bot, netDeps } from '../../tools/bot';
import { botLinkFaults, weriftPeers } from '../../tools/rtc';

const { CODE = '', BOTS = '7', SECONDS = '45', KINDRIVE_URL = 'http://127.0.0.1:8787' } = process.env;

it('a crowd', async () => {
  await initPhysics();
  const now = () => performance.now();
  const bots = Array.from({ length: Number(BOTS) }, (_, i) => new Bot({
    name: `bot${i}`, clientId: `crowd-${CODE}-${i}`, code: CODE, url: `${KINDRIVE_URL.replace(/^http/, 'ws')}/ws/${CODE}`, driveSeed: 100 + i,
    localNow: now, deps: netDeps, createPeer: weriftPeers(botLinkFaults(i)), fps: 30,
  }));
  const tick = setInterval(() => { for (const b of bots) b.advance(now()); }, 4);
  for (const b of bots) { b.connect(); await new Promise((r) => setTimeout(r, 150)); }
  await new Promise((r) => setTimeout(r, 6000));
  for (const b of bots) b.setReady(true);
  await new Promise((r) => setTimeout(r, Number(SECONDS) * 1000));
  clearInterval(tick);
  process.stdout.write(`crowd: ${bots.map((b) => `${b.name} ${b.status}, errors ${b.metrics.errors.length}, dropped physics ${b.metrics.droppedMs.toFixed(0)} ms`).join('; ')}\n`);
  for (const b of bots) b.dispose();
});
