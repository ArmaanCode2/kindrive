// How long the browser keeps what the game saved: as long as chosen, from the last time the game was open; and nobody who has not chosen loses anything.
import { describe, expect, it } from 'vitest';
import { BEST_KEY, BestDrive } from '../../src/game/best';
import { DEFAULT_KEEP, KEEP_KEY, Keeper, KEEPS, type KeepStorage } from '../../src/game/keep';
import { SETTINGS_KEY, SettingsStore } from '../../src/game/settings';
import { loadNickname, saveNickname } from '../../src/ui/identity';

const DAY = 24 * 3600 * 1000, START = Date.UTC(2026, 11, 26);

class Memory implements KeepStorage {
  readonly data = new Map<string, string>();
  get length(): number { return this.data.size; }
  key(i: number): string | null { return [...this.data.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.data.get(k) ?? null; }
  setItem(k: string, v: string): void { this.data.set(k, v); }
  removeItem(k: string): void { this.data.delete(k); }
}

/** Somebody who has played: settings, a name, a best drive; and something in the same storage that is not ours. */
function player(): { storage: Memory; at: (t: number) => Keeper } {
  const storage = new Memory();
  new SettingsStore(storage).update({ display: { units: 'mph' } });
  saveNickname(storage, 'Ann');
  new BestDrive(storage).finish(4000, 120);
  storage.setItem('kindrive.graphicsCheck', '{}');
  storage.setItem('somebody.else', 'stays');
  return { storage, at: (t) => new Keeper(storage, () => t) };
}
const left = (s: Memory): string[] => [...s.data.keys()].filter((k) => k.startsWith('kindrive.'));

describe('how long the browser keeps what is saved', () => {
  it('offers a day to a month and never, and a week to begin with', () => {
    expect(KEEPS.map((k) => k.label)).toEqual(['1 day', '3 days', '1 week', '2 weeks', '1 month', 'Never']);
    expect(KEEPS.find((k) => k.id === DEFAULT_KEEP)?.days).toBe(7);
  });

  it('asks everybody who has not chosen, old players too, and deletes nothing of theirs meanwhile', () => {
    const { storage, at } = player(), before = left(storage).length;
    expect(at(START).asks).toBe(true);
    expect(at(START + 900 * DAY).forgetOld()).toBe(false);
    expect(left(storage)).toHaveLength(before);
    expect(at(START).asks).toBe(true); // (opening the game is no answer)
    at(START).choose('2w');
    expect(at(START).asks).toBe(false);
    expect(at(START).choice).toBe('2w');
    expect(new Keeper(new Memory()).asks).toBe(true);
  });

  it.each(KEEPS.filter((k) => k.days > 0))('$label: still there on the last day, gone after it, with everything of ours and nothing else', ({ id, days }) => {
    const { storage, at } = player();
    at(START).choose(id);
    expect(at(START + days * DAY).forgetOld()).toBe(false);
    expect(loadNickname(storage)).toBe('Ann');
    expect(at(START + 2 * days * DAY).forgetOld()).toBe(false); // (that visit counted)
    expect(at(START + 3 * days * DAY + 1).forgetOld()).toBe(true);
    expect(left(storage)).toEqual([]);
    expect(storage.getItem('somebody.else')).toBe('stays');
    expect(new SettingsStore(storage).get().display.units).toBe('kmh');
    expect(at(START + 3 * days * DAY + 2).asks).toBe(true); // asked again, as at the first visit
  });

  it('never: still there after ten years', () => {
    const { storage, at } = player();
    at(START).choose('never');
    expect(at(START + 3650 * DAY).forgetOld()).toBe(false);
    expect(storage.getItem(SETTINGS_KEY)).not.toBeNull();
    expect(storage.getItem(BEST_KEY)).not.toBeNull();
  });

  it('counts from the last time the game was open, also when it stayed open', () => {
    const { storage, at } = player();
    at(START).choose('1d');
    at(START + 0.9 * DAY).stillHere();
    expect(at(START + 1.8 * DAY).forgetOld()).toBe(false);
    expect(loadNickname(storage)).toBe('Ann');
  });

  it('a clock that was set back deletes nothing', () => {
    const { storage, at } = player();
    at(START).choose('1d');
    expect(at(START - 400 * DAY).forgetOld()).toBe(false);
    expect(loadNickname(storage)).toBe('Ann');
    expect(at(START - 400 * DAY + 2 * DAY).forgetOld()).toBe(true); // (it counts from there)
  });

  it('follows a change made in another tab, and does not bring back what that one deleted', () => {
    const { storage, at } = player(), here = at(START), there = at(START);
    here.choose('1d');
    there.choose('never');
    here.stillHere();
    expect(here.choice).toBe('never');
    storage.data.clear();
    here.stillHere();
    expect(storage.getItem(KEEP_KEY)).toBeNull();
  });

  it('takes a broken entry for none, and a blocked storage for nothing to ask', () => {
    const { storage, at } = player();
    for (const bad of ['{', 'null', '7', '{"keep":"1y","seen":1}', '{"keep":"1d"}', '{"keep":"1d","seen":"x"}']) {
      storage.setItem(KEEP_KEY, bad);
      expect(at(START).forgetOld(), bad).toBe(false);
      expect(at(START).asks, bad).toBe(true);
    }
    expect(loadNickname(storage)).toBe('Ann');
    const none = new Keeper(null);
    expect(none.forgetOld()).toBe(false);
    none.choose('1d'); none.stillHere();
    expect(none.asks).toBe(false);
    const broken = new Keeper({ length: 1, key: () => 'kindrive.x', getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('blocked'); } });
    expect(broken.forgetOld()).toBe(false);
    expect(() => { broken.choose('1w'); broken.stillHere(); }).not.toThrow();
  });
});
