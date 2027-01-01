// The settings dialog as data: sections, their controls and how each maps to GameSettings. No DOM here
// (index.ts builds the dialog from it), so the mappings are unit-tested in Node.
//
// Sliders work in whole "slider units" (percent, or degrees) so the browser's step snapping never
// meets floating-point fractions; scale converts to the stored value (0.85 <-> 85).
import { CHARACTERS_ON } from '../../game/characters';
import { SCREEN_RATE, type GameSettings, type SettingsPatch } from '../../game/settings';

type S = Readonly<GameSettings>;

export interface SliderSpec {
  kind: 'slider';
  id: string;
  label: string;
  hint: string;
  /** Range and step in slider units. */
  min: number;
  max: number;
  step: number;
  /** Slider units per stored unit: 100 for fractions shown as percent, 1 for degrees. */
  scale: number;
  unit: 'percent' | 'degrees';
  /** Shown but not adjustable yet (the section's note says why). */
  disabled?: boolean;
  get(s: S): number;
  patch(value: number): SettingsPatch;
}

export interface ChoiceSpec {
  kind: 'choice';
  id: string;
  label: string;
  hint: string;
  options: readonly { value: string; label: string }[];
  /** The current choice as the option value string. */
  get(s: S): string;
  /** Stored through SettingsStore.update, whose validation rejects anything not offered. */
  patch(value: string): SettingsPatch;
}

export interface ToggleSpec {
  kind: 'toggle';
  id: string;
  label: string;
  hint: string;
  get(s: S): boolean;
  patch(on: boolean): SettingsPatch;
}

/** The buttons of the start menu (ui/carPicker.ts). */
export interface CarSpecRow { kind: 'car'; id: string; label: string; hint: string }

/** Who drives (ui/lookPicker.ts). */
export interface LookSpecRow { kind: 'look'; id: string; label: string; hint: string }

/** How long this browser keeps what is saved (game/keep.ts). Not one of the settings: "Reset to defaults" leaves it. */
export interface KeepSpecRow { kind: 'keep'; id: string; label: string; hint: string }

export interface KeyListSpec {
  kind: 'keys';
  id: string;
  groups: readonly { title: string; rows: readonly { keys: readonly string[]; action: string }[] }[];
}

export type ControlSpec = SliderSpec | ChoiceSpec | ToggleSpec | CarSpecRow | LookSpecRow | KeepSpecRow | KeyListSpec;

export interface SectionSpec {
  id: 'graphics' | 'driving' | 'controls' | 'camera' | 'display' | 'audio';
  title: string;
  /** Shown above the controls (says why some of them are disabled). */
  note?: string;
  controls: readonly ControlSpec[];
}

export function valueToSlider(spec: SliderSpec, value: number): number {
  return Math.min(spec.max, Math.max(spec.min, Math.round(value * spec.scale)));
}

export function sliderToValue(spec: SliderSpec, units: number): number {
  return units / spec.scale;
}

/** Visible text next to a slider: "85%", "+5°", "−5°", "0°". */
export function formatSlider(spec: SliderSpec, units: number): string {
  if (spec.unit === 'percent') return `${units}%`;
  return units > 0 ? `+${units}°` : units < 0 ? `−${-units}°` : '0°';
}

/** What a screen reader says for a slider value (aria-valuetext). */
export function sliderValueText(spec: SliderSpec, units: number): string {
  if (spec.unit === 'percent') return `${units} percent`;
  return units > 0 ? `plus ${units} degrees` : units < 0 ? `minus ${-units} degrees` : '0 degrees';
}

const percent = (
  id: string, label: string, hint: string, min: number, max: number, step: number,
  get: (s: S) => number, patch: (v: number) => SettingsPatch,
): SliderSpec => ({ kind: 'slider', id, label, hint, min, max, step, scale: 100, unit: 'percent', get, patch });

const volume = (key: keyof GameSettings['audio'], label: string, hint: string): SliderSpec =>
  percent(`audio-${key}`, label, hint, 0, 100, 5, (s) => s.audio[key], (v) => ({ audio: { [key]: v } }));

export const SECTIONS: readonly SectionSpec[] = [
  {
    id: 'graphics',
    title: 'Graphics',
    controls: [
      {
        kind: 'choice', id: 'tier', label: 'Quality',
        hint: 'Low: laptops without a graphics card. Mid: most PCs. High: a PC with a graphics card. Auto checks yours at the start, and steps down if the game runs slow. F4 cycles this while driving.',
        options: [
          { value: 'auto', label: 'Auto' }, { value: 'low', label: 'Low' },
          { value: 'mid', label: 'Mid' }, { value: 'high', label: 'High' },
        ],
        get: (s) => s.graphics.tier,
        patch: (v) => ({ graphics: { tier: v as GameSettings['graphics']['tier'] } }),
      },
      percent(
        'render-scale', 'Maximum resolution',
        'Upper limit for the internal resolution. The game also lowers it by itself when frames run slow.',
        50, 100, 5, (s) => s.graphics.renderScaleCap, (v) => ({ graphics: { renderScaleCap: v } }),
      ),
      {
        kind: 'toggle', id: 'shadows', label: 'Shadows',
        hint: 'Shadows of the sun in their true shape, for cars and trees. Without them, and on Low, cars have a simpler one.',
        get: (s) => s.graphics.shadows,
        patch: (on) => ({ graphics: { shadows: on } }),
      },
      {
        kind: 'toggle', id: 'reflections', label: 'Reflections in wet roads',
        hint: 'High mirrors cars and lights, and the world in the paint of cars. Mid the lights. Low only the sky.',
        get: (s) => s.graphics.reflections,
        patch: (on) => ({ graphics: { reflections: on } }),
      },
      {
        kind: 'toggle', id: 'glow', label: 'Glow around lights',
        hint: 'On Mid and High.',
        get: (s) => s.graphics.glow,
        patch: (on) => ({ graphics: { glow: on } }),
      },
      {
        kind: 'toggle', id: 'smooth-edges', label: 'Smooth edges',
        hint: 'On Mid and High. The first thing to switch off when the game runs slow.',
        get: (s) => s.graphics.smoothEdges,
        patch: (on) => ({ graphics: { smoothEdges: on } }),
      },
      {
        kind: 'choice', id: 'weather-effects', label: 'Rain, spray and smoke',
        hint: 'Only how much of it you see. The road is as slippery either way.',
        options: [{ value: 'full', label: 'Full' }, { value: 'less', label: 'Less' }],
        get: (s) => s.graphics.weather,
        patch: (v) => ({ graphics: { weather: v as GameSettings['graphics']['weather'] } }),
      },
      {
        kind: 'choice', id: 'view-distance', label: 'View distance',
        hint: 'Far shows more road ahead but costs frame rate.',
        options: [{ value: 'near', label: 'Near' }, { value: 'normal', label: 'Normal' }, { value: 'far', label: 'Far' }],
        get: (s) => s.graphics.viewDistance,
        patch: (v) => ({ graphics: { viewDistance: v as GameSettings['graphics']['viewDistance'] } }),
      },
      {
        kind: 'choice', id: 'fps-cap', label: 'Frame rate',
        hint: 'Default is 30 fps on Low and 60 fps on Mid and High. Screen goes as high as your screen and PC allow, and uses more power.',
        options: [{ value: '0', label: 'Default' }, { value: '30', label: '30' }, { value: '60', label: '60' }, { value: String(SCREEN_RATE), label: 'Screen' }],
        get: (s) => String(s.graphics.fpsCap),
        patch: (v) => ({ graphics: { fpsCap: Number(v) as GameSettings['graphics']['fpsCap'] } }),
      },
    ],
  },
  {
    id: 'driving',
    title: 'Driving',
    note: 'With every aid on, the car forgives mistakes. Switch them off one by one for more control and more risk.',
    controls: [
      {
        kind: 'car', id: 'car', label: 'Your car',
        hint: 'From the next run on. The hatchback is calm, the heavy car starts slowly and pushes hard, the sports cars are quick and nervous. All cars of a kind drive the same.',
      },
      ...(CHARACTERS_ON ? [{ kind: 'look' as const, id: 'look', label: 'Your driver', hint: 'Who sits at the wheel. Everybody in the room sees it.' }] : []),
      {
        kind: 'choice', id: 'gearbox', label: 'Gearbox',
        hint: 'Manual: E or RB shifts up, Q or LB shifts down.',
        options: [{ value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Manual' }],
        get: (s) => s.driving.gearbox,
        patch: (v) => ({ driving: { gearbox: v as GameSettings['driving']['gearbox'] } }),
      },
      {
        kind: 'toggle', id: 'aid-steering', label: 'Steering help',
        hint: 'Turns the wheels only as far as the tyres can use, and steers against a slide.',
        get: (s) => s.driving.steering,
        patch: (on) => ({ driving: { steering: on } }),
      },
      {
        kind: 'toggle', id: 'aid-stability', label: 'Stability control',
        hint: 'Holds the car back when it starts to spin.',
        get: (s) => s.driving.stability,
        patch: (on) => ({ driving: { stability: on } }),
      },
      {
        kind: 'toggle', id: 'aid-traction', label: 'Traction control',
        hint: 'Keeps the engine from spinning the wheels.',
        get: (s) => s.driving.traction,
        patch: (on) => ({ driving: { traction: on } }),
      },
      {
        kind: 'toggle', id: 'aid-abs', label: 'ABS',
        hint: 'Keeps the wheels from locking under full braking, so you can still steer.',
        get: (s) => s.driving.abs,
        patch: (on) => ({ driving: { abs: on } }),
      },
    ],
  },
  {
    id: 'controls',
    title: 'Controls',
    controls: [
      {
        kind: 'keys', id: 'keys',
        groups: [
          {
            title: 'Keyboard and mouse',
            rows: [
              { keys: ['W', 'Up'], action: 'Accelerate' },
              { keys: ['S', 'Down'], action: 'Brake, reverse when stopped' },
              { keys: ['A', 'D', 'Left', 'Right'], action: 'Steer' },
              { keys: ['Space'], action: 'Handbrake' },
              { keys: ['Q', 'E'], action: 'Shift down or up (manual gearbox)' },
              { keys: ['C'], action: 'Change camera' },
              { keys: ['R'], action: 'Restart (solo) or vote to restart (room)' },
              { keys: ['Right mouse'], action: 'Hold to look around' },
              { keys: ['H'], action: 'Horn' },
              { keys: ['G'], action: 'Hazard lights' },
              { keys: ['F'], action: 'Police chase: boost, or spikes for the police' },
              { keys: ['P'], action: 'Co-pilot: the driver wipes the glass' },
              { keys: ['Arrow keys'], action: 'Co-pilot: the guide taps the driver on the shoulder' },
              { keys: ['[', ']'], action: 'Previous or next driver while spectating' },
              { keys: ['Esc'], action: 'Close this dialog; in a run, riding and spectating options' },
              { keys: ['F3'], action: 'Performance stats' },
              { keys: ['F4'], action: 'Cycle graphics quality' },
            ],
          },
          {
            title: 'Gamepad',
            rows: [
              { keys: ['Left stick'], action: 'Steer' },
              { keys: ['RT'], action: 'Accelerate' },
              { keys: ['LT'], action: 'Brake, reverse when stopped' },
              { keys: ['A'], action: 'Handbrake' },
              { keys: ['LB', 'RB'], action: 'Shift down or up (manual gearbox)' },
              { keys: ['Y'], action: 'Change camera; Co-pilot: wipe the glass' },
              { keys: ['X'], action: 'Police chase: boost, or spikes for the police' },
              { keys: ['Cross'], action: 'Co-pilot: tap the driver on the shoulder' },
              { keys: ['Back'], action: 'Restart' },
              { keys: ['Right stick'], action: 'Look around' },
            ],
          },
        ],
      },
      percent(
        'steering', 'Steering sensitivity',
        'How quickly you steer: how fast the wheel turns, and how hard the car turns with it. Raise it to change lanes sooner, lower it for a calm car.',
        50, 200, 5, (s) => s.controls.steeringSensitivity, (v) => ({ controls: { steeringSensitivity: v } }),
      ),
      percent(
        'deadzone', 'Gamepad dead zone',
        'Stick movement ignored around the centre. Raise it if the car steers by itself with the stick let go.',
        0, 30, 1, (s) => s.controls.gamepadDeadzone, (v) => ({ controls: { gamepadDeadzone: v } }),
      ),
      {
        kind: 'toggle', id: 'rumble', label: 'Gamepad vibration',
        hint: 'You feel the grooves beside the road, a slide, a rail and a hit.',
        get: (s) => s.controls.gamepadRumble,
        patch: (on) => ({ controls: { gamepadRumble: on } }),
      },
      {
        kind: 'toggle', id: 'invert-look', label: 'Invert vertical look',
        hint: 'Moving the mouse or right stick up looks down.',
        get: (s) => s.controls.invertLook,
        patch: (on) => ({ controls: { invertLook: on } }),
      },
    ],
  },
  {
    id: 'camera',
    title: 'Camera',
    controls: [
      {
        kind: 'choice', id: 'default-view', label: 'Default view',
        hint: 'The view each run starts in. C switches views while driving. While you watch friends it also goes to a camera beside the road.',
        options: [{ value: 'chase', label: 'Low and close' }, { value: 'behind', label: 'Chase' }, { value: 'cockpit', label: 'Cockpit' }, { value: 'wide', label: 'Wide' }],
        get: (s) => s.camera.defaultView,
        patch: (v) => ({ camera: { defaultView: v as GameSettings['camera']['defaultView'] } }),
      },
      {
        kind: 'slider', id: 'fov', label: 'Field of view',
        hint: 'Added to every camera\'s view angle. Wider shows more road and feels faster.',
        min: -10, max: 15, step: 1, scale: 1, unit: 'degrees',
        get: (s) => s.camera.fovOffset,
        patch: (v) => ({ camera: { fovOffset: v } }),
      },
      {
        kind: 'toggle', id: 'speed-blur', label: 'Speed blur',
        hint: 'What rushes past at the edges of the picture blurs. On Medium and High graphics; never when your system asks for less motion.',
        get: (s) => s.camera.speedBlur,
        patch: (v) => ({ camera: { speedBlur: v } }),
      },
      percent(
        'camera-movement', 'Camera movement',
        'How much the camera shakes at speed and in a hit, leans into bends and sways like a hand-held one. At 0% it is still, and a run starts without the move around your car. Never when your system asks for less motion.',
        0, 100, 5, (s) => s.camera.movement, (v) => ({ camera: { movement: v } }),
      ),
      percent(
        'look-speed', 'Look sensitivity',
        'Free-look speed when you hold the right mouse button.',
        25, 300, 5, (s) => s.camera.mouseSensitivity, (v) => ({ camera: { mouseSensitivity: v } }),
      ),
    ],
  },
  {
    id: 'display',
    title: 'Display',
    controls: [
      {
        kind: 'choice', id: 'units', label: 'Speed units',
        hint: 'For the speedometer and the cockpit display.',
        options: [{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }],
        get: (s) => s.display.units,
        patch: (v) => ({ display: { units: v as GameSettings['display']['units'] } }),
      },
      {
        kind: 'toggle', id: 'calm-lights', label: 'Calm police lights',
        hint: 'The lamps of police cars shine without flashing. Always so when your system asks for less motion.',
        get: (s) => s.display.calmLights,
        patch: (on) => ({ display: { calmLights: on } }),
      },
      {
        kind: 'toggle', id: 'show-hud', label: 'Show HUD',
        hint: 'The speed and distance panel in the corner.',
        get: (s) => s.display.showHud,
        patch: (on) => ({ display: { showHud: on } }),
      },
      {
        kind: 'toggle', id: 'show-hints', label: 'Show control hints',
        hint: 'The line of key reminders under the speed.',
        get: (s) => s.display.showHints,
        patch: (on) => ({ display: { showHints: on } }),
      },
      {
        kind: 'keep', id: 'keep', label: 'Delete my data after',
        hint: 'Your name, settings, cars and records are saved in this browser only. If you have not played for this long, they are deleted.',
      },
    ],
  },
  {
    id: 'audio',
    title: 'Audio',
    controls: [
      volume('master', 'Master volume', 'Every sound in the game.'),
      volume('effects', 'Effects', 'Tyres, wind, rain, other cars, crashes and the horn.'),
      volume('engine', 'Engine', 'Your engine and your friends\' engines.'),
      volume('ui', 'Interface', 'Clicks, the countdown, points and friends joining.'),
    ],
  },
];

/**
 * Outline of an n-toothed gear centred in a 24 x 24 icon: straight tooth flanks, flat tops, arcs
 * between the teeth. Drawn with stroke (index.ts adds the hole in the middle).
 */
export function gearPath(teeth = 8, outer = 10.5, inner = 7.6, cx = 12, cy = 12): string {
  const pitch = (Math.PI * 2) / teeth;
  const top = pitch * 0.2; // half-width of a tooth's flat top, in radians
  const base = pitch * 0.3; // half-width at its root
  const pt = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * pitch;
    d += `${i === 0 ? 'M' : 'L'}${pt(inner, a - base)} L${pt(outer, a - top)} L${pt(outer, a + top)} L${pt(inner, a + base)} `;
    d += `A${inner} ${inner} 0 0 1 ${pt(inner, a + pitch - base)} `;
  }
  return `${d}Z`;
}

/** Whose models the cars are made from (their licences, CC BY 4.0 and CC BY-NC-SA 4.0, ask for this); shown under every section. */
export const CREDITS: readonly (string | { text: string; href: string })[] = [
  'Your cars made from ', { text: '2020 Toyota Fortuner Legender', href: 'https://sketchfab.com/3d-models/3d9701bc2610466198f2cea996bd0fdc' }, ' by David_Holiday, ', { text: '2022 Mahindra Scorpio-N', href: 'https://sketchfab.com/3d-models/538b10f2860f44e694dc3e9d3e223bf8' }, ' and ', { text: '2020 Maruti Suzuki Alto 800', href: 'https://sketchfab.com/3d-models/2020-maruti-suzuki-alto-800-dad66ee4a05a4f51bd0b9bf64ba6d4ef' }, ' by BHP3D, ',
  { text: '2024 Porsche 992 GT3 R', href: 'https://sketchfab.com/3d-models/b76c9b2ae2d548c3869426eac4ab8a19' }, ' by Dave Love SketchFab, ', { text: 'Tata Nano', href: 'https://sketchfab.com/3d-models/tata-nano-b40695a12723449dbdc5976700c8f1b6' }, ' by BumpkinCZ and ',
  { text: 'Ferrari Daytona SP3', href: 'https://sketchfab.com/3d-models/ferrari-daytona-sp3-wwwvecarzcom-0e2db7979f52452f8705e3ae2068e99d' }, ' by vecarz, ', { text: 'BMW M4 Widebody Modified', href: 'https://sketchfab.com/3d-models/bmw-m4-widebody-modified-4738e45152e144abac79da2a2b9a4c49' }, ' by VTDAT23, all CC BY 4.0, and from ',
  { text: '2024 Suzuki Swift Hybrid Plus', href: 'https://sketchfab.com/3d-models/e044b2bf74c34dbbba73be7abfdd9593' }, ', ', { text: '2024 Subaru BRZ tS', href: 'https://sketchfab.com/3d-models/7bccb635920343d9b03823bf09cb0f43' }, ', ',
  { text: '2020 BMW M8 Competition Coupé', href: 'https://sketchfab.com/3d-models/f68a25584899494391c8f2ae28c03b2f' }, ' and ',
  { text: '2007 Jeep Wrangler Rubicon', href: 'https://sketchfab.com/3d-models/2007-jeep-wrangler-rubicon-693abb51754b46e28edd06c2c9b6b861' }, ' by Ddiaz Design, and ', { text: 'Mercedes-AMG GT3 Red Bull Racing', href: 'https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba' }, ' by VTX, all ',
  { text: 'CC BY-NC-SA 4.0', href: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' }, ', as are our versions of these five. Traffic made from ', { text: 'Concept Car 002', href: 'https://sketchfab.com/3d-models/090898c41395478d9dc4dea261944581' }, ' and ',
  { text: '040', href: 'https://sketchfab.com/3d-models/9363e93183274ea1bad403ea6fe3ee79' }, ' by Unity Fan, ',
  { text: 'Afsona Hyper Car', href: 'https://sketchfab.com/3d-models/9fa46080fb204b3ba0c4de40255c57e1' }, ' by gbarzu and ',
  { text: 'V12 Goblin', href: 'https://sketchfab.com/3d-models/0a20e49ad5774d778567cb5c3f345786' }, ' by ollitei, all ',
  { text: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' }, '. All were changed for this game. The characters are models of our own, made by a fan of Valorant for friends; Riot Games has nothing to do with them. Letters: ',
  { text: 'National Park', href: 'https://github.com/benhoepner/National-Park' }, ', ', { text: 'SIL Open Font License', href: 'https://openfontlicense.org' }, '.',
];
