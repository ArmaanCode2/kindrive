// Sitting in the Wrangler (inside.ts says what each entry means): four round dials under one hood (gear, revs, speed, way), and a small screen in a rubber frame in the middle of the
// dash. Its inside is made by hand (tools/models/cars/wranglerInside.mjs): the places of the displays are the ones there (RINGS on DIALS, SCREEN on STACK).
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: two big dials (87 mm), two small ones (53 mm) right of them, one over the other, and under them the screen (164 by 90 mm). */
const WIDE = 836, HIGH = 632, BIG = 316, SMALL = 194;
const REVS = [0, 0, BIG, BIG] as const, SPEED = [320, 0, BIG, BIG] as const, GEAR = [640, 0, SMALL, SMALL] as const, WAY = [640, 200, SMALL, SMALL] as const, TABLET = [0, 322, 564, 310] as const;
const FONT = 'system-ui, sans-serif', INK = '#f1ede2', DIM = '#a59b84', AMBER = '#ff9a2b', HOT = '#ff4a2c', BLACK = '#070706';

const steps = (n: number, by: number): string[] => Array.from({ length: n }, (_, i) => String(i * by));
/** Revs in thousands up to 7: red from 5600 on. */
const RPM: DialLook = { marks: steps(8, 1), between: 5, ink: INK, needle: AMBER, redFrom: 0.8, red: HOT, size: 0.2, font: '700' };
/** A number every 40 km/h (20 mph): more of them would run together on so small a dial. */
const KMH: DialLook = { marks: steps(7, 40), between: 4, ink: INK, needle: AMBER, size: 0.18, font: '700' }, MPH: DialLook = { marks: steps(8, 20), between: 4, ink: INK, needle: AMBER, size: 0.18, font: '700' };
const FULL = { kmh: 240, mph: 140 } as const;
/** Once round for ten kilometres (or miles), like a clock. (No numbers at its foot: there stands the whole way.) */
const TRIP: DialLook = { marks: ['0', '1', '2', '3', '', '', '', '7', '8', '9', ''], between: 2, ink: INK, needle: AMBER, size: 0.2, font: '700', from: 0, to: Math.PI * 2 };
const GEARS = ['R', '1', '2', '3', '4', '5', '6'] as const;
/** Where a gear stands on its dial, rad from straight up. */
const gearAt = (i: number): number => -2.1 + i * 0.7;

/** What never changes, drawn once for each unit. */
const plates: [HTMLCanvasElement | null, HTMLCanvasElement | null] = [null, null];
function plate(mph: boolean): HTMLCanvasElement {
  const made = plates[mph ? 1 : 0]; if (made) return made;
  const c = plates[mph ? 1 : 0] = document.createElement('canvas'); c.width = WIDE; c.height = HIGH;
  const g = c.getContext('2d')!;
  g.fillStyle = BLACK; g.fillRect(0, 0, WIDE, HIGH); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [x, y, w] of [REVS, SPEED, GEAR, WAY]) {
    const mx = x + w / 2, my = y + w / 2, r = w / 2, dish = g.createRadialGradient(mx, my, r * 0.2, mx, my, r); dish.addColorStop(0, '#1b1a17'); dish.addColorStop(0.75, '#0f0e0c'); dish.addColorStop(1, '#050504');
    g.fillStyle = dish; g.beginPath(); g.arc(mx, my, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#4a3a22'; g.lineWidth = w * 0.006; g.beginPath(); g.arc(mx, my, r * 0.5, 0, Math.PI * 2); g.stroke();
  }
  const at = ([x, y, w]: readonly [number, number, number, number]): [number, number, number] => [x + w / 2, y + w / 2, w * 0.475];
  { const [x, y, r] = at(REVS); face(g, x, y, r, RPM); g.fillStyle = DIM; g.font = `600 17px ${FONT}`; g.fillText('x1000 rpm', x, y + r * 0.42); }
  { const [x, y, r] = at(SPEED); face(g, x, y, r, mph ? MPH : KMH); }
  { const [x, y, r] = at(WAY); face(g, x, y, r, TRIP); }
  // The screen: height lines of a map as its ground, darker where the tiles are.
  const [x, y, w, h] = TABLET, ground = g.createLinearGradient(x, y, x + w, y + h); ground.addColorStop(0, '#15130e'); ground.addColorStop(1, '#0d0c09'); g.fillStyle = ground; g.fillRect(x, y, w, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = 'rgba(206, 164, 92, 0.13)'; g.lineWidth = 2;
  for (const [cx, cy, n] of [[x + 40, y + h + 30, 9], [x + w - 60, y - 20, 7]] as const) for (let i = 1; i <= n; i++) { g.beginPath(); for (let k = 0; k <= 60; k++) { const a = (k / 60) * Math.PI * 2, r = i * 34 * (1 + 0.16 * Math.sin(a * 3 + i * 0.4) + 0.08 * Math.sin(a * 5)); if (k) g.lineTo(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r); else g.moveTo(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r); } g.stroke(); }
  g.restore();
  return c;
}

/** The screen: on the driver's side what one wants to read quickly, on the other side, where no arm is before it, the road and the friends on it. */
const TILES = ['Speed', 'Way', 'Friends'] as const, LEFT = 176;
function tablet(g: CanvasRenderingContext2D, s: DashState): void {
  const [x, y, w, h] = TABLET, high = (h - 32) / 3 - 6;
  for (let i = 0; i < 3; i++) {
    const top = y + 14 + i * (high + 8);
    g.fillStyle = 'rgba(8, 7, 5, 0.82)'; g.beginPath(); g.roundRect(x + 14, top, LEFT, high, 8); g.fill(); g.fillStyle = AMBER; g.fillRect(x + 14, top + 12, 5, high - 24);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = DIM; g.font = `600 21px ${FONT}`; g.fillText(TILES[i], x + 30, top + 21);
    g.fillStyle = INK; g.font = `800 ${i === 1 ? 34 : 48}px ${FONT}`; g.fillText(i === 0 ? String(Math.round(speedOf(s))) : i === 1 ? wayOf(s) : String(s.count), x + 30, top + high - 28, LEFT - 26);
    if (i === 0) { g.textAlign = 'right'; g.fillStyle = DIM; g.font = `600 20px ${FONT}`; g.fillText(unitOf(s), x + LEFT + 4, top + high - 22); }
  }
  const mx = x + LEFT + 26, mw = w - LEFT - 40;
  g.save(); g.beginPath(); g.roundRect(mx, y + 14, mw, h - 28, 10); g.clip();
  map(g, s, mx, y + 14, mw, h - 28, '#17140d', '#a08a5c', '#3d3421', AMBER);
  g.fillStyle = 'rgba(8, 7, 5, 0.72)'; g.fillRect(mx, y + 14, mw, 38); g.restore();
  g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = INK; g.font = `700 24px ${FONT}`; g.fillText('Trail', mx + 14, y + 34);
  g.textAlign = 'right'; g.fillStyle = s.hazard ? AMBER : DIM; g.font = `600 21px ${FONT}`; g.fillText(s.hazard ? 'Hazard lights' : s.mph ? '0.6 mi ahead' : '1 km ahead', mx + mw - 14, y + 34);
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  g.drawImage(plate(s.mph), 0, 0);
  const r = BIG * 0.475, hot = s.rpm > s.redline * 0.95;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // Speed: in numbers at the foot of its dial, and the needle.
  { const x = SPEED[0] + BIG / 2, y = SPEED[1] + BIG / 2; g.fillStyle = INK; g.font = `700 46px ${FONT}`; g.fillText(String(Math.round(speedOf(s))), x, y + r * 0.62); g.fillStyle = DIM; g.font = `600 17px ${FONT}`; g.fillText(unitOf(s), x, y + r * 0.86); needle(g, x, y, r, speedOf(s) / (s.mph ? FULL.mph : FULL.kmh), s.mph ? MPH : KMH, '#2a2822'); }
  { const x = REVS[0] + BIG / 2, y = REVS[1] + BIG / 2; if (s.hazard) arrows(g, x, y + r * 0.7, 34, 17); needle(g, x, y, r, s.rpm / 7000, RPM, '#2a2822'); }
  // Gear: all of them round the edge, the one that is in lit, and big in the middle.
  { const x = GEAR[0] + SMALL / 2, y = GEAR[1] + SMALL / 2, q = SMALL * 0.375, now = s.gear < 0 ? 0 : s.gear > 0 ? Math.min(6, s.gear) : -1; // (none is lit while no gear is in)
    for (let i = 0; i < GEARS.length; i++) { const a = gearAt(i), u = x + Math.sin(a) * q, v = y - Math.cos(a) * q; if (i === now) { g.fillStyle = hot ? HOT : AMBER; g.beginPath(); g.arc(u, v, 17, 0, Math.PI * 2); g.fill(); } g.fillStyle = i === now ? '#120d04' : DIM; g.font = `700 22px ${FONT}`; g.fillText(GEARS[i], u, v + 1); }
    g.fillStyle = hot ? HOT : INK; g.font = `800 72px ${FONT}`; g.fillText(gearOf(s), x, y + 4); }
  // Way: a hand that goes round once in ten, and the whole of it below.
  { const x = WAY[0] + SMALL / 2, y = WAY[1] + SMALL / 2, far = Math.max(0, s.distanceKm) * (s.mph ? 0.621371 : 1); needle(g, x, y, SMALL * 0.475 * 0.8, (far % 10) / 10, TRIP, '#2a2822'); g.fillStyle = BLACK; g.beginPath(); g.roundRect(x - 50, y + 27, 100, 30, 5); g.fill(); g.fillStyle = INK; g.font = `700 22px ${FONT}`; g.fillText(wayOf(s), x, y + 43, 96); }
  tablet(g, s);
}

/** A dial of `size` metres in its ring: (u, v) to the right and up on the plate of the dials, which leans 0.26; `out`: so far before it. */
const dial = (u: number, v: number, size: number, shows: readonly [number, number, number, number], out = 0): CarInside['screens'][number] => ({ at: [0.385 - u, 1.2628 + v * 0.9664 + out * 0.2571, 0.3971 + v * 0.2571 - out * 0.9664], width: size, height: size, lean: 0.26, shows });

export const WRANGLER: CarInside = {
  hands: [(12 * Math.PI) / 180, (168 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [WIDE, HIGH],
  screens: [dial(-0.124, -0.035, 0.053, GEAR, 0.008), dial(-0.0485, -0.003, 0.087, REVS), dial(0.0485, -0.003, 0.087, SPEED), dial(0.124, -0.035, 0.053, WAY, 0.008), { at: [0, 1.2244, 0.3206], width: 0.164, height: 0.09, lean: 0.1, shows: TABLET }],
  draw,
  // The glass of the inner mirror lies in the frame made for it; the outer ones as in the model.
  mirror: { at: [0.0004, 1.6019, 0.2605], width: 0.226, height: 0.055, turn: 0.24, lean: -0.05 },
  doorMirror: { at: [0.883, 1.3325, 0.3], width: 0.151, height: 0.149, turn: -0.312, lean: 0.044 },
  raise: 0.02, wipers: 0.12, roof: [1.8, 0.64, -1.62, 0.36], sill: 1.27, side: 0.78, glow: null,
};
