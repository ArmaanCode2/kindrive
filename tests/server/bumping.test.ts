// Bumping in the room: the leader's choice, what a run keeps of it, and that it lasts.
import { describe, expect, it } from 'vitest';
import { SAVE_COALESCE_MS } from '../../server/room';
import { parseServerMessage } from '../../src/net/validate';
import { Harness } from './harness';

describe('bumping', () => {
  it('is off until the leader turns it on; everyone is told; the same choice again is free', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    expect(h.room.snapshot()).not.toHaveProperty('bumping'); // (off: the message is what it was)
    h.send(a, { t: 'bumping', bumping: true });
    expect(b.last('room')?.room.bumping).toBe(true);
    b.clear();
    const before = h.attachments;
    h.send(a, { t: 'bumping', bumping: true });
    expect(b.sent).toHaveLength(0);
    expect(h.attachments).toBe(before);
    h.send(a, { t: 'bumping', bumping: false });
    expect(h.room.snapshot()).not.toHaveProperty('bumping');
  });

  it('is nobody else\'s to pick, and only yes or no', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(b, { t: 'bumping', bumping: true });
    expect(h.room.snapshot()?.bumping).toBeUndefined();
    for (const bad of [undefined, null, 1, 'true', {}, []]) {
      a.clear();
      h.send(a, { t: 'bumping', bumping: bad });
      expect(a.messages).toEqual([expect.objectContaining({ t: 'error', code: 'BAD_MESSAGE' })]);
      expect(a.closed).toBeNull();
    }
    expect(h.room.snapshot()?.bumping).toBeUndefined();
  });

  it('is written into a run when it starts, in a race too; a pick during the run is for the next one', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(a, { t: 'race', race: { km: 5, strict: false } });
    h.send(a, { t: 'bumping', bumping: true });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    expect(h.room.snapshot()?.run).toMatchObject({ runId: 1, bumping: true, race: { km: 5, strict: false } });
    h.toRestartable();
    h.send(a, { t: 'bumping', bumping: false });
    expect(h.room.snapshot()?.run?.bumping).toBe(true);
    expect(h.room.snapshot()?.bumping).toBeUndefined();
    for (const s of [a, b]) h.send(s, { t: 'restart', press: true });
    expect(h.room.snapshot()?.run?.runId).toBe(2);
    expect(h.room.snapshot()?.run).not.toHaveProperty('bumping');
  });

  it('stays for the next run, and with the room when the leader leaves', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(a, { t: 'bumping', bumping: true });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    h.toRestartable();
    for (const s of [a, b]) h.send(s, { t: 'leaveCar' }); // the run is over
    expect(h.room.snapshot()).toMatchObject({ phase: 'lobby', bumping: true });
    h.drop(a);
    expect(h.room.snapshot()?.bumping).toBe(true);
  });

  it('on and off again both survive a room that slept before they were saved, and a run keeps its own', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.advance(SAVE_COALESCE_MS); h.send(a, { t: 'ping', t1: 0 }); // the two are saved
    let saves = h.writes;
    h.send(a, { t: 'bumping', bumping: true });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.bumping).toBe(true);
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true }); // a start is saved at once
    saves = h.writes;
    h.send(a, { t: 'bumping', bumping: false });
    expect(h.writes).toBe(saves);
    h.hibernate([a, b]);
    expect(h.room.snapshot()?.bumping).toBeUndefined();
    expect(h.room.snapshot()?.run?.bumping).toBe(true);
  });

  it('a room saved before there was bumping loads with it off', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    const old = h.stored as unknown as { bumping?: unknown };
    delete old.bumping;
    h.hibernate([]);
    expect(h.stored).toBeDefined();
    expect(h.room.snapshot()).not.toHaveProperty('bumping');
    expect(h.room.snapshot()?.run).not.toHaveProperty('bumping');
  });

  it('a page takes it as yes or no and nothing else', () => {
    const h = new Harness(); const a = h.join(), b = h.join();
    h.send(a, { t: 'bumping', bumping: true });
    for (const s of [a, b]) h.send(s, { t: 'ready', ready: true });
    const room = h.room.snapshot()!;
    const page = (over: object, run: object = {}) => {
      const msg = parseServerMessage(JSON.stringify({ t: 'room', room: { ...room, run: { ...room.run, ...run }, ...over } }));
      return msg?.t === 'room' ? msg.room : null;
    };
    expect(page({})).toMatchObject({ bumping: true, run: { bumping: true } });
    expect(page({ bumping: false })?.bumping).toBeUndefined();
    for (const bad of [1, 'yes', null, {}]) {
      expect(page({ bumping: bad })).toBeNull();
      expect(page({}, { bumping: bad })).toBeNull();
    }
  });
});
