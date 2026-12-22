// "Weather" and "Time of day" (P7): two selects, in the start menu (solo, saved in the settings) and in the lobby
// (the room's leader picks, everyone else sees what was picked). Built once; only values and state change.
import { DAY_TIMES, WEATHERS, type DayTime, type SkyChoice, type Weather } from '../world/conditions';
import { el, isolateKeys } from './dom';

const WEATHER_NAMES: Record<Weather | 'random', string> = {
  random: 'Random, changing', clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', fog: 'Fog',
};
const TIME_NAMES: Record<DayTime | 'random', string> = { random: 'Random, moving on', morning: 'Morning', day: 'Midday', evening: 'Sunset', night: 'Night' };

export interface SkyPicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `editable` false: somebody else's (the leader's). */
  show(sky: Readonly<SkyChoice>, editable: boolean): void;
}

export function skyPicker(onPick: (sky: SkyChoice) => void): SkyPicker {
  const root = el('div', 'sky-picker');
  const make = <T extends string>(name: string, act: string, values: readonly T[], names: Record<T, string>) => {
    const label = el('label', 'field');
    const select = el('select', 'input');
    select.dataset.act = act;
    for (const v of values) {
      const o = el('option', '', names[v]);
      o.value = v;
      select.append(o);
    }
    isolateKeys(select); // arrow keys and letters pick an entry, they do not steer
    label.append(el('span', 'field-label', name), select);
    root.append(label);
    return select;
  };
  const weather = make<Weather | 'random'>('Weather', 'sky-weather', ['random', ...WEATHERS], WEATHER_NAMES);
  const time = make<DayTime | 'random'>('Time of day', 'sky-time', ['random', ...DAY_TIMES], TIME_NAMES);
  const pick = () => onPick({ weather: weather.value as SkyChoice['weather'], time: time.value as SkyChoice['time'] });
  weather.addEventListener('change', pick);
  time.addEventListener('change', pick);
  return {
    root,
    show(sky, editable) {
      for (const [s, v] of [[weather, sky.weather], [time, sky.time]] as const) {
        if (s.value !== v) s.value = v;
        if (s.disabled === editable) s.disabled = !editable;
        const title = editable ? '' : 'The room leader picks this';
        if (s.title !== title) s.title = title;
      }
    },
  };
}
