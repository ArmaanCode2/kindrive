// Two tabs: a change saved in one tab is picked up by the other (window 'storage' event), so the other
// tab's next change does not write its stale copy over it.
import { describe, expect, it } from 'vitest';
import { SETTINGS_KEY, SettingsStore, type SettingsStorage } from '../../src/game/settings';
import { followOtherTabs } from '../../src/ui/settings/sync';

function sharedStorage(): SettingsStorage & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
}

/** What the browser does in the other tab after a setItem: a 'storage' event with key and new value. */
function storageEvent(target: EventTarget, key: string | null, newValue: string | null): void {
  const e = new Event('storage');
  Object.assign(e, { key, newValue });
  target.dispatchEvent(e);
}

describe('followOtherTabs', () => {
  it('takes another tab\'s saved change, tells subscribers, and keeps it when this tab changes something else', () => {
    const storage = sharedStorage();
    const tabA = new SettingsStore(storage);
    const tabB = new SettingsStore(storage);
    const windowA = new EventTarget();
    followOtherTabs(tabA, windowA);
    const seenA: string[] = [];
    tabA.subscribe((s) => seenA.push(s.display.units));

    tabB.update({ display: { units: 'mph' } });
    storageEvent(windowA, SETTINGS_KEY, storage.data[SETTINGS_KEY]);
    expect(tabA.get().display.units).toBe('mph');
    expect(seenA).toEqual(['mph']);

    tabA.update({ camera: { fovOffset: 6 } }); // used to write A's stale 'kmh' back over B's change
    const saved = JSON.parse(storage.data[SETTINGS_KEY]);
    expect(saved.display.units).toBe('mph');
    expect(saved.camera.fovOffset).toBe(6);
  });

  it('writes the same text back, so the other tab gets no event (no ping-pong)', () => {
    const storage = sharedStorage();
    const tabA = new SettingsStore(storage);
    const tabB = new SettingsStore(storage);
    const windowA = new EventTarget();
    followOtherTabs(tabA, windowA);
    tabB.update({ graphics: { shadows: false } });
    const written = storage.data[SETTINGS_KEY];
    storageEvent(windowA, SETTINGS_KEY, written);
    expect(storage.data[SETTINGS_KEY]).toBe(written);
  });

  it('ignores other keys, removed or cleared storage, broken JSON and values it already has', () => {
    const storage = sharedStorage();
    const tab = new SettingsStore(storage);
    const win = new EventTarget();
    const stop = followOtherTabs(tab, win);
    let notified = 0;
    tab.subscribe(() => notified++);
    storageEvent(win, 'kindrive.nickname', '"Ann"');
    storageEvent(win, null, null); // localStorage.clear() elsewhere
    storageEvent(win, SETTINGS_KEY, null); // removed
    storageEvent(win, SETTINGS_KEY, '{broken');
    storageEvent(win, SETTINGS_KEY, JSON.stringify(tab.get())); // same as ours
    expect(notified).toBe(0);
    // Hostile or old values are validated like a load.
    storageEvent(win, SETTINGS_KEY, JSON.stringify({ camera: { fovOffset: 999 }, graphics: { tier: 'ultra' } }));
    expect(tab.get().camera.fovOffset).toBe(15);
    expect(tab.get().graphics.tier).toBe('auto');
    expect(notified).toBe(1);
    stop();
    storageEvent(win, SETTINGS_KEY, JSON.stringify({ display: { units: 'mph' } }));
    expect(tab.get().display.units).toBe('kmh');
  });
});
