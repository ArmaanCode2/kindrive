// Sitting in the Alto (inside.ts says what each entry means): one round speedometer over an amber display, as in the real one, with the
// revs in the wing left of it and the gear in the right one; and the map on the colour screen in the middle of the dash.
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: the dials (262 by 115 mm) on the left, the screen in the middle of the car (199 by 113 mm) right of them. */
const WIDE = 1434, HIGH = 364, DIALS = [0, 0, 786, 346] as const, TABLET = [794, 0, 640, 363] as const;
/** Middle and radius of the speedometer; the amber display at its foot; the wings beside it, from their outer end inward. */
const MID = 392, MIDDLE = 204, R = 152, BOX = { x: 317, y: 252, w: 150, h: 70 } as const, WING = { out: 46, in: 212, top: 168, foot: 266 } as const;
const FONT = 'system-ui, sans-serif', INK = '#eef2f4', DIM = '#8b949b', AMBER = '#ffa02a', HOT = '#ff4430';

const KMH: DialLook = { marks: ['0', '40', '80', '120', '160', '200', '240'], between: 4, ink: INK, needle: '#ff3b2a', size: 0.2, font: '600', from: -1.95, to: 1.95 };
const MPH: DialLook = { ...KMH, marks: ['0', '20', '40', '60', '80', '100', '120', '140'], size: 0.18 };
const FULL = { kmh: 240, mph: 140 } as const, REV_BARS = 14;

/** What never changes on the dials, drawn once for each unit. */
const plates: [HTMLCanvasElement | null, HTMLCanvasElement | null] = [null, null];
function plate(mph: boolean): HTMLCanvasElement {
  const made = plates[mph ? 1 : 0]; if (made) return made;
  const c = plates[mph ? 1 : 0] = document.createElement('canvas'); c.width = DIALS[2]; c.height = DIALS[3];
  const g = c.getContext('2d')!;
  g.fillStyle = '#060708'; g.fillRect(0, 0, DIALS[2], DIALS[3]);
  // The wings: a little lighter.
  for (const s of [-1, 1]) {
    const shade = g.createLinearGradient(MID + s * 150, 0, MID + s * 360, 0); shade.addColorStop(0, '#14171a'); shade.addColorStop(1, '#08090a');
    g.fillStyle = shade; g.fillRect(s < 0 ? 26 : MID + 150, 130, 220, 190);
  }
  const dish = g.createRadialGradient(MID, MIDDLE, R * 0.15, MID, MIDDLE, R + 8); dish.addColorStop(0, '#191d21'); dish.addColorStop(0.78, '#0c0e10'); dish.addColorStop(1, '#050607');
  g.fillStyle = dish; g.beginPath(); g.arc(MID, MIDDLE, R + 8, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#a3a9ae'; g.lineWidth = 5; g.beginPath(); g.arc(MID, MIDDLE, R + 5, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#33393e'; g.lineWidth = 2; g.beginPath(); g.arc(MID, MIDDLE, R - 1, 0, Math.PI * 2); g.stroke();
  face(g, MID, MIDDLE, R * 0.98, mph ? MPH : KMH); g.textAlign = 'center'; g.textBaseline = 'middle';
  // The numbers under the bars of the revs.
  g.font = `600 26px ${FONT}`; for (let i = 1; i <= 7; i += 2) { g.fillStyle = i > 6 ? HOT : INK; g.fillText(String(i), WING.out + 4 + (i / 7) * (WING.in - WING.out - 8), WING.foot + 24); }
  return c;
}

/** The colour screen: a dark line on top, the map as its big tile, and three small ones in the colours of the real one's menu. The map is on the right: the driver's hand is before the left. */
const TILES = [['Speed', '#c62f26'], ['Way', '#c78a12'], ['Friends', '#1f7a3c']] as const;
/** A field with round corners, 9 px. */
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void { const r = 9; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tile(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void { round(g, x, y, w, h); g.fill(); }
function tablet(g: CanvasRenderingContext2D, s: DashState): void {
  const [x, y, w, h] = TABLET, left = 420, wide = w - left - 38, side = x + 14, big = side + wide + 10, high = (h - 62) / 3 - 7;
  g.fillStyle = '#05070a'; g.fillRect(x, y, w, h);
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 22px ${FONT}`; g.fillText('Map', big + 6, y + 25);
  g.textAlign = 'right'; g.fillStyle = DIM; g.font = `500 19px ${FONT}`; g.fillText(s.hazard ? 'Hazard lights on' : s.count > 0 ? 'Friends on the road' : 'The road ahead', big + left - 4, y + 25);
  g.save(); round(g, big, y + 48, left, h - 62); g.clip();
  map(g, s, big, y + 48, left, h - 62, '#10243f', '#6f8db0', '#1c3a60', '#ffb02e');
  g.restore();
  for (let i = 0; i < 3; i++) {
    const at = y + 48 + i * (high + 10);
    g.fillStyle = TILES[i][1]; tile(g, side, at, wide, high);
    g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = `500 17px ${FONT}`; g.fillText(TILES[i][0], side + 14, at + 20);
    const text = i === 0 ? String(Math.round(speedOf(s))) : i === 1 ? wayOf(s) : String(s.count);
    g.fillStyle = '#ffffff'; g.font = `700 ${text.length > 8 ? 27 : 34}px ${FONT}`; g.fillText(text, side + 14, at + high - 27);
    if (i === 0) { g.textAlign = 'right'; g.font = `500 17px ${FONT}`; g.fillText(unitOf(s), side + wide - 14, at + high - 22); }
  }
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const speed = speedOf(s), hot = s.rpm > s.redline * 0.95, look = s.mph ? MPH : KMH;
  g.drawImage(plate(s.mph), DIALS[0], DIALS[1]);
  // Left wing: the revs as rising bars.
  const step = (WING.in - WING.out) / REV_BARS;
  for (let i = 0; i < REV_BARS; i++) {
    const t = (i + 0.5) / REV_BARS, on = t * 7000 < s.rpm, red = t * 7000 > s.redline * 0.95, tall = (WING.foot - WING.top) * (0.3 + 0.7 * t * t);
    g.fillStyle = on ? (red ? HOT : AMBER) : red ? '#3a1410' : '#2b2115'; g.fillRect(WING.out + i * step, WING.foot - tall, step - 3, tall);
  }
  // Right wing: the gear.
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = hot ? HOT : INK; g.font = `700 100px ${FONT}`; g.fillText(gearOf(s), MID + 262, 232);
  if (s.hazard) arrows(g, MID, 40, 330, 16);
  needle(g, MID, MIDDLE, R, speed / (s.mph ? FULL.mph : FULL.kmh), look, '#4b5258');
  g.fillStyle = '#4b5258'; g.beginPath(); g.arc(MID, MIDDLE, R * 0.155, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1c2024'; g.beginPath(); g.arc(MID, MIDDLE, R * 0.115, 0, Math.PI * 2); g.fill();
  // The amber display: dark writing on light, the speed as a number.
  g.fillStyle = '#7d4a0c'; g.fillRect(BOX.x - 3, BOX.y - 3, BOX.w + 6, BOX.h + 6);
  g.fillStyle = AMBER; g.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
  g.fillStyle = '#2a1503'; g.font = `800 48px ${FONT}`; g.textAlign = 'right'; g.fillText(String(Math.round(speed)), MID + 19, BOX.y + 38); // (room for three digits)
  g.textAlign = 'left'; g.font = `700 18px ${FONT}`; g.fillText(unitOf(s), MID + 24, BOX.y + 46);
  tablet(g, s);
}

export const ALTO: CarInside = {
  hands: [(12 * Math.PI) / 180, (196 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [WIDE, HIGH],
  screens: [
    { at: [0.2875, 0.9026, 0.5937], width: 0.262, height: 0.1155, lean: 0.445, shows: DIALS },
    { at: [-0.0306, 0.8107, 0.4594], width: 0.199, height: 0.1129, lean: 0.343, shows: TABLET },
  ],
  draw,
  // Mirrors: right before the model's own glass.
  mirror: { at: [0, 1.2674, 0.2408], width: 0.202, height: 0.057, turn: 0, lean: 0.02 },
  doorMirror: { at: [0.7922, 0.9852, 0.4815], width: 0.142, height: 0.113, turn: -0.26, lean: 0.05 },
  raise: 0.02, wipers: 0.05, roof: [1.4, 0.5, -1.35, 0.2], sill: 0.94, side: 0.66, glow: null,
};
