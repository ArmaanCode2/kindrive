// The weather and the time of day of a run (P7): a pure function of (traffic seed, the choice for the run, run time),
// like the traffic. Every client works out the same sky, riders and spectators can ask for the moment they are
// watching, and nothing is sent while driving.
//
// A random run is cut into stretches of a few minutes, each with its own weather; one fades into the next. The clock
// moves on, 20 minutes a minute. What the player or the room's leader picked stays as it is for the whole run.
import { hashInts, unit } from '../core/prng';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';
export type DayTime = 'morning' | 'day' | 'evening' | 'night';
export const WEATHERS: readonly Weather[] = ['clear', 'cloudy', 'rain', 'storm', 'fog'];
export const DAY_TIMES: readonly DayTime[] = ['morning', 'day', 'evening', 'night'];

/** What was chosen for a run. `rising` is no choice of a player: the room writes it into a run of Last one out (see RISING). */
export interface SkyChoice { weather: Weather | 'random' | 'rising'; time: DayTime | 'random' }
export const RANDOM_SKY: Readonly<SkyChoice> = { weather: 'random', time: 'random' };

/** Dry road, midday: what a simulation has when nobody chose anything. */
export const FINE_DAY: Readonly<SkyChoice> = { weather: 'clear', time: 'day' };

/** A fresh, well-formed choice from anything (a message, storage), or null. */
export function pickSky(v: unknown): SkyChoice | null {
  if (typeof v !== 'object' || v === null) return null;
  const { weather, time } = v as Record<string, unknown>;
  const w = weather === 'random' ? 'random' : WEATHERS.find((x) => x === weather);
  const t = time === 'random' ? 'random' : DAY_TIMES.find((x) => x === time);
  return w && t ? { weather: w, time: t } : null;
}

/** The same for the sky of a run. */
export function pickRunSky(v: unknown): SkyChoice | null {
  const rises = typeof v === 'object' && v !== null && (v as Record<string, unknown>).weather === 'rising';
  const sky = pickSky(rises ? { ...v, weather: 'random' } : v);
  return sky && rises ? { ...sky, weather: 'rising' } : sky;
}

/** The sky at one moment. Shares are 0..1. */
export interface Conditions {
  cloud: number;
  /** How hard it rains: 0.5 is steady rain, 1 a downpour. */
  rain: number;
  fog: number;
  /** Water on the road; it stays for a while after the rain. */
  wet: number;
  /** How much of a thunderstorm it is. */
  storm: number;
  /** Lightning right now. */
  flash: number;
  /** Which bolt it is, 0..1: where in the sky it strikes and how it is bent. */
  strike: number;
  /** Time of day, 0..24. */
  hour: number;
}

export function newConditions(): Conditions {
  return { cloud: 0, rain: 0, fog: 0, wet: 0, storm: 0, flash: 0, strike: 0, hour: 12 };
}

type Kind = Omit<Conditions, 'flash' | 'strike' | 'hour'>;
const KINDS: Record<Weather, Kind> = {
  clear: { cloud: 0.18, rain: 0, fog: 0, wet: 0, storm: 0 },
  cloudy: { cloud: 0.78, rain: 0, fog: 0.12, wet: 0, storm: 0 },
  rain: { cloud: 0.92, rain: 0.5, fog: 0.3, wet: 0.8, storm: 0 },
  storm: { cloud: 1, rain: 1, fog: 0.42, wet: 1, storm: 1 },
  fog: { cloud: 0.6, rain: 0, fog: 1, wet: 0.25, storm: 0 },
};
/** How often each comes up in a random run, in WEATHERS order. */
const CHANCE = [0.4, 0.22, 0.17, 0.11, 0.1];

const HOURS: Record<DayTime, number> = { morning: 7, day: 13, evening: 18.9, night: 23 };
/** Where the clock of a random run can start; about a third of the runs are dark. */
const START_HOURS = [5.8, 7, 8.5, 11, 13, 15.5, 17.4, 18.6, 19.4, 22, 2];
const HOURS_PER_SECOND = 20 / 3600;

/** Length of one stretch of weather, and of the change into the next, seconds. */
const STRETCH = 170;
const CHANGE = 45;
/** The road gets wet much faster than it dries, seconds (time constants). */
const SOAK = 14;
const DRY = 75;
/** Stretches looked back for the water on the road: what fell before has dried. */
const LOOK_BACK = 4;

/** Lightning: at most one flash in a window this long, seconds, with this chance. */
const FLASH_WINDOW = 7;
const FLASH_CHANCE = 0.55;

/**
 * Last one out: from a clear sky to a storm, the same for everybody. Only the room picks it, when the leader left the weather
 * to chance. With two or three drivers it is over in rain, with more in the storm.
 */
const RISING: readonly Weather[] = ['clear', 'cloudy', 'rain', 'storm'];
const RISING_STRETCH = 35;
const RISING_CHANGE = 20;

const smoothstep = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };

/** The weather of stretch `i`; before the start it is the first one's, so a run begins with a settled sky. */
function kindOf(seed: number, choice: SkyChoice, i: number): Kind {
  if (choice.weather === 'rising') return KINDS[RISING[i < 0 ? 0 : Math.min(i, RISING.length - 1)]];
  if (choice.weather !== 'random') return KINDS[choice.weather];
  let u = unit(hashInts(seed, 7001, i < 0 ? 0 : i));
  for (let k = 0; k < WEATHERS.length; k++) {
    u -= CHANCE[k];
    if (u < 0) return KINDS[WEATHERS[k]];
  }
  return KINDS.clear;
}

/** Water on the road after `t` seconds on the way from `from` to `to`. */
const approach = (from: number, to: number, t: number) => to + (from - to) * Math.exp(-t / (to > from ? SOAK : DRY));

/** Write the sky at run time `seconds` into `out` and return it. Allocates nothing. */
export function conditionsAt(seed: number, choice: Readonly<SkyChoice>, seconds: number, out: Conditions): Conditions {
  const t = seconds > 0 && Number.isFinite(seconds) ? seconds : 0;
  // The first change comes at a different moment in every run.
  const rising = choice.weather === 'rising', stretch = rising ? RISING_STRETCH : STRETCH, change = rising ? RISING_CHANGE : CHANGE;
  const shifted = t + (rising ? 0 : (0.2 + 0.5 * unit(hashInts(seed, 7002))) * stretch);
  const i = Math.floor(shifted / stretch), into = shifted - i * stretch;
  const now = kindOf(seed, choice, i), before = kindOf(seed, choice, i - 1);
  const k = smoothstep(into / change);
  out.cloud = before.cloud + (now.cloud - before.cloud) * smoothstep(into / (change * 0.7)); // the clouds come first
  out.rain = before.rain + (now.rain - before.rain) * k;
  out.fog = before.fog + (now.fog - before.fog) * k;
  out.storm = before.storm + (now.storm - before.storm) * k;

  // Water: follow the stretches from a few back to now. Each one's water starts to change with half of its change done.
  let wet = kindOf(seed, choice, i - LOOK_BACK).wet;
  for (let j = i - LOOK_BACK + 1; j < i; j++) wet = approach(wet, kindOf(seed, choice, j).wet, stretch);
  const lag = change / 2;
  if (into > lag) out.wet = approach(approach(wet, before.wet, lag), now.wet, into - lag);
  else out.wet = approach(wet, before.wet, into);

  out.flash = 0;
  if (out.storm > 0.3) {
    const w = Math.floor(t / FLASH_WINDOW), h = hashInts(seed, 7004, w);
    if (unit(h) < FLASH_CHANCE) {
      out.strike = unit(hashInts(seed, 7006, w));
      const since = t - w * FLASH_WINDOW - unit(hashInts(seed, 7005, w)) * (FLASH_WINDOW - 1);
      // A flash and its echo a tenth of a second later.
      if (since >= 0 && since < 0.5) out.flash = out.storm * Math.max(Math.exp(-since * 16), since > 0.11 ? 0.8 * Math.exp(-(since - 0.11) * 12) : 0);
    }
  }

  if (choice.time !== 'random') out.hour = HOURS[choice.time];
  else out.hour = (START_HOURS[hashInts(seed, 7003) % START_HOURS.length] + t * HOURS_PER_SECOND) % 24;
  return out;
}

/** Tyre grip on the road as a share of the dry road's, at `speed`, m/s (100 km/h): the faster, the less water the tread gets out of its way. `cover`: how far inside a tunnel (works.ts coverAt), where it is dry. */
export function wetGrip(c: Readonly<Conditions>, speed = 28, cover = 0): number {
  const t = Math.min(1, Math.max(0, (Math.abs(speed) - 14) / 36));
  return 1 - (1 - cover) * (c.wet * (0.12 + 0.17 * t * t * (3 - 2 * t)) + 0.06 * c.rain);
}
