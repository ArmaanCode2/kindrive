// "Your car touched mine" between two pages: over the direct link, to the right player, in the right run, and not too often.
import { beforeEach, describe, expect, it } from 'vitest';
import type { BumpMessage } from '../../src/net/bumpMessage';
import { newCarStateRecord } from '../../src/net/codec';
import { BUMPS_A_SECOND } from '../../src/net/meshConnection';
import { START_DELAY_MS } from '../../src/net/protocol';
import { RoomWorld, client, type Client } from './roomWorld';

describe('a bump told to a friend', () => {
  let w: RoomWorld;
  let a: Client, b: Client, c: Client;
  beforeEach(() => { w = new RoomWorld(); });

  /** Ann, Ben and Cat drive, 2 s into a run; Cat's page makes no links. */
  async function start(bumping = true): Promise<void> {
    a = client(w, 'Ann'); await w.advance(500);
    b = client(w, 'Ben'); c = client(w, 'Cat', false);
    await w.advance(3000);
    if (bumping) a.conn.sendControl({ t: 'bumping', bumping: true });
    for (const p of [a, b, c]) p.conn.sendControl({ t: 'ready', ready: true });
    await w.advance(START_DELAY_MS + 2000);
    expect(w.hub.room.snapshot()?.run?.bumping).toBe(bumping ? true : undefined);
    expect([a, b, c].map((p) => p.conn.you)).toEqual([0, 1, 2]);
  }
  const now = (p: Client) => Math.round(p.conn.clock.now() - p.conn.room!.run!.t0);
  const bump = (over: Partial<BumpMessage> = {}): BumpMessage => ({ t: 'bump', car: 1, runMs: now(a), jx: 0, jy: 0, jz: 1500, px: 0, py: 0.1, pz: -2, ...over });
  /** Text straight onto the link, as a page that plays by no rules would. */
  const raw = (v: unknown) => a.conn.mesh!.sendText(1, JSON.stringify(v));

  it('comes to that friend alone, as it was sent, and never to the room', async () => {
    await start();
    const said = bump(), sent = w.sent.length;
    a.conn.sendBump!(said);
    a.conn.sendBump!(bump({ car: 2 })); // (no link: lost)
    await w.advance(100);
    expect(b.bumps).toEqual([{ from: 0, bump: said }]);
    expect(a.bumps).toEqual([]);
    expect(c.bumps).toEqual([]);
    expect(w.sent.slice(sent).some((s) => typeof s.data === 'string' && s.data.includes('"bump"'))).toBe(false);
  });

  it('counts only for our own car, in this run, about now, and with the right shape', async () => {
    await start();
    const run = a.conn.room!.run!.runId, good = () => ({ k: 'bump', run, ...bump() });
    for (const bad of [{ car: 0 }, { car: 2 }, { run: run + 1 }, { run: undefined }, { runMs: now(a) + 5000 }, { runMs: now(a) - 5000 }, { jz: 1e9 }, { jx: 'a' }, { pz: 50 }, { t: 'crash' }]) raw({ ...good(), ...bad });
    for (const junk of [null, 5, [], 'bump', {}]) raw(junk);
    a.conn.mesh!.sendText(1, '{"k":"bump"');
    await w.advance(100);
    expect(b.bumps).toEqual([]);
    raw({ ...good(), more: 'fields' });
    await w.advance(100);
    expect(b.bumps).toHaveLength(1);
    expect(Object.keys(b.bumps[0].bump).sort()).toEqual(['car', 'jx', 'jy', 'jz', 'px', 'py', 'pz', 'runMs', 't']);
  });

  it('counts only so many times a second', async () => {
    await start();
    for (let i = 0; i < 20; i++) a.conn.sendBump!(bump());
    await w.advance(200);
    expect(b.bumps).toHaveLength(BUMPS_A_SECOND);
    await w.advance(1000);
    a.conn.sendBump!(bump());
    await w.advance(100);
    expect(b.bumps).toHaveLength(BUMPS_A_SECOND + 1);
  });

  it('is nothing in a run without bumping', async () => {
    await start(false);
    a.conn.sendBump!(bump());
    await w.advance(100);
    expect(b.bumps).toEqual([]);
  });

  it('positions go both ways directly: only then can two cars bump into each other', async () => {
    await start();
    const drive = async (ms: number, who: Client[]) => {
      for (let t = 0; t < ms; t += 50) {
        for (const p of who) p.conn.sendCarState({ ...newCarStateRecord(), tick: Math.round(w.timers.now / 16), runMs: now(p), pz: 20 + p.conn.you * 12 });
        await w.advance(50);
      }
    };
    await drive(1500, [a, b, c]);
    const direct = (p: Client) => [0, 1, 2].map((slot) => p.conn.bothDirect!(slot));
    expect([direct(a), direct(b), direct(c)]).toEqual([[false, true, false], [true, false, false], [false, false, false]]);
    // Ben's page goes silent, then Ann's news no longer count for a pair either.
    await drive(1500, [a]);
    expect(direct(a)[1]).toBe(false);
    await drive(1500, [a, b]);
    expect(direct(a)[1]).toBe(true);
    b.conn.close();
    await drive(300, [a]);
    expect(direct(a)[1]).toBe(false);
  });
});
