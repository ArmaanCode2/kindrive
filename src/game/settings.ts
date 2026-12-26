// Player settings (P3): one typed object, saved in localStorage, validated on load (stored JSON is
// untrusted: another tab, an old version or a hand edit can put anything there). The settings dialog
// (src/ui/settings*) edits it through SettingsStore; the game and renderer read it and subscribe.
//
// Defaults reproduce the game's behaviour before settings existed, so a new player sees no change.
import type { DriverView } from '../render/cameras';
import { DEFAULT_LOOK, lookNamed, type LookId } from './characters';
import { carNamed, CARS, carsOf, CATEGORY_IDS, DEFAULT_CAR, type CarId, type Category } from '../vehicle/cars';
import { pickSky, RANDOM_SKY, type SkyChoice } from '../world/conditions';
import { DEFAULT_TRAFFIC, TRAFFIC_LEVELS, type TrafficLevel } from '../traffic/conveyor';

export type TierChoice = 'auto' | 'low' | 'mid' | 'high';
export type ViewDistance = 'near' | 'normal' | 'far';
export type SpeedUnits = 'kmh' | 'mph';
/** Frame-rate cap that means: as fast as the screen shows them (faster than any screen the game is paced for). */
export const SCREEN_RATE = 240;

/** Parts of the picture the player can switch off (P7). They only take away: a quality level never gets more than it has. */
export interface PictureChoices {
  /** Lights and cars mirrored in wet roads. */
  reflections: boolean;
  glow: boolean;
  /** Anti-aliasing. */
  smoothEdges: boolean;
  /** Rain, spray and smoke: all of it, or less. */
  weather: 'full' | 'less';
}

export interface GameSettings {
  graphics: PictureChoices & {
    /** 'auto' = the start-up benchmark picks; otherwise forced (replaces the old F4 override key). */
    tier: TierChoice;
    /** Upper limit for the render scale, 0.5..1 (1 = the tier's own maximum). */
    renderScaleCap: number;
    shadows: boolean;
    viewDistance: ViewDistance;
    /** Frame-rate cap in fps; 0 = the tier's target (30 on Low, 60 on Mid and High), SCREEN_RATE = the screen's own. */
    fpsCap: 0 | 30 | 60 | typeof SCREEN_RATE;
  };
  /** P6: the car from the next run on, the gearbox, and the driving aids (see Assists in vehicle/handling.ts). */
  /** `garage`: of each kind of car the one picked last. */
  /** `look`: who sits at the wheel. */
  driving: { car: CarId; garage: Record<Category, CarId>; look: LookId; gearbox: 'auto' | 'manual'; abs: boolean; traction: boolean; stability: boolean; steering: boolean };
  /** P7: weather and time of day of solo runs, from the next one on (in a room the leader chooses). */
  sky: SkyChoice;
  /** How full the road is in solo runs, from the next one on (in a room the leader chooses). */
  traffic: TrafficLevel;
  /** Solo runs go on after a crash, from the next one on (in a room the leader chooses). */
  endless: boolean;
  controls: {
    /** How quickly wheel and car answer, 0.5..2 (input/steering.ts). */
    steeringSensitivity: number;
    /** Gamepad stick dead zone, 0..0.3. */
    gamepadDeadzone: number;
    /** The gamepad shakes on the grooves beside the road, along a rail, in a slide and at a hit. */
    gamepadRumble: boolean;
    invertLook: boolean;
  };
  camera: {
    defaultView: DriverView;
    /** Degrees added to every camera's field of view, -10..+15. */
    fovOffset: number;
    /** Streaks at the edges of the picture at speed (Mid and High). */
    speedBlur: boolean;
    /** Shaking, leaning and swaying of the camera and the way round the car at the start, 0..1 (0: none of it). */
    movement: number;
    /** Multiplier on mouse free-look, 0.25..3. */
    mouseSensitivity: number;
  };
  display: {
    units: SpeedUnits;
    showHud: boolean;
    showHints: boolean;
    /** The lamps of police cars shine without flashing. */
    calmLights: boolean;
  };
  /** Volumes 0..1. Sound arrives in P8; until then the dialog shows the section disabled. */
  audio: { master: number; engine: number; effects: number; ui: number };
}

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: { tier: 'auto', renderScaleCap: 1, shadows: true, viewDistance: 'normal', fpsCap: 0, reflections: true, glow: true, smoothEdges: true, weather: 'full' },
  driving: { car: DEFAULT_CAR, garage: { hatchback: 'swift', heavy: 'fortuner', sports: 'brz' }, look: DEFAULT_LOOK, gearbox: 'auto', abs: true, traction: true, stability: true, steering: true },
  sky: { ...RANDOM_SKY },
  traffic: DEFAULT_TRAFFIC,
  endless: false,
  controls: { steeringSensitivity: 1, gamepadDeadzone: 0.12, gamepadRumble: true, invertLook: false },
  camera: { defaultView: 'chase', fovOffset: 0, speedBlur: true, movement: 1, mouseSensitivity: 1 },
  display: { units: 'kmh', showHud: true, showHints: true, calmLights: false },
  audio: { master: 1, engine: 0.8, effects: 0.8, ui: 0.6 },
};

export const SETTINGS_KEY = 'kindrive.settings';
/** The pre-P3 F4 tier override key; read once to migrate it into graphics.tier. */
export const LEGACY_TIER_KEY = 'kindrive.tier';

/** The part of Storage the store uses (localStorage fits; tests pass a map). */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SettingsPatch = { [K in keyof GameSettings]?: Partial<GameSettings[K]> };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
function pick<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

/** Of each kind of car the one picked last; of the kind of `car` that is `car`. */
function garageOf(v: unknown, car: CarId): Record<Category, CarId> {
  const o = isObj(v) ? v : {}, out = { ...DEFAULT_SETTINGS.driving.garage };
  for (const kind of CATEGORY_IDS) { const id = carNamed(o[kind]); if (id && carsOf(kind).includes(id)) out[kind] = id; }
  out[CARS[car].category] = car;
  return out;
}

/** Turn anything (parsed JSON, a patch merged onto settings) into valid settings. Never throws. */
export function sanitizeSettings(raw: unknown): GameSettings {
  const r = isObj(raw) ? raw : {};
  const g = isObj(r.graphics) ? r.graphics : {};
  const dr = isObj(r.driving) ? r.driving : {}, car = carNamed(dr.car) ?? DEFAULT_CAR;
  const c = isObj(r.controls) ? r.controls : {};
  const cam = isObj(r.camera) ? r.camera : {};
  const d = isObj(r.display) ? r.display : {};
  const a = isObj(r.audio) ? r.audio : {};
  const D = DEFAULT_SETTINGS;
  return {
    graphics: {
      tier: pick(g.tier, ['auto', 'low', 'mid', 'high'] as const, D.graphics.tier),
      renderScaleCap: num(g.renderScaleCap, 0.5, 1, D.graphics.renderScaleCap),
      shadows: bool(g.shadows, D.graphics.shadows),
      viewDistance: pick(g.viewDistance, ['near', 'normal', 'far'] as const, D.graphics.viewDistance),
      fpsCap: pick(g.fpsCap, [0, 30, 60, SCREEN_RATE] as const, D.graphics.fpsCap),
      reflections: bool(g.reflections, D.graphics.reflections),
      glow: bool(g.glow, D.graphics.glow),
      smoothEdges: bool(g.smoothEdges, D.graphics.smoothEdges),
      weather: pick(g.weather, ['full', 'less'] as const, D.graphics.weather),
    },
    driving: {
      car,
      garage: garageOf(dr.garage, car),
      look: lookNamed(dr.look) ?? D.driving.look,
      gearbox: pick(dr.gearbox, ['auto', 'manual'] as const, D.driving.gearbox),
      abs: bool(dr.abs, D.driving.abs),
      traction: bool(dr.traction, D.driving.traction),
      stability: bool(dr.stability, D.driving.stability),
      steering: bool(dr.steering, D.driving.steering),
    },
    sky: pickSky(r.sky) ?? { ...RANDOM_SKY },
    traffic: pick(r.traffic, TRAFFIC_LEVELS, D.traffic),
    endless: bool(r.endless, D.endless),
    controls: {
      steeringSensitivity: num(c.steeringSensitivity, 0.5, 2, D.controls.steeringSensitivity),
      gamepadDeadzone: num(c.gamepadDeadzone, 0, 0.3, D.controls.gamepadDeadzone),
      gamepadRumble: bool(c.gamepadRumble, D.controls.gamepadRumble),
      invertLook: bool(c.invertLook, D.controls.invertLook),
    },
    camera: {
      defaultView: pick(cam.defaultView, ['cockpit', 'chase', 'behind', 'wide'] as const, D.camera.defaultView),
      fovOffset: num(cam.fovOffset, -10, 15, D.camera.fovOffset),
      speedBlur: bool(cam.speedBlur, D.camera.speedBlur),
      movement: num(cam.movement, 0, 1, D.camera.movement),
      mouseSensitivity: num(cam.mouseSensitivity, 0.25, 3, D.camera.mouseSensitivity),
    },
    display: {
      units: pick(d.units, ['kmh', 'mph'] as const, D.display.units),
      showHud: bool(d.showHud, D.display.showHud),
      showHints: bool(d.showHints, D.display.showHints),
      calmLights: bool(d.calmLights, D.display.calmLights),
    },
    audio: {
      master: num(a.master, 0, 1, D.audio.master),
      engine: num(a.engine, 0, 1, D.audio.engine),
      effects: num(a.effects, 0, 1, D.audio.effects),
      ui: num(a.ui, 0, 1, D.audio.ui),
    },
  };
}

/** Holds the current settings, saves every change and tells subscribers. */
export class SettingsStore {
  private value: GameSettings;
  private readonly listeners = new Set<(s: Readonly<GameSettings>) => void>();

  constructor(private readonly storage: SettingsStorage | null) {
    this.value = this.load();
  }

  get(): Readonly<GameSettings> {
    return this.value;
  }

  /** Merge a partial change (validated), save it and notify subscribers. */
  update(patch: SettingsPatch): void {
    const v = this.value;
    const merged = {
      graphics: { ...v.graphics, ...patch.graphics },
      driving: { ...v.driving, ...patch.driving },
      sky: { ...v.sky, ...patch.sky },
      traffic: patch.traffic ?? v.traffic,
      endless: patch.endless ?? v.endless,
      controls: { ...v.controls, ...patch.controls },
      camera: { ...v.camera, ...patch.camera },
      display: { ...v.display, ...patch.display },
      audio: { ...v.audio, ...patch.audio },
    };
    this.value = sanitizeSettings(merged);
    this.save();
    for (const fn of this.listeners) fn(this.value);
  }

  /** Back to the defaults (saved, subscribers told). */
  reset(): void {
    this.value = sanitizeSettings({});
    this.save();
    for (const fn of this.listeners) fn(this.value);
  }

  /** Call fn on every change; returns the unsubscribe function. */
  subscribe(fn: (s: Readonly<GameSettings>) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private load(): GameSettings {
    if (!this.storage) return sanitizeSettings({});
    try {
      const saved = this.storage.getItem(SETTINGS_KEY);
      if (saved !== null) return sanitizeSettings(JSON.parse(saved));
      // First run with settings: keep a tier the player chose with F4 before settings existed.
      const legacy = this.storage.getItem(LEGACY_TIER_KEY);
      return sanitizeSettings({ graphics: { tier: legacy ?? 'auto' } });
    } catch {
      return sanitizeSettings({}); // blocked storage or broken JSON
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      // Storage full or blocked: the settings still apply for this visit.
    }
  }
}
