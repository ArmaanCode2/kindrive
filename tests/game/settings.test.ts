import { CHARACTERS_ON } from '../../src/game/characters';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, LEGACY_TIER_KEY, SETTINGS_KEY, sanitizeSettings, SettingsStore, type SettingsStorage,
} from '../../src/game/settings';

function memory(init: Record<string, string> = {}): SettingsStorage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
}

describe('settings', () => {
  it('defaults when nothing is saved, and when the saved JSON is broken or hostile', () => {
    expect(new SettingsStore(memory()).get()).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(memory({ [SETTINGS_KEY]: '{not json' })).get()).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(memory({ [SETTINGS_KEY]: '"__proto__"' })).get()).toEqual(DEFAULT_SETTINGS);
    expect(new SettingsStore(null).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numbers, rejects unknown choices and keeps valid fields', () => {
    const s = sanitizeSettings({
      graphics: { tier: 'ultra', renderScaleCap: 9, shadows: 'yes', fpsCap: 144, viewDistance: 'far' },
      controls: { steeringSensitivity: -3, gamepadDeadzone: NaN, invertLook: true },
      camera: { defaultView: 'cockpit', fovOffset: 99, movement: 7, mouseSensitivity: 0 },
      audio: { master: 2, engine: -1 },
    });
    expect(s.graphics).toEqual({ tier: 'auto', renderScaleCap: 1, shadows: true, viewDistance: 'far', fpsCap: 0, reflections: true, glow: true, smoothEdges: true, weather: 'full' });
    expect(s.controls).toEqual({ steeringSensitivity: 0.5, gamepadDeadzone: 0.12, gamepadRumble: true, invertLook: true });
    expect(s.camera).toEqual({ defaultView: 'cockpit', fovOffset: 15, speedBlur: true, movement: 1, mouseSensitivity: 0.25 });
    expect(sanitizeSettings({ camera: { defaultView: 'trackside', movement: -1 } }).camera).toMatchObject({ defaultView: 'chase', movement: 0 }); // (that one is for watching only)
    expect(sanitizeSettings({ camera: { movement: '0' } }).camera.movement).toBe(1);
    expect(s.audio.master).toBe(1);
    expect(s.audio.engine).toBe(0);
  });

  it('saves every change, survives a reload and notifies subscribers', () => {
    const store = memory();
    const a = new SettingsStore(store);
    const seen: number[] = [];
    const off = a.subscribe((s) => seen.push(s.camera.fovOffset));
    a.update({ camera: { fovOffset: 5 } });
    a.update({ display: { units: 'mph' } });
    off();
    a.update({ camera: { fovOffset: 7 } });
    expect(seen).toEqual([5, 5]);
    const b = new SettingsStore(store);
    expect(b.get().camera.fovOffset).toBe(7);
    expect(b.get().display.units).toBe('mph');
    b.reset();
    expect(new SettingsStore(store).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('how much traffic: normal to begin with, one of the five, and any other setting leaves it alone', () => {
    const store = memory(), a = new SettingsStore(store);
    expect(a.get().traffic).toBe('normal');
    a.update({ traffic: 'packed' });
    a.update({ display: { units: 'mph' } });
    a.update({ sky: { weather: 'fog' } });
    expect(a.get()).toMatchObject({ traffic: 'packed', sky: { weather: 'fog', time: 'random' } });
    expect(new SettingsStore(store).get().traffic).toBe('packed');
    for (const bad of ['heavy', 3, null, {}]) expect(sanitizeSettings({ traffic: bad }).traffic).toBe('normal');
    a.reset();
    expect(a.get().traffic).toBe('normal');
  });

  it('migrates the old F4 tier choice once', () => {
    expect(new SettingsStore(memory({ [LEGACY_TIER_KEY]: 'low' })).get().graphics.tier).toBe('low');
    expect(new SettingsStore(memory({ [LEGACY_TIER_KEY]: 'garbage' })).get().graphics.tier).toBe('auto');
  });

  it('keeps working when storage throws', () => {
    const broken: SettingsStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    const s = new SettingsStore(broken);
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    s.update({ display: { showHud: false } });
    expect(s.get().display.showHud).toBe(false);
  });
});

describe('driving settings (P6)', () => {
  it('a new player, or one with settings from before, drives the BRZ with every aid on and an automatic', () => {
    const old = JSON.stringify({ controls: { steeringSensitivity: 1.2 } });
    const store = new SettingsStore({ getItem: (k) => (k === SETTINGS_KEY ? old : null), setItem: () => {} });
    expect(store.get().driving).toEqual({ car: 'brz', garage: { hatchback: 'swift', heavy: 'fortuner', sports: 'brz' }, look: 'driver', gearbox: 'auto', abs: true, traction: true, stability: true, steering: true });
    expect(store.get().controls.steeringSensitivity).toBe(1.2);
  });

  it('the top of the steering slider is still there after a reload, and nothing above it', () => {
    const data = new Map<string, string>(), storage: SettingsStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
    new SettingsStore(storage).update({ controls: { steeringSensitivity: 2 } });
    expect(new SettingsStore(storage).get().controls.steeringSensitivity).toBe(2);
    expect(sanitizeSettings({ controls: { steeringSensitivity: 7 } }).controls.steeringSensitivity).toBe(2);
  });

  it('a choice from before the new cars still counts, and each kind of car remembers the one picked last', () => {
    expect(sanitizeSettings({ driving: { car: 'sedan' } }).driving.car).toBe('fortuner');
    const store = new SettingsStore({ getItem: () => null, setItem: () => {} });
    store.update({ driving: { car: 'porsche' } }); store.update({ driving: { car: 'swift' } });
    expect(store.get().driving.garage).toEqual({ hatchback: 'swift', heavy: 'fortuner', sports: 'porsche' });
    expect(sanitizeSettings({ driving: { garage: { sports: 'swift', heavy: 7 } } }).driving.garage).toEqual({ hatchback: 'swift', heavy: 'fortuner', sports: 'brz' });
  });

  it.runIf(CHARACTERS_ON)('remembers who drives; somebody unknown is the driver', () => {
    const store = new SettingsStore({ getItem: () => null, setItem: () => {} }); store.update({ driving: { look: 'jett' } });
    expect(store.get().driving.look).toBe('jett'); expect(store.get().driving.car).toBe('brz');
    expect(sanitizeSettings({ driving: { look: 'omen' } }).driving.look).toBe('driver');
  });

  it('nonsense in the saved settings falls back', () => {
    const s = sanitizeSettings({ driving: { car: '__proto__', gearbox: 3, abs: 'no', traction: false } });
    expect(s.driving).toEqual({ car: 'brz', garage: { hatchback: 'swift', heavy: 'fortuner', sports: 'brz' }, look: 'driver', gearbox: 'auto', abs: true, traction: false, stability: true, steering: true });
  });
});
