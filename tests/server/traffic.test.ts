// How much traffic there is, in the room: the leader's choice, what a run keeps of it, and that nobody can end up with another one.
import { describe, expect, it } from 'vitest';
import { SAVE_COALESCE_MS } from '../../server/room';
import { PARTY } from '../../src/game/party';
import { choiceOf, levelOf, modeOf } from '../../src/game/race';
import { parseServerMessage } from '../../src/net/validate';
import { DEFAULT_TRAFFIC, TRAFFIC_LEVELS } from '../../src/traffic/conveyor';
import { Harness, type Sock } from './harness';

const ready = (h: Harness, socks: Sock[]): void => { for (const s of socks) h.send(s, { t: 'ready', ready: true }); };
const again = (h: Harness, socks: Sock[]): void => { h.toRestartable(); for (const s of socks) h.send(s, { t: 'restart', press: true }); };

describe('how much traffic', () => {
  it('is normal until the leader picks; everyone is told; the same choice again is free', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    expect(DEFAULT_TRAFFIC).toBe(TRAFFIC_LEVELS[2]); // (the one in the middle)
    expect([levelOf(choiceOf('race')), levelOf(choiceOf('race'), 'busy'), levelOf(choiceOf('copilot'), 'busy')]).toEqual([DEFAULT_TRAFFIC, 'busy', DEFAULT_TRAFFIC]);
    expect(h.room.snapshot()).not.toHaveProperty('traffic');
    h.send(a, { t: 'traffic', traffic: 'packed' });
    expect(b.last('room')?.room.traffic).toBe('packed');
    b.clear();
    const before = h.attachments;
    h.send(a, { t: 'traffic', traffic: 'packed' });
    expect(b.sent).toHaveLength(0);
    expect(h.attachments).toBe(before);
    h.send(a, { t: 'traffic', traffic: 'normal' });
    expect(h.room.snapshot()).not.toHaveProperty('traffic');
  });

  it('is nobody else\'s to pick, and only from the list', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(b, { t: 'traffic', traffic: 'packed' });
    expect(h.room.snapshot()?.traffic).toBeUndefined();
    for (const bad of [undefined, null, 1, 'heavy', 'PACKED', true, {}, ['packed']]) {
      a.clear();
      h.send(a, { t: 'traffic', traffic: bad });
      expect(a.messages).toEqual([expect.objectContaining({ t: 'error', code: 'BAD_MESSAGE' })]);
      expect(a.closed).toBeNull();
    }
    expect(h.room.snapshot()?.traffic).toBeUndefined();
  });

  it.each(['cruise', 'race', 'last', 'chase'] as const)('is written into a run of %s when it starts; a pick after that, in the countdown too, is for the next one', (mode) => {
    const h = new Harness(); const socks = [h.join(), h.join()], [a] = socks;
    h.send(a, { t: 'race', race: choiceOf(mode) });
    h.send(a, { t: 'traffic', traffic: 'busy' });
    h.send(socks[1], { t: 'ready', ready: true });
    h.send(a, { t: 'traffic', traffic: 'packed' }); // (in the last moment before the start)
    h.advance(1000);
    h.send(a, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.run).toMatchObject({ runId: 1, traffic: 'packed' });
    h.advance(500);
    h.send(a, { t: 'traffic', traffic: 'calm' });
    expect(h.room.snapshot()).toMatchObject({ traffic: 'calm', run: { traffic: 'packed' } });
    const late = h.join('late');
    expect(late.last('welcome')?.room.run?.traffic).toBe('packed');
    again(h, [...socks, late]);
    expect(h.room.snapshot()?.run).toMatchObject({ runId: 2, traffic: 'calm' });
    h.toRestartable();
    h.send(a, { t: 'traffic', traffic: 'normal' });
    again(h, [...socks, late]);
    expect(h.room.snapshot()?.run?.runId).toBe(3);
    expect(h.room.snapshot()?.run).not.toHaveProperty('traffic');
  });

  it('counts for nothing in Co-pilot, and in a party night again in the round after it', () => {
    const h = new Harness(); const socks = [h.join(), h.join(), h.join(), h.join()], seen: [string, string | undefined][] = [];
    h.send(socks[0], { t: 'race', race: PARTY[0] });
    h.send(socks[0], { t: 'traffic', traffic: 'packed' });
    for (let i = 0; i < 7; i++) {
      h.advance(11_000);
      ready(h, socks);
      const { run } = h.room.snapshot()!;
      seen.push([modeOf(run!.race), run!.traffic]);
      expect(h.room.snapshot()?.traffic).toBe('packed'); // (the room keeps it)
      h.toT0(); h.advance(1500);
      for (const p of h.room.snapshot()!.players) if (h.room.snapshot()!.phase === 'running' && p.status === 'driving') h.send(socks[p.id], { t: 'leaveCar' });
    }
    expect(seen).toEqual([['race', 'packed'], ['last', 'packed'], ['chase', 'packed'], ['copilot', undefined], ['bomb', 'packed'], ['duo', 'packed'], ['race', 'packed']]);
  });

  it('stays with the room when the leader leaves, and the next leader can change it', () => {
    const h = new Harness(); const [a, b] = [h.join(), h.join()];
    h.send(a, { t: 'traffic', traffic: 'light' });
    h.drop(a);
    expect(h.room.snapshot()?.traffic).toBe('light');
    h.advance(61_000); h.send(b, { t: 'ping', t1: 0 }); // (the seat of the first one is given up)
    expect(h.player(1)?.leader).toBe(true);
    h.send(b, { t: 'traffic', traffic: 'busy' });
    ready(h, [b]);
    expect(h.room.snapshot()?.run?.traffic).toBe('busy');
  });

  it('a pick and the way back to normal both survive a room that slept before they were saved, and a run keeps its own', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.advance(SAVE_COALESCE_MS); h.send(a, { t: 'ping', t1: 0 }); // the two are saved
    let saves = h.writes;
    h.send(a, { t: 'traffic', traffic: 'packed' });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.traffic).toBe('packed');
    ready(h, [a, b]); // a start is saved at once
    saves = h.writes;
    h.send(a, { t: 'traffic', traffic: 'normal' });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()).not.toHaveProperty('traffic');
    expect(h.room.snapshot()?.run?.traffic).toBe('packed');
    expect(h.join('late').last('welcome')?.room.run?.traffic).toBe('packed');
  });

  it('a room saved before there was a choice loads with normal traffic, and so does one with something unknown', () => {
    for (const was of [undefined, 'heavy', 7]) {
      const h = new Harness(); const a = h.join(), b = h.join();
      ready(h, [a, b]);
      const old = h.stored as unknown as { traffic?: unknown; run: { traffic?: unknown } };
      if (was === undefined) { delete old.traffic; expect(old.run).not.toHaveProperty('traffic'); } else old.traffic = old.run.traffic = was;
      h.hibernate([]);
      expect(h.room.snapshot()?.run?.runId).toBe(1);
      expect(h.room.snapshot()).not.toHaveProperty('traffic');
      expect(h.room.snapshot()?.run).not.toHaveProperty('traffic');
    }
  });

  it('a page takes the five levels and nothing else', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    ready(h, [a, b]);
    const room = h.room.snapshot()!;
    const page = (over: object, run: object = {}) => {
      const msg = parseServerMessage(JSON.stringify({ t: 'room', room: { ...room, run: { ...room.run, ...run }, ...over } }));
      return msg?.t === 'room' ? msg.room : null;
    };
    for (const level of TRAFFIC_LEVELS) expect(page({ traffic: level }, { traffic: level })).toMatchObject({ traffic: level, run: { traffic: level } });
    expect(page({})).not.toBeNull();
    for (const bad of [1, 'heavy', null, {}, true]) {
      expect(page({ traffic: bad })).toBeNull();
      expect(page({}, { traffic: bad })).toBeNull();
    }
  });
});
