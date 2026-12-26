// Sitting in the Ferrari (inside.ts says what each entry means): one display bent round the driver, made of five flat pieces side by side that share one
// picture. In its middle a big round dial for the revs with the gear in it, left of it the map with friends, right of it speed, way and a drawing of the car. And the lights on the steering wheel come on with the revs.
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState, Screen } from './inside';

/** The picture: as wide as the display is when it is unrolled (375 mm). Its upper corners are cut off: the hood over it is round. */
const WIDE = 1280, HIGH = 431, MID = 640, MIDDLE = 218, R = 196, TURN = Math.PI * 2;
const FONT = 'system-ui, sans-serif', INK = '#f3f1ee', DIM = '#8d8f94', RED = '#e8231a', HOT = '#ff3b2a', GOLD = '#ffc21a', LINE = '#6b1512', SKY = '#3fa9f5';

/** Revs up to 9000, from the lower left over the top to the right; red from 8000 on. */
const REVS: DialLook = { marks: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], between: 5, ink: INK, needle: HOT, redFrom: 8 / 9, red: HOT, font: 'italic 700', size: 0.17, from: -2.45, to: 1.45 };
const FROM = -2.45 - Math.PI / 2, SPAN = 3.9;

/** What never changes on the display, drawn once. */
let still: HTMLCanvasElement | null = null;
function plate(): HTMLCanvasElement {
  if (still) return still;
  still = document.createElement('canvas'); still.width = WIDE; still.height = HIGH;
  const g = still.getContext('2d')!;
  g.fillStyle = '#050506'; g.fillRect(0, 0, WIDE, HIGH);
  // A red glow round the dial, and two thin lines that run out to the sides.
  const glow = g.createRadialGradient(MID, MIDDLE, R * 0.86, MID, MIDDLE, R * 1.5); glow.addColorStop(0, 'rgba(170, 18, 12, 0.6)'); glow.addColorStop(1, 'rgba(60, 4, 2, 0)');
  g.fillStyle = glow; g.fillRect(MID - 320, 0, 640, HIGH);
  g.strokeStyle = LINE; g.lineWidth = 3;
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(MID + s * 222, 112); g.lineTo(MID + s * 356, 112); g.lineTo(MID + s * 400, 196); g.lineTo(MID + s * 640, 196); g.stroke(); }
  const dish = g.createRadialGradient(MID, MIDDLE, 20, MID, MIDDLE, R); dish.addColorStop(0, '#17181b'); dish.addColorStop(0.72, '#0b0c0e'); dish.addColorStop(1, '#030304');
  g.fillStyle = dish; g.beginPath(); g.arc(MID, MIDDLE, R, 0, TURN); g.fill();
  g.strokeStyle = '#d6d8dc'; g.lineWidth = 3; g.beginPath(); g.arc(MID, MIDDLE, R + 1, 0, TURN); g.stroke();
  face(g, MID, MIDDLE, R * 0.97, REVS);
  g.fillStyle = DIM; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `500 19px ${FONT}`; g.fillText('rpm x1000', MID + 78, MIDDLE + 132);
  // Headings of the two sides.
  g.font = `600 22px ${FONT}`; g.textAlign = 'right'; g.fillText('Friends', 408, 92);
  car(g, 1180, 312);
  return still;
}

/** The car from above, as the display of the real one shows it: outline in blue, its four tyres. */
function car(g: CanvasRenderingContext2D, x: number, y: number): void {
  const fade = g.createLinearGradient(x, y - 95, x, y + 95); fade.addColorStop(0, '#9fdcff'); fade.addColorStop(0.5, SKY); fade.addColorStop(1, '#125a9c');
  g.strokeStyle = fade; g.lineWidth = 3; g.lineJoin = 'round';
  const half: readonly (readonly [number, number])[] = [[0, -92], [22, -90], [38, -78], [41, -46], [33, -26], [35, 4], [42, 36], [42, 66], [36, 88], [0, 92]];
  g.beginPath(); half.forEach(([a, b], i) => { if (i) g.lineTo(x + a, y + b); else g.moveTo(x + a, y + b); }); for (let i = half.length - 2; i >= 0; i--) g.lineTo(x - half[i][0], y + half[i][1]); g.closePath(); g.stroke();
  g.fillStyle = 'rgba(63, 169, 245, 0.16)'; g.fill();
  g.lineWidth = 2; g.beginPath(); g.moveTo(x - 24, y - 22); g.quadraticCurveTo(x, y - 42, x + 24, y - 22); g.lineTo(x + 18, y + 20); g.lineTo(x - 18, y + 20); g.closePath(); g.stroke();
  g.fillStyle = '#dff3ff'; for (const s of [-1, 1]) for (const [at, high] of [[-60, 30], [50, 36]] as const) { g.beginPath(); g.roundRect(x + s * 45 - 6, y + at - high / 2, 12, high, 4); g.fill(); }
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const share = Math.min(1, Math.max(0, s.rpm / 9000)), hot = s.rpm > s.redline * 0.95;
  g.drawImage(plate(), 0, 0);
  // ---- the dial: a ring of light that grows with the revs, and turns white when it is time to change up; the needle, the gear in the middle.
  g.lineCap = 'butt'; g.lineWidth = 13; g.strokeStyle = hot ? '#ffffff' : share > 0.72 ? GOLD : RED;
  g.beginPath(); g.arc(MID, MIDDLE, R - 9, FROM, FROM + SPAN * share); g.stroke();
  needle(g, MID, MIDDLE, R * 0.99, share, REVS, '#0b0c0e');
  g.fillStyle = '#08090a'; g.beginPath(); g.arc(MID, MIDDLE, 84, 0, TURN); g.fill();
  g.strokeStyle = hot ? HOT : '#3a3c41'; g.lineWidth = hot ? 6 : 3; g.beginPath(); g.arc(MID, MIDDLE, 84, 0, TURN); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = hot ? HOT : INK; g.font = `italic 700 124px ${FONT}`; g.fillText(gearOf(s), MID - 4, MIDDLE + 6);
  // ---- left: the friends as dots in their colours, and the map.
  for (let i = 0; i < 7; i++) { g.fillStyle = i < s.count ? `#${s.others[i].color.toString(16).padStart(6, '0')}` : '#26282c'; g.beginPath(); g.arc(270 + i * 23, 148, 8, 0, TURN); g.fill(); }
  g.save(); g.beginPath(); g.roundRect(14, 212, 424, 206, 12); g.clip(); map(g, s, 14, 212, 424, 206, '#0a0c10', '#7a7f88', '#2a2d33', HOT); g.restore();
  g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.roundRect(14, 212, 424, 206, 12); g.stroke();
  // ---- right: how fast, how far.
  g.textAlign = 'right'; g.fillStyle = INK; g.font = `italic 700 98px ${FONT}`; g.fillText(String(Math.round(speedOf(s))), 1022, 262);
  g.fillStyle = DIM; g.font = `600 26px ${FONT}`; g.fillText(unitOf(s), 1022, 330);
  g.fillStyle = GOLD; g.font = `600 30px ${FONT}`; g.fillText(wayOf(s), 1022, 386);
  if (s.hazard) arrows(g, MID, 30, 220, 17); // (nearer together than on other cars: the piece in the middle is narrow)
}

/** One piece of the display: how far its middle is from that of the whole (m, + left), its place, size, turn, and what it shows. */
const X = 0.3258, piece = (off: number, y: number, z: number, width: number, height: number, turn: number, shows: Screen['shows']): Screen => ({ at: [X + off, y, z], width, height, lean: 0.165, turn, shows });
const SCREENS: readonly Screen[] = [
  piece(0, 0.7543, 0.7683, 0.0905, 0.1263, 0, [486, 0, 308, 431]),
  piece(0.0803, 0.7446, 0.7633, 0.0704, 0.1065, 0.071, [246, 67, 240, 364]), piece(-0.0803, 0.7446, 0.7633, 0.0704, 0.1065, -0.071, [794, 67, 240, 364]),
  piece(0.1505, 0.7246, 0.7513, 0.072, 0.066, 0.21, [0, 206, 246, 225]), piece(-0.1505, 0.7246, 0.7513, 0.072, 0.066, -0.21, [1034, 206, 246, 225]),
];

/** The lights along the top of the steering wheel: the model has them there, dark (tools/models/cars/ferrari.mjs, LIGHTS). */
const SHIFT = [0x2f6bff, 0x2f6bff, 0x2fe04a, 0x2fe04a, 0xffc414, 0xffc414, 0xff2418, 0xff2418, 0xff2418].map((color, i) => ({ at: [(4 - i) * 0.0104, 0.1515 - 0.00012 * (i - 4) ** 2, -0.0251] as const, color }));

export const FERRARI: CarInside = {
  hands: [0, Math.PI], grip: 0.95, lock: 1.9,
  picture: [WIDE, HIGH], screens: SCREENS, draw,
  revLights: { from: 0.6, to: 0.96, wide: 0.0064, high: 0.0048, each: SHIFT },
  mirror: { at: [0, 1.0234, 0.3085], width: 0.247, height: 0.059, turn: 0.001, lean: -0.069 },
  doorMirror: { at: [1.0616, 0.8175, 1.06], width: 0.202, height: 0.112, turn: -0.303, lean: 0.029 },
  // (Whoever sits here is a little smaller: at the height of their eyes the whole display shows through the wheel.)
  raise: -0.025, wipers: 0.05, roof: [1.1, 0.5, -0.5, 0.3], sill: 0.86, side: 0.75, glow: null,
};
