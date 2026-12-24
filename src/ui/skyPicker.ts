// "Weather" and "Time of day" (P7), and how much traffic there is: three selects in a row, in the start menu (solo, saved in the
// settings) and in the lobby (the room's leader picks, everyone else sees what was picked), and a line that says what the picked
// traffic is like. Built once; only values, that line and state change.
import { TRAFFIC_LEVELS, type TrafficLevel } from '../traffic/conveyor';
import { DAY_TIMES, WEATHERS, type DayTime, type SkyChoice, type Weather } from '../world/conditions';
import { el, isolateKeys } from './dom';

const WEATHER_NAMES: Record<Weather | 'random', string> = {
  random: 'Random', clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', fog: 'Fog',
};
const TIME_NAMES: Record<DayTime | 'random', string> = { random: 'Random', morning: 'Morning', day: 'Midday', evening: 'Sunset', night: 'Night' };

const TRAFFIC_NAMES: Record<TrafficLevel, string> = { calm: 'Very light', light: 'Light', normal: 'Normal', busy: 'Heavy', packed: 'Rush hour' };
/** For somebody who has never played it. (The road fills up with the distance at every level.) */
export const TRAFFIC_LINES: Record<TrafficLevel, string> = {
  calm: 'Very light traffic: a nearly empty road, good to learn.',
  light: 'Light traffic: few cars, lots of room to pass.',
  normal: 'Normal traffic: some cars at first, more the further you drive.',
  busy: 'Heavy traffic: many cars, look for the gaps.',
  packed: 'Rush hour: as many cars as possible. For experts!',
};

export interface SkyPicker {
  readonly root: HTMLDivElement;
  /** Show a choice. `traffic` null: the mode has its own, there is nothing to pick. `editable` false: somebody else's (the leader's). */
  show(sky: Readonly<SkyChoice>, traffic: TrafficLevel | null, editable: boolean): void;
}

/** (Each picker has a line of its own for the screen readers to find.) */
let made = 0;

export function skyPicker(onPick: (sky: SkyChoice) => void, onTraffic: (traffic: TrafficLevel) => void): SkyPicker {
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
    return { label, select };
  };
  const weather = make<Weather | 'random'>('Weather', 'sky-weather', ['random', ...WEATHERS], WEATHER_NAMES).select;
  const time = make<DayTime | 'random'>('Time of day', 'sky-time', ['random', ...DAY_TIMES], TIME_NAMES).select;
  const cars = make<TrafficLevel>('Traffic', 'traffic', TRAFFIC_LEVELS, TRAFFIC_NAMES);
  const line = el('p', 'traffic-line');
  line.id = `traffic-line-${++made}`;
  cars.select.setAttribute('aria-describedby', line.id);
  root.append(line);
  const pick = () => onPick({ weather: weather.value as SkyChoice['weather'], time: time.value as SkyChoice['time'] });
  weather.addEventListener('change', pick);
  time.addEventListener('change', pick);
  cars.select.addEventListener('change', () => onTraffic(cars.select.value as TrafficLevel));
  return {
    root,
    show(sky, traffic, editable) {
      cars.label.hidden = line.hidden = traffic === null;
      const text = traffic === null ? '' : TRAFFIC_LINES[traffic];
      if (line.textContent !== text) line.textContent = text;
      for (const [s, v] of [[weather, sky.weather], [time, sky.time], [cars.select, traffic ?? cars.select.value]] as const) {
        if (s.value !== v) s.value = v;
        if (s.disabled === editable) s.disabled = !editable;
        const title = editable ? '' : 'The room leader picks this';
        if (s.title !== title) s.title = title;
      }
    },
  };
}
