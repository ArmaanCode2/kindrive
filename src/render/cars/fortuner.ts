// Sitting in the Fortuner (inside.ts says what each entry means). Its inside is made by hand (tools/models/cars/fortunerInside.mjs):
// the places of the displays and the size of the rings round the dials are the ones there.
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: the dials (310 by 126 mm) above left, the big screen (196 by 137 mm) right of them, the climate's small one (84 by 33 mm) below. */
const WIDE = 1456, HIGH = 440, DIALS = [0, 0, 886, 360] as const, BIG = [896, 0, 560, 391] as const, AIR = [0, 370, 168, 66] as const;
/** Middles and radius of the two dials, inside their silver rings (95 mm from the middle, 51 mm wide). */
const LEFT = 171.5, RIGHT = 714.5, MIDDLE = 180, R = 143;
const INK = '#eef4f8', BLUE = '#4fb4e6', DIM = '#7d93a3', RED = '#e8402f';

const steps = (n: number, by: number): string[] => Array.from({ length: n }, (_, i) => String(i * by));
/** Revs in thousands up to 7; the engine is red from 5600 on. */
const REVS: DialLook = { marks: steps(8, 1), between: 5, ink: INK, needle: RED, redFrom: 0.8, red: '#ff4c3a', size: 0.19, font: '600' };
const KMH: DialLook = { marks: steps(12, 20), between: 4, ink: INK, needle: RED, size: 0.135, font: '600' }, MPH: DialLook = { marks: steps(8, 20), between: 4, ink: INK, needle: RED, size: 0.15, font: '600' };
const FULL = { kmh: 220, mph: 140 } as const;

/** What does not change on the dials, drawn once for each unit. */
let still: HTMLCanvasElement | null = null, stillMph = false;
function plate(mph: boolean): HTMLCanvasElement {
  if (still && stillMph === mph) return still;
  still ??= document.createElement('canvas'); stillMph = mph; still.width = DIALS[2]; still.height = DIALS[3];
  const g = still.getContext('2d')!;
  g.fillStyle = '#05070a'; g.fillRect(0, 0, DIALS[2], DIALS[3]);
  for (const [x, look, name] of [[LEFT, REVS, 'x1000/min'], [RIGHT, mph ? MPH : KMH, mph ? 'mph' : 'km/h']] as const) {
    // A dark dish with a thin blue ring of light, and a plain disc round the needle.
    const dish = g.createRadialGradient(x, MIDDLE, R * 0.3, x, MIDDLE, R * 1.05); dish.addColorStop(0, '#10161c'); dish.addColorStop(0.72, '#0a0e13'); dish.addColorStop(1, '#0d1b26');
    g.fillStyle = dish; g.beginPath(); g.arc(x, MIDDLE, R * 1.06, 0, Math.PI * 2); g.fill();
    g.strokeStyle = BLUE; g.lineWidth = 2.5; g.beginPath(); g.arc(x, MIDDLE, R * 1.0, -2.3 - Math.PI / 2, 2.3 - Math.PI / 2); g.stroke();
    g.strokeStyle = '#1f3442'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, MIDDLE, R * 0.5, 0, Math.PI * 2); g.stroke();
    face(g, x, MIDDLE, R * 0.98, look);
    g.fillStyle = DIM; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '500 17px system-ui, sans-serif'; g.fillText(name, x, MIDDLE + R * 0.36);
    // Temperature and fuel at their feet.
    for (let i = 0; i < 8; i++) { g.fillStyle = i < (x === LEFT ? 4 : 6) ? '#9fc3d6' : '#22303a'; g.fillRect(x - 35 + i * 9, MIDDLE + R * 0.8, 6, 8); }
    g.fillStyle = DIM; g.font = '600 13px system-ui, sans-serif'; const [low, high] = x === LEFT ? ['C', 'H'] : ['E', 'F']; g.fillText(low, x - 46, MIDDLE + R * 0.8 + 4); g.fillText(high, x + 48, MIDDLE + R * 0.8 + 4);
  }
  return still;
}

/** The big screen: where the road goes and who is on it, and under it the way, the friends and the speed. */
function big(g: CanvasRenderingContext2D, s: DashState): void {
  const [x, y, w, h] = BIG;
  g.fillStyle = '#0a0f14'; g.fillRect(x, y, w, h);
  g.fillStyle = '#121a21'; g.fillRect(x, y, w, 44);
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = INK; g.font = '600 22px system-ui, sans-serif'; g.fillText('Map', x + 20, y + 23);
  g.textAlign = 'right'; g.fillStyle = DIM; g.font = '500 20px system-ui, sans-serif'; g.fillText(wayOf(s), x + w - 20, y + 23);
  map(g, s, x, y + 46, w, 246, '#0e151b', '#566b7c', '#26343f', '#ff6a4d');
  const third = w / 3;
  for (let i = 0; i < 3; i++) {
    g.fillStyle = '#141d25'; g.fillRect(x + i * third + 6, y + 300, third - 12, h - 308);
    g.textAlign = 'center'; g.fillStyle = DIM; g.font = '500 17px system-ui, sans-serif'; g.fillText(i === 0 ? 'Way' : i === 1 ? 'On the road' : 'Speed', x + (i + 0.5) * third, y + 320);
    g.fillStyle = INK; g.font = '600 30px system-ui, sans-serif'; g.fillText(i === 0 ? wayOf(s) : i === 1 ? String(s.count + 1) : `${Math.round(speedOf(s))} ${unitOf(s)}`, x + (i + 0.5) * third, y + 354);
  }
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  g.drawImage(plate(s.mph), DIALS[0], DIALS[1]);
  needle(g, LEFT, MIDDLE, R, s.rpm / 7000, REVS, '#0c0f12');
  needle(g, RIGHT, MIDDLE, R, speedOf(s) / (s.mph ? FULL.mph : FULL.kmh), s.mph ? MPH : KMH, '#0c0f12');
  // Between the dials: gear, speed, the way so far.
  const mid = DIALS[2] / 2, hot = s.rpm > s.redline * 0.93;
  g.fillStyle = '#0a1118'; g.fillRect(mid - 88, 62, 176, 236);
  g.fillStyle = BLUE; g.fillRect(mid - 88, 62, 176, 2); g.fillRect(mid - 88, 296, 176, 2);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = hot ? RED : BLUE; g.font = '700 46px system-ui, sans-serif'; g.fillText(gearOf(s), mid, 97);
  g.fillStyle = '#ffffff'; g.font = '700 82px system-ui, sans-serif'; g.fillText(String(Math.round(speedOf(s))), mid, 171);
  g.fillStyle = DIM; g.font = '500 22px system-ui, sans-serif'; g.fillText(unitOf(s), mid, 224);
  g.fillStyle = INK; g.font = '500 24px system-ui, sans-serif'; g.fillText(wayOf(s), mid, 268);
  if (s.hazard) arrows(g, mid, 34, 60, 20);
  big(g, s);
  // The climate: it is always pleasant in here.
  const [x, y, w, h] = AIR;
  g.fillStyle = '#081016'; g.fillRect(x, y, w, h);
  g.fillStyle = '#8fd0ee'; g.font = '600 30px system-ui, sans-serif'; g.fillText('22°', x + 34, y + 34); g.fillText('22°', x + w - 30, y + 34);
  g.font = '600 15px system-ui, sans-serif'; g.fillText('AUTO', x + w / 2, y + 20);
  for (let i = 0; i < 5; i++) g.fillRect(x + w / 2 - 18 + i * 8, y + 50 - i * 3, 5, 4 + i * 3);
}

export const FORTUNER: CarInside = {
  hands: [(14 * Math.PI) / 180, (166 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [WIDE, HIGH],
  screens: [
    { at: [0.38, 1.1687, 0.6702], width: 0.31, height: 0.126, lean: 0.36, shows: DIALS },
    { at: [0, 1.187, 0.5985], width: 0.196, height: 0.137, lean: 0.17, shows: BIG },
    { at: [0, 1.0336, 0.5762], width: 0.084, height: 0.033, lean: 0.17, shows: AIR },
  ],
  draw,
  mirror: { at: [0.0009, 1.5919, 0.3963], width: 0.238, height: 0.062, turn: 0.24, lean: -0.05 },
  // (As the glass of the model stands: turned to the driver and down a little.)
  doorMirror: { at: [0.931, 1.3105, 0.6575], width: 0.208, height: 0.136, turn: -0.204, lean: -0.087 },
  raise: 0.02, roof: [1.75, 0.6, -1.95, 0.34], sill: 1.25, side: 0.74, glow: null,
};
