// Sitting in the M4 (inside.ts says what each entry means): its two displays show what the model's own picture of them shows, but alive. Instruments behind the wheel: a bent scale
// on each side, the speed on the left and the revs on the right, between them gear and speed. The wide screen in the dash: the model's menu, and beside it the map with the friends.
import { arrows, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { CarInside, DashState } from './inside';

const FONT = 'px "Bahnschrift", "Segoe UI", system-ui, sans-serif', INK = '#f2f4f6', LINE = '#aeb9c4', RED = '#e0101c';
/** Places are those of the model's picture, drawn three times as large as it is. How much of that each display shows, and how it lies in ours. */
const DIALS = { x: 19, y: 12, wide: 1486, high: 537, k: 1000 / 1486 }, SCREEN = { x: 0, y: 569, wide: 1083, high: 435, k: 700 / 1083 };
const HIGH = Math.round(DIALS.high * DIALS.k), TOP = HIGH + 10, LOW = Math.round(SCREEN.high * SCREEN.k), W = 1024, H = TOP + LOW;
/** Where the road is drawn on the screen in the dash, in our picture. */
const MAP = { x: 268, y: TOP + 42, wide: 424, high: 182 } as const;
/** The outer and the inner edge of the left scale, from the bottom up; the right one is its mirror image. */
const OUT = [[476, 470], [444, 402], [412, 330], [397, 268], [412, 210], [446, 158], [514, 84]] as const, IN = [[504, 463], [478, 398], [458, 330], [452, 268], [462, 210], [486, 158], [528, 104]] as const;
const MIDDLE = 752;
/** The scales end at 8000 a minute, and at so many km/h or mph; the engine is not to turn faster than this share. */
const REVS = 8000, FASTEST = [320, 200] as const, FROM_RED = 0.9;

const at = (l: readonly (readonly [number, number])[], t: number, side: 1 | -1): [number, number] => {
  const k = Math.min(l.length - 1.0001, Math.max(0, t * (l.length - 1))), i = Math.floor(k), f = k - i, x = l[i][0] + (l[i + 1][0] - l[i][0]) * f;
  return [side > 0 ? x : 2 * MIDDLE - x, l[i][1] + (l[i + 1][1] - l[i][1]) * f];
};
/** The band of a scale from its start to `share` of it. */
function band(g: CanvasRenderingContext2D, share: number, side: 1 | -1): void {
  const n = 6, end = Math.min(1, Math.max(0.03, share)); g.beginPath();
  for (let i = 0; i <= n; i++) { const [x, y] = at(OUT, (end * i) / n, side); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  for (let i = n; i >= 0; i--) { const [x, y] = at(IN, (end * i) / n, side); g.lineTo(x, y); }
  g.closePath(); g.fill();
}
/** Letters as wide as those of the car. */
function wide(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, weight = 700, stretch = 1.28): void {
  g.save(); g.translate(x, y); g.scale(stretch, 1); g.fillStyle = color; g.font = `${weight} ${size}${FONT}`; g.fillText(text, 0, 0); g.restore();
}
const text = (g: CanvasRenderingContext2D, what: string, x: number, y: number, size: number, color = INK, weight = 400): void => { g.fillStyle = color; g.font = `${weight} ${size}${FONT}`; g.fillText(what, x, y); };
/** Three slanted stripes, light blue, dark blue and red, `wide` across. */
function stripes(g: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  for (const [i, c] of ['#6fb4e6', '#1c4fa0', '#d3202b'].entries()) { const u = x + i * size * 0.42; g.fillStyle = c; g.beginPath(); g.moveTo(u, y + size / 2); g.lineTo(u + size * 0.5, y - size / 2); g.lineTo(u + size * 0.92, y - size / 2); g.lineTo(u + size * 0.42, y + size / 2); g.fill(); }
}
const place = (g: CanvasRenderingContext2D, p: typeof DIALS, top: number): void => g.setTransform(p.k, 0, 0, p.k, -p.x * p.k, top - p.y * p.k);

/** What never changes on both displays, drawn once for each unit of speed. */
const still: (HTMLCanvasElement | undefined)[] = [];
function plate(mph: boolean): HTMLCanvasElement {
  const have = still[+mph]; if (have) return have;
  const c = (still[+mph] = document.createElement('canvas')); c.width = W; c.height = H;
  const g = c.getContext('2d')!; g.fillStyle = '#020204'; g.fillRect(0, 0, W, H); place(g, DIALS, 0); g.lineJoin = g.lineCap = 'round';
  for (const side of [1, -1] as const) {
    const x = (v: number): number => (side > 0 ? v : 2 * MIDDLE - v);
    // ---- the dark blue field beside the scale, with its thin edge.
    const blue = g.createLinearGradient(x(110), 0, x(440), 0); blue.addColorStop(0, '#04070f'); blue.addColorStop(0.6, '#070d1d'); blue.addColorStop(1, '#03050a');
    const field = (): void => { g.beginPath(); g.moveTo(x(480), 95); g.lineTo(x(400), 97); g.bezierCurveTo(x(290), 105, x(245), 128, x(200), 172); g.bezierCurveTo(x(140), 225, x(100), 245, x(110), 290); g.bezierCurveTo(x(118), 330, x(160), 395, x(185), 425); g.bezierCurveTo(x(200), 443, x(220), 445, x(260), 445); g.lineTo(x(430), 445); };
    field(); g.lineTo(x(397), 268); g.fillStyle = blue; g.fill(); field(); g.strokeStyle = '#4c5b68'; g.lineWidth = 2; g.stroke();
    // ---- the scale: its two edges, lines and numbers.
    g.fillStyle = '#0b1526'; band(g, 1, side);
    for (const [l, thick] of [[OUT, 4], [IN, 2]] as const) { g.strokeStyle = LINE; g.lineWidth = thick; g.beginPath(); for (let i = 0; i <= 40; i++) { const [a, b] = at(l, i / 40, side); if (i) g.lineTo(a, b); else g.moveTo(a, b); } g.stroke(); }
    g.strokeStyle = RED; g.lineWidth = 7; g.beginPath(); if (side < 0) for (let i = 0; i <= 6; i++) { const [a, b] = at(OUT, FROM_RED + (i / 6) * (1 - FROM_RED), side); if (i) g.lineTo(a, b); else g.moveTo(a, b); } g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, [a, b] = at(OUT, t, side), [e, f] = at(IN, t, side), part = i % 2 ? 0.35 : 0.6; g.strokeStyle = INK; g.lineWidth = i % 2 ? 3 : 4; g.beginPath(); g.moveTo(a, b); g.lineTo(a + (e - a) * part, b + (f - b) * part); g.stroke();
      if (i % 2) continue;
      const name = side < 0 ? String(i) : String((FASTEST[+mph] * i) / 8), out = side < 0 ? 24 : 16 + 9 * name.length; wide(g, name, e + side * out, f - (i === 8 ? 8 : 0), side < 0 ? 31 : 27, side < 0 && t > FROM_RED ? '#ff4a4a' : INK);
    }
  }
  // ---- the ring that shows how hard one brakes or corners, at rest.
  g.strokeStyle = '#38424c'; g.lineWidth = 3; for (const r of [96, 61]) { g.beginPath(); g.arc(265, 283, r, 0, Math.PI * 2); g.stroke(); }
  g.lineWidth = 2; g.beginPath(); g.moveTo(165, 283); g.lineTo(378, 283); g.moveTo(265, 180); g.lineTo(265, 405); g.stroke(); g.fillStyle = '#ff2030'; g.beginPath(); g.arc(265, 283, 7, 0, Math.PI * 2); g.fill();
  text(g, '1.2 g', 270, 194, 19, '#aab2ba'); text(g, '0.8 g', 270, 228, 19, '#aab2ba');
  // ---- how engine, dampers, steering and gears are set.
  g.textAlign = 'left';
  for (const [i, [name, bars, lit]] of ([['SPORT PLUS', 3, 2], ['SPORT PLUS', 3, 2], ['SPORT', 2, 1], ['SPORT', 2, 1]] as const).entries()) {
    const y = 217 + i * 45; text(g, name, 1168, y, 23, '#dfe3e8', 600); for (let b = 0; b < bars; b++) { g.fillStyle = b === lit ? '#d1121e' : '#59626b'; g.fillRect(1168 + b * 66, y + 19, 60, 5); }
    g.strokeStyle = '#9aa3ab'; g.lineWidth = 3; g.beginPath(); if (i === 1) { g.moveTo(1130, y - 9); g.lineTo(1151, y + 11); } else g.arc(1140, y + 2, 10, 0, Math.PI * 2); g.stroke();
  }
  // ---- fuel on the left, how warm the engine is on the right.
  for (const [x, way, name] of [[60, 1, ['1', '1/2', '0']], [1452, -1, ['H', '', 'C']]] as const) {
    g.strokeStyle = LINE; g.lineWidth = 4; g.beginPath(); g.moveTo(x + way * 16, 348); g.bezierCurveTo(x - way * 6, 385, x + way * 30, 480, x + way * 100, 489); g.stroke();
    g.strokeStyle = way > 0 ? '#6f9cc4' : '#c9d3dc'; g.lineWidth = 11; g.beginPath(); g.moveTo(x + way * (way > 0 ? 16 : 48), way > 0 ? 392 : 442); g.bezierCurveTo(x + way * 26, 425, x + way * 62, 470, x + way * 96, 474); g.stroke();
    g.strokeStyle = RED; g.lineWidth = 6; g.beginPath(); g.moveTo(x + way * 14, way > 0 ? 391 : 350); g.lineTo(x + way * 54, way > 0 ? 386 : 354); g.stroke();
    g.textAlign = 'center'; for (const [i, n] of name.entries()) text(g, n, x + way * [37, 64, way > 0 ? 104 : 112][i], [360, 416, 457][i], 25, '#c3cad1');
  }
  // ---- the middle: the car's name, the line between gear and speed.
  stripes(g, 706, 143, 27); g.textAlign = 'left'; g.save(); g.translate(748, 144); g.transform(1.3, 0, -0.35, 1, 0, 0); g.fillStyle = '#cfd4d9'; g.font = `800 31${FONT}`; g.fillText('M4', 0, 0); g.restore();
  g.strokeStyle = '#76808a'; g.lineWidth = 3; g.beginPath(); g.moveTo(610, 319); g.lineTo(892, 319); g.stroke(); g.strokeStyle = INK; g.lineWidth = 6; g.beginPath(); g.moveTo(570, 317); g.lineTo(606, 319); g.moveTo(896, 319); g.lineTo(934, 317); g.stroke();
  text(g, unitOf({ mph } as DashState), 866, 357, 30, '#c9d0d6'); g.textAlign = 'center'; text(g, '1/min x1000', 1100, 462, 22, '#46525f'); text(g, '4WD', 966, 531, 26, INK, 600); text(g, mph ? '+70°F' : '+21°C', 1214, 533, 30, '#d5dade');
  // ---- the screen in the dash: the menu on the left, the line over the map.
  place(g, SCREEN, TOP); g.fillStyle = '#030305'; g.fillRect(0, 569, 1083, 435); g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillStyle = '#1d1f23'; g.fillRect(41, 627, 338, 341); const lit = g.createLinearGradient(0, 684, 0, 745); lit.addColorStop(0, '#6b0c0e'); lit.addColorStop(0.5, '#2a0709'); lit.addColorStop(1, '#6b0c0e'); g.fillStyle = lit; g.fillRect(41, 685, 338, 58);
  g.fillStyle = '#b3171b'; g.fillRect(41, 684, 338, 3); g.fillRect(41, 741, 338, 3); g.fillStyle = '#e8ebee'; g.fillRect(100, 621, 283, 4); g.fillRect(41, 623, 50, 4); g.fillStyle = '#d0d4d8'; g.fillRect(379, 627, 4, 285); g.fillStyle = '#7a8288'; g.fillRect(415, 621, 655, 3);
  g.fillStyle = INK; g.beginPath(); g.moveTo(64, 591); g.lineTo(76, 602); g.lineTo(73, 602); g.lineTo(73, 612); g.lineTo(55, 612); g.lineTo(55, 602); g.lineTo(52, 602); g.fill();
  for (const [i, name] of ['Driving information', 'M menu', 'Vehicle status', 'Settings', 'Driver profiles', "Owner's Manual"].entries()) {
    const y = 659 + i * 56.3; text(g, name, 101, y, 28, '#d6dade'); if (i > 1) { g.fillStyle = '#34373c'; g.fillRect(50, y - 29, 318, 2); }
    if (i === 1) { stripes(g, 48, y, 18); continue; } g.strokeStyle = '#aab1b7'; g.lineWidth = 3; g.beginPath(); if (i === 5 || i === 2) g.rect(53, y - 8, 27, i === 5 ? 18 : 12); else g.arc(66, y, 12, 0, Math.PI * 2); g.stroke();
  }
  g.strokeStyle = '#c51a1f'; g.lineWidth = 4; g.beginPath(); g.moveTo(388, 785); g.lineTo(396, 794); g.lineTo(388, 803); g.moveTo(737, 605); g.lineTo(746, 597); g.lineTo(755, 605); g.stroke(); text(g, 'FM 87.7', 796, 602, 25, '#b9bfc5');
  g.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

let minute = -1, clock = '';
/** The time of day, made anew once a minute. */
function time(): string {
  const now = Math.floor(Date.now() / 60000);
  if (now !== minute) { minute = now; const d = new Date(), h = d.getHours(); clock = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; }
  return clock;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const revs = Math.min(1, Math.max(0, s.rpm / REVS)), speed = Math.max(0, speedOf(s)), high = s.rpm > s.redline * 0.96;
  g.drawImage(plate(s.mph), 0, 0); place(g, DIALS, 0); g.lineCap = 'butt'; g.lineJoin = 'round';
  // ---- both scales as far as they are lit, red and brightest at their end.
  for (const side of [1, -1] as const) {
    const share = Math.max(0.05, Math.min(1, side > 0 ? speed / FASTEST[+s.mph] : revs)), [x, y] = at(OUT, share, side), [u, v] = at(IN, share, side), glow = g.createLinearGradient(0, 470, 0, y);
    glow.addColorStop(0, 'rgba(120,130,140,0.65)'); glow.addColorStop(0.25, 'rgba(90,10,18,0.55)'); glow.addColorStop(1, high && side < 0 ? 'rgba(255,70,60,0.95)' : 'rgba(205,14,26,0.95)'); g.fillStyle = glow; band(g, share, side);
    g.strokeStyle = high && side < 0 ? '#ffffff' : '#ff2a30'; g.lineWidth = 8; g.beginPath(); g.moveTo(x, y); g.lineTo(u, v); g.stroke();
  }
  // ---- between them the gear, the speed; below the way and the time.
  g.textAlign = 'center'; g.textBaseline = 'middle';
  wide(g, gearOf(s), MIDDLE, 268, 104, high ? '#ff3b3b' : '#ffffff'); wide(g, String(Math.round(speed)), MIDDLE, 374, 70, '#ffffff', 700, 1.15);
  if (s.hazard) arrows(g, MIDDLE, 205, 96, 24);
  text(g, wayOf(s), 224, 519, 31, INK, 600); text(g, time(), 404, 519, 30, '#d5dade');
  // ---- in the dash: the road ahead with the friends on it, and who is there.
  place(g, SCREEN, TOP); g.textAlign = 'right'; text(g, time(), 1062, 602, 25, '#b9bfc5');
  g.setTransform(1, 0, 0, 1, 0, 0); map(g, s, MAP.x, MAP.y, MAP.wide, MAP.high, '#050608', '#6d757d', '#23282e', '#e0202a');
  for (let i = 0; i < s.count; i++) { g.fillStyle = `#${s.others[i].color.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(MAP.x + 22 + i * 26, TOP + 246, 8, 0, Math.PI * 2); g.fill(); }
}

export const M4: CarInside = {
  hands: [(16 * Math.PI) / 180, (164 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [W, H],
  // (Half a millimetre before the model's own glass.)
  screens: [{ at: [0.3662, 0.8655, 0.5963], width: 0.2844, height: 0.1066, lean: 0.302, shows: [0, 0, 1000, HIGH] }, { at: [0.0042, 0.8674, 0.5248], width: 0.2576, height: 0.1005, lean: 0.367, turn: -0.143, shows: [0, TOP, 700, LOW] }],
  draw,
  mirror: { at: [0, 1.1492, 0.3417], width: 0.237, height: 0.0566, turn: 0, lean: -0.021 },
  // (Less than nothing: its glass faces inwards, to the driver.)
  doorMirror: { at: [0.9232, 0.9664, 0.459], width: 0.166, height: 0.1115, turn: -0.331, lean: 0.037 },
  raise: 0, wipers: 0.11, roof: [1.25, 0.58, -1.12, 0.27], sill: 0.92, side: 0.76, glow: null,
};
