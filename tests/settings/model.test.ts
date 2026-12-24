// The settings dialog's model: every setting has one control, and every control maps to the store
// exactly (ranges, steps, choices), so what the dialog shows is what the game applies.
import { CHARACTERS_ON } from '../../src/game/characters';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SettingsStore, type GameSettings } from '../../src/game/settings';
import { CREDITS,
  formatSlider, gearPath, SECTIONS, sliderToValue, sliderValueText, valueToSlider,
  type ChoiceSpec, type ControlSpec, type SliderSpec, type ToggleSpec,
} from '../../src/ui/settings/model';

const controls: ControlSpec[] = SECTIONS.flatMap((s) => [...s.controls]);
const sliders = controls.filter((c): c is SliderSpec => c.kind === 'slider');
const choices = controls.filter((c): c is ChoiceSpec => c.kind === 'choice');
const toggles = controls.filter((c): c is ToggleSpec => c.kind === 'toggle');
const fresh = () => new SettingsStore(null);

describe('settings dialog model', () => {
  it('has the six sections, and every volume can be set', () => {
    expect(SECTIONS.map((s) => s.title)).toEqual(['Graphics', 'Driving', 'Controls', 'Camera', 'Display', 'Audio']);
    const audio = SECTIONS.find((s) => s.id === 'audio')!;
    expect(audio.controls.map((c) => c.id)).toEqual(['audio-master', 'audio-effects', 'audio-engine', 'audio-ui']);
    expect(audio.note).toBeUndefined();
    expect(sliders.filter((s) => s.disabled)).toEqual([]);
  });

  it('has exactly one control for every setting', () => {
    const covered: string[] = [];
    for (const c of controls) {
      const patch = c.kind === 'slider' ? c.patch(0) : c.kind === 'choice' ? c.patch(c.options[0].value) : c.kind === 'toggle' ? c.patch(true) : c.kind === 'car' ? { driving: { car: 'brz', garage: {} } } : c.kind === 'look' ? { driving: { look: 'driver' } } : null; // (the car buttons set both)
      if (!patch) continue;
      for (const [section, fields] of Object.entries(patch)) for (const key of Object.keys(fields!)) covered.push(`${section}.${key}`);
    }
    // Weather, time of day and traffic are picked in the start menu (ui/skyPicker.ts), next to the button that starts a solo drive.
    const all = Object.entries(DEFAULT_SETTINGS).filter(([section]) => section !== 'sky' && section !== 'traffic').flatMap(([section, fields]) => Object.keys(fields).map((k) => `${section}.${k}`)).filter((k) => CHARACTERS_ON || k !== 'driving.look');
    expect(covered.sort()).toEqual(all.sort());
  });

  it('gives every control a unique id', () => {
    const ids = controls.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('slider ranges are exactly the store\'s limits', () => {
    for (const s of sliders) {
      const store = fresh();
      store.update(s.patch(sliderToValue(s, s.min - s.step)));
      expect(valueToSlider(s, s.get(store.get())), `${s.id} min`).toBe(s.min);
      store.update(s.patch(sliderToValue(s, s.max + s.step)));
      expect(valueToSlider(s, s.get(store.get())), `${s.id} max`).toBe(s.max);
    }
  });

  it('every slider position round-trips through the store without drift, and the default sits on a step', () => {
    for (const s of sliders) {
      const def = valueToSlider(s, s.get(DEFAULT_SETTINGS));
      expect((def - s.min) % s.step, `${s.id} default on a step`).toBe(0);
      expect(sliderToValue(s, def), `${s.id} default exact`).toBe(s.get(DEFAULT_SETTINGS));
      for (let u = s.min; u <= s.max; u += s.step) {
        const store = fresh();
        store.update(s.patch(sliderToValue(s, u)));
        expect(valueToSlider(s, s.get(store.get()))).toBe(u);
      }
    }
  });

  it('every choice is accepted by the store, and each default is one of the choices', () => {
    for (const c of choices) {
      expect(c.options.map((o) => o.value)).toContain(c.get(DEFAULT_SETTINGS));
      for (const o of c.options) {
        const store = fresh();
        store.update(c.patch(o.value));
        expect(c.get(store.get()), `${c.id}=${o.value}`).toBe(o.value);
      }
    }
  });

  it('every toggle round-trips both ways', () => {
    for (const t of toggles) {
      const store = fresh();
      store.update(t.patch(!t.get(DEFAULT_SETTINGS)));
      expect(t.get(store.get())).toBe(!t.get(DEFAULT_SETTINGS));
      store.update(t.patch(t.get(DEFAULT_SETTINGS)));
      expect(store.get()).toEqual(DEFAULT_SETTINGS satisfies GameSettings);
    }
  });

  it('formats slider values for the eye and for screen readers', () => {
    const scale = sliders.find((s) => s.id === 'render-scale')!;
    const fov = sliders.find((s) => s.id === 'fov')!;
    expect(formatSlider(scale, 85)).toBe('85%');
    expect(sliderValueText(scale, 85)).toBe('85 percent');
    expect(formatSlider(fov, 5)).toBe('+5°');
    expect(formatSlider(fov, -7)).toBe('−7°');
    expect(formatSlider(fov, 0)).toBe('0°');
    expect(sliderValueText(fov, -7)).toBe('minus 7 degrees');
    expect(sliderValueText(fov, 5)).toBe('plus 5 degrees');
  });

  it('draws a closed gear outline with no NaN', () => {
    const d = gearPath();
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d).not.toContain('NaN');
    expect(d.match(/A/g)).toHaveLength(8);
  });
});

describe('credits', () => {
  it('name every maker whose car model the game uses, with the licence and that it was changed', () => {
    const text = CREDITS.map((c) => (typeof c === 'string' ? c : c.text)).join('');
    for (const name of ['David_Holiday', 'Dave Love', 'Ddiaz Design', 'Unity Fan', 'gbarzu', 'ollitei', 'CC BY 4.0', 'CC BY-NC-SA 4.0', 'changed for this game', 'Riot Games has nothing to do with them']) expect(text).toContain(name);
    for (const c of CREDITS) if (typeof c !== 'string') expect(c.href).toMatch(/^https:\/\/(sketchfab\.com|github\.com\/(KhronosGroup|benhoepner)|creativecommons\.org|openfontlicense\.org)(\/|$)/);
  });
});
