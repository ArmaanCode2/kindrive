// applyGraphicsSettings / applyControlSettings: settings -> game calls, against a fake game.
import { describe, expect, it } from 'vitest';
import {
  applyControlSettings, applyGraphicsSettings, nextTierChoice, type GraphicsGame, type TierSource,
} from '../../src/game/settingsApply';
import { SETTINGS_KEY, SettingsStore, type PictureChoices, type SettingsStorage, type ViewDistance } from '../../src/game/settings';
import type { TierName } from '../../src/render/quality';

function memory(init: Record<string, string> = {}): SettingsStorage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
}

class FakeGame implements GraphicsGame {
  tier: { name: TierName };
  tierSource: TierSource;
  calls: string[] = [];
  constructor(name: TierName = 'mid', source: TierSource = 'auto') {
    this.tier = { name };
    this.tierSource = source;
  }
  applyTier(name: TierName, source: TierSource): void {
    this.tier = { name };
    this.tierSource = source;
    this.calls.push(`tier ${name} ${source}`);
  }
  setShadows(on: boolean): void { this.calls.push(`shadows ${on}`); }
  setViewDistance(v: ViewDistance): void { this.calls.push(`view ${v}`); }
  setRenderScaleCap(cap: number): void { this.calls.push(`scale ${cap}`); }
  setPictureOptions(o: Readonly<PictureChoices>): void { this.calls.push(`picture ${[o.reflections, o.glow, o.smoothEdges].map((v) => (v ? 1 : 0)).join('')} ${o.weather}`); }
  setFpsCap(fps: number): void { this.calls.push(`fps ${fps}`); }
  /** The governor stepping down on its own (Game.frame calls applyTier directly; no store involved). */
  governorStepDown(name: TierName): void {
    this.tier = { name };
  }
  take(): string[] {
    const c = this.calls;
    this.calls = [];
    return c;
  }
}

const PLAIN = 'picture 111 full';
const ALL_DEFAULT_SETTERS = ['shadows true', 'view normal', PLAIN, 'scale 1', 'fps 0'];

describe('nextTierChoice (F4)', () => {
  it('cycles Auto -> Low -> Mid -> High -> Auto', () => {
    expect(nextTierChoice('auto')).toBe('low');
    expect(nextTierChoice('low')).toBe('mid');
    expect(nextTierChoice('mid')).toBe('high');
    expect(nextTierChoice('high')).toBe('auto');
  });
});

describe('applyGraphicsSettings', () => {
  it('applies the saved settings once at start, without re-applying the tier the game already has', () => {
    const game = new FakeGame('mid', 'auto');
    applyGraphicsSettings(game, new SettingsStore(memory()));
    expect(game.take()).toEqual(ALL_DEFAULT_SETTERS);

    const saved = memory({ [SETTINGS_KEY]: JSON.stringify({ graphics: { tier: 'low', shadows: false, fpsCap: 30 } }) });
    const g2 = new FakeGame('mid', 'auto');
    applyGraphicsSettings(g2, new SettingsStore(saved));
    expect(g2.take()).toEqual(['tier low manual', 'shadows false', 'view normal', PLAIN, 'scale 1', 'fps 30']);
  });

  it('calls only the setter whose value changed, and nothing for other sections', () => {
    const game = new FakeGame();
    const store = new SettingsStore(memory());
    applyGraphicsSettings(game, store);
    game.take();
    store.update({ graphics: { shadows: false } });
    expect(game.take()).toEqual(['shadows false']);
    store.update({ graphics: { viewDistance: 'far' } });
    store.update({ graphics: { renderScaleCap: 0.75 } });
    store.update({ graphics: { fpsCap: 60 } });
    expect(game.take()).toEqual(['view far', 'scale 0.75', 'fps 60']);
    store.update({ graphics: { glow: false } });
    store.update({ graphics: { weather: 'less', reflections: false } });
    expect(game.take()).toEqual(['picture 101 full', 'picture 001 less']);
    store.update({ camera: { fovOffset: 8 } });
    store.update({ audio: { master: 0.3 } });
    store.update({ graphics: { fpsCap: 60 } }); // same value again
    expect(game.take()).toEqual([]);
  });

  it('a tier change applies the tier once, then re-issues every option (applyTier may reset them)', () => {
    const game = new FakeGame('mid', 'auto');
    const store = new SettingsStore(memory());
    applyGraphicsSettings(game, store);
    store.update({ graphics: { shadows: false } });
    game.take();
    store.update({ graphics: { tier: 'high' } });
    expect(game.take()).toEqual(['tier high manual', 'shadows false', 'view normal', PLAIN, 'scale 1', 'fps 0']);
  });

  it('auto means the benchmark choice once it is known', () => {
    const game = new FakeGame('mid', 'auto'); // started on the GPU-name hint
    const store = new SettingsStore(memory());
    const link = applyGraphicsSettings(game, store, { autoTier: 'mid' });
    game.take();
    link.setAutoTier('high');
    expect(game.take()).toEqual(['tier high auto', ...ALL_DEFAULT_SETTERS]);
    store.update({ graphics: { tier: 'low' } });
    store.update({ graphics: { tier: 'auto' } });
    expect(game.take()).toEqual(['tier low manual', ...ALL_DEFAULT_SETTERS, 'tier high auto', ...ALL_DEFAULT_SETTERS]);
  });

  it('a benchmark result does not override a manual choice, but is used when going back to auto', () => {
    const game = new FakeGame('low', 'manual');
    const store = new SettingsStore(memory({ [SETTINGS_KEY]: JSON.stringify({ graphics: { tier: 'low' } }) }));
    const link = applyGraphicsSettings(game, store, { autoTier: 'mid' });
    game.take();
    link.setAutoTier('high');
    expect(game.take()).toEqual([]);
    store.update({ graphics: { tier: 'auto' } });
    expect(game.take()[0]).toBe('tier high auto');
  });

  it('never undoes the governor stepping down, and remembers that step when leaving auto', () => {
    const game = new FakeGame('high', 'auto');
    const store = new SettingsStore(memory());
    applyGraphicsSettings(game, store, { autoTier: 'high' });
    game.take();
    game.governorStepDown('mid');
    store.update({ camera: { fovOffset: 4 } });
    store.update({ graphics: { shadows: false } });
    expect(game.take()).toEqual(['shadows false']);
    store.update({ graphics: { tier: 'low' } });
    store.update({ graphics: { tier: 'auto' } });
    expect(game.take().filter((c) => c.startsWith('tier'))).toEqual(['tier low manual', 'tier mid auto']);
  });

  it('F4 goes through the store: saved, applied exactly once per press', () => {
    const game = new FakeGame('mid', 'auto');
    const storage = memory();
    const store = new SettingsStore(storage);
    const link = applyGraphicsSettings(game, store, { autoTier: 'mid' });
    game.take();
    const tiers: string[] = [];
    for (let i = 0; i < 4; i++) {
      link.cycleTier();
      tiers.push(store.get().graphics.tier);
      expect(game.calls.filter((c) => c.startsWith('tier'))).toHaveLength(1);
      game.take();
    }
    expect(tiers).toEqual(['low', 'mid', 'high', 'auto']);
    expect(JSON.parse(storage.data[SETTINGS_KEY]).graphics.tier).toBe('auto');
    expect(game.tier.name).toBe('mid');
    expect(game.tierSource).toBe('auto');
  });

  it('a tier forced in the URL applies for this visit only, until the player picks a tier', () => {
    const game = new FakeGame('mid', 'auto');
    const storage = memory();
    const store = new SettingsStore(storage);
    const link = applyGraphicsSettings(game, store, { autoTier: 'mid', sessionTier: 'low' });
    expect(game.take()[0]).toBe('tier low manual');
    expect(storage.data[SETTINGS_KEY]).toBeUndefined(); // nothing saved
    store.update({ graphics: { shadows: false } });
    expect(game.take()).toEqual(['shadows false']); // still Low
    link.cycleTier(); // F4 continues from the forced Low
    expect(store.get().graphics.tier).toBe('mid');
    expect(game.take()[0]).toBe('tier mid manual');

    const g2 = new FakeGame('mid', 'auto');
    const s2 = new SettingsStore(memory());
    applyGraphicsSettings(g2, s2, { sessionTier: 'high' });
    g2.take();
    s2.update({ graphics: { tier: 'low' } }); // a choice in the dialog ends the forced tier
    expect(g2.take()[0]).toBe('tier low manual');
  });

  it('stops after dispose', () => {
    const game = new FakeGame();
    const store = new SettingsStore(memory());
    const link = applyGraphicsSettings(game, store);
    game.take();
    link.dispose();
    store.update({ graphics: { shadows: false, tier: 'high' } });
    expect(game.take()).toEqual([]);
  });
});

describe('applyControlSettings', () => {
  it('passes steering sensitivity and the dead zone to the input at start and on change only', () => {
    const seen: string[] = [];
    const store = new SettingsStore(memory());
    const off = applyControlSettings({ setControls: (c) => seen.push(`${c.steeringSensitivity}/${c.gamepadDeadzone}`) }, store);
    store.update({ controls: { steeringSensitivity: 1.25 } });
    store.update({ display: { units: 'mph' } });
    store.update({ controls: { gamepadDeadzone: 0.2 } });
    off();
    store.update({ controls: { gamepadDeadzone: 0.05 } });
    expect(seen).toEqual(['1/0.12', '1.25/0.12', '1.25/0.2']);
  });
});
