// Sitting in the Scorpio (inside.ts says what each entry means): two round dials with a colour screen between them, as in the real one,
// and the map on the screen in the middle of the dash.
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: the dials (310 by 122 mm) on the left, the screen in the middle of the car (174 by 105 mm) right of them. */
const WIDE = 1464, HIGH = 352, DIALS = [0, 0, 896, 352] as const, BIG = [904, 0, 560, 337] as const;
/** Middles and radius of the two dials: 96.5 mm from the middle, 92 mm wide. */
const LEFT = 169, RIGHT = 727, MIDDLE = 181, MID = 448, R = 132;
const INK = '#eef3f6', RING = '#8fc4d6', DIM = '#8496a1', HOT = '#ff4530';

const steps = (n: number, by: number): string[] => Array.from({ length: n }, (_, i) => String(i * by));
/** Revs in thousands up to 7 as on the real dial; this diesel is red from 5600 on. */
const REVS: DialLook = { marks: steps(8, 1), between: 5, ink: INK, needle: '#bfe6f2', redFrom: 0.8, red: HOT, size: 0.2, font: '600' };
const KMH: DialLook = { marks: steps(12, 20), between: 4, ink: INK, needle: '#bfe6f2', size: 0.15, font: '600' }, MPH: DialLook = { marks: steps(8, 20), between: 4, ink: INK, needle: '#bfe6f2', size: 0.17, font: '600' };
const FULL = { kmh: 220, mph: 140 } as const;

/** What does not change on the dials, drawn once for each unit. */
let still: HTMLCanvasElement | null = null, stillMph = false;
function plate(mph: boolean): HTMLCanvasElement {
  if (still && stillMph === mph) return still;
  still ??= document.createElement('canvas'); stillMph = mph; still.width = DIALS[2]; still.height = DIALS[3];
  const g = still.getContext('2d')!;
  g.fillStyle = '#030405'; g.fillRect(0, 0, DIALS[2], DIALS[3]);
  // The screen between the dials, with a bent line of red light next to each of them.
  const back = g.createLinearGradient(0, 40, 0, 320); back.addColorStop(0, '#0b0e12'); back.addColorStop(1, '#040506');
  g.fillStyle = back; g.fillRect(LEFT + 70, 46, RIGHT - LEFT - 140, 268);
  for (const s of [-1, 1]) {
    const x = s < 0 ? LEFT : RIGHT, from = s < 0 ? -0.62 : Math.PI - 0.62;
    g.lineWidth = 7; g.strokeStyle = '#4a1510'; g.beginPath(); g.arc(x, MIDDLE, R + 15, from, from + 1.24); g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = '#d8532f'; g.beginPath(); g.arc(x, MIDDLE, R + 16, from, from + 1.24); g.stroke();
  }
  g.fillStyle = '#1b242b'; g.fillRect(MID - 92, 86, 184, 2); g.fillRect(MID - 92, 244, 184, 2);
  for (const [x, look, name] of [[LEFT, REVS, 'x1000 rpm'], [RIGHT, mph ? MPH : KMH, mph ? 'mph' : 'km/h']] as const) {
    g.fillStyle = '#020303'; g.beginPath(); g.arc(x, MIDDLE, R + 8, 0, Math.PI * 2); g.fill();
    const dish = g.createRadialGradient(x, MIDDLE, R * 0.2, x, MIDDLE, R); dish.addColorStop(0, '#0c1115'); dish.addColorStop(0.8, '#07090b'); dish.addColorStop(1, '#0e171c');
    g.fillStyle = dish; g.beginPath(); g.arc(x, MIDDLE, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = RING; g.lineWidth = 6; g.beginPath(); g.arc(x, MIDDLE, R + 3, 0, Math.PI * 2); g.stroke();
    face(g, x, MIDDLE, R * 0.98, look);
    g.fillStyle = DIM; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '500 15px system-ui, sans-serif'; g.fillText(name, x, MIDDLE + R * 0.4);
  }
  // Fuel and temperature at the foot of the screen.
  g.font = '600 15px system-ui, sans-serif';
  for (const [x, low, high, n] of [[MID - 86, 'E', 'F', 5], [MID + 38, 'C', 'H', 4]] as const) {
    g.fillStyle = DIM; g.fillText(low, x - 8, 296); g.fillText(high, x + 56, 296);
    for (let i = 0; i < 7; i++) { g.fillStyle = i < n ? '#dfe7ea' : '#2a333a'; g.fillRect(x + 4 + i * 6.4, 292, 5, 7); }
  }
  return still;
}

/** The screen in the middle: a line on top, the map with everybody on it, and three fields under it in the colours of this car's own menu. */
const FIELDS = [['Way', '#0e4f63'], ['Friends', '#173f74'], ['Speed', '#4a2769']] as const;
function big(g: CanvasRenderingContext2D, s: DashState): void {
  const [x, y, w, h] = BIG, third = w / 3;
  g.fillStyle = '#05070a'; g.fillRect(x, y, w, h);
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = INK; g.font = '600 21px system-ui, sans-serif'; g.fillText('Map', x + 18, y + 20);
  g.textAlign = 'right'; g.fillStyle = DIM; g.font = '500 19px system-ui, sans-serif'; g.fillText(wayOf(s), x + w - 18, y + 20);
  map(g, s, x, y + 38, w, 212, '#0a1015', '#5a6d7c', '#202c35', '#ff7a4a');
  for (let i = 0; i < 3; i++) {
    const at = x + i * third;
    g.fillStyle = FIELDS[i][1]; g.fillRect(at + 5, y + 256, third - 10, h - 264);
    g.textAlign = 'center'; g.fillStyle = '#b9c8d2'; g.font = '500 16px system-ui, sans-serif'; g.fillText(FIELDS[i][0], at + third / 2, y + 273);
    g.fillStyle = '#ffffff'; g.font = '600 28px system-ui, sans-serif'; g.fillText(i === 0 ? wayOf(s) : i === 1 ? String(s.count) : `${Math.round(speedOf(s))} ${unitOf(s)}`, at + third / 2, y + 305);
  }
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const hot = s.rpm > s.redline * 0.95;
  g.drawImage(plate(s.mph), DIALS[0], DIALS[1]);
  needle(g, LEFT, MIDDLE, R, s.rpm / 7000, REVS, '#5d7d8a');
  needle(g, RIGHT, MIDDLE, R, speedOf(s) / (s.mph ? FULL.mph : FULL.kmh), s.mph ? MPH : KMH, '#5d7d8a');
  // Between the dials: the way, the speed, how hard the engine works, the gear.
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = INK; g.font = '500 22px system-ui, sans-serif'; g.fillText(wayOf(s), MID, 68);
  g.fillStyle = '#ffffff'; g.font = '700 78px system-ui, sans-serif'; g.fillText(String(Math.round(speedOf(s))), MID, 136);
  g.fillStyle = DIM; g.font = '500 20px system-ui, sans-serif'; g.fillText(unitOf(s), MID, 186);
  g.fillStyle = '#152028'; g.fillRect(MID - 80, 212, 160, 12);
  g.fillStyle = hot ? HOT : '#3f8fe0'; g.fillRect(MID - 80, 212, 160 * Math.min(1, Math.max(0, s.rpm / s.redline)), 12);
  g.fillStyle = hot ? HOT : '#ffffff'; g.font = '700 32px system-ui, sans-serif'; g.fillText(gearOf(s), MID, 268);
  if (s.hazard) arrows(g, MID, 28, 60, 17);
  big(g, s);
}

export const SCORPIO: CarInside = {
  hands: [(14 * Math.PI) / 180, (166 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [WIDE, HIGH],
  screens: [
    { at: [0.39, 1.2038, 0.7035], width: 0.31, height: 0.122, lean: 0.419, shows: DIALS },
    { at: [0, 1.1857, 0.5768], width: 0.174, height: 0.1047, lean: 0.353, shows: BIG },
  ],
  draw,
  // Mirrors: right before the model's own glass.
  mirror: { at: [0, 1.5615, 0.4587], width: 0.218, height: 0.06, turn: 0, lean: 0.024 },
  doorMirror: { at: [0.9732, 1.3127, 0.5776], width: 0.174, height: 0.152, turn: -0.395 },
  raise: 0, roof: [1.72, 0.55, -1.85, 0.42], sill: 1.23, side: 0.79, glow: null,
};
