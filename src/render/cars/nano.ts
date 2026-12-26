// Sitting in the Nano (inside.ts says what each entry means). Its dials are in the MIDDLE of the dash, under a hood of their own, so the
// numbers are large: the speed in cream on black glass, the revs as a band of light that follows the hood, the gear and the way at its foot.
// Below them the map with friends, and a line of red digits like in the radio of an old taxi.
import { arrows, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: the hood of dials (200 by 129 mm), the screen (180 by 67 mm) and the line of digits (191 by 29 mm) under each other. */
const POD = [0, 0, 684, 442] as const, MAP = [0, 446, 684, 253] as const, LINE = [0, 703, 684, 103] as const;
const FONT = 'system-ui, sans-serif', INK = '#f4eedd', DIM = '#a39c8c', WARM = '#ff9130', HOT = '#ff3b26', RED = '#ff2f22';
/** The band of the revs, as wide as the hood: middle, half its width and height, how thick, how far it goes to each side of straight up (rad), in how many pieces, and the revs at its end. */
const BAND = { x: 342, y: 262, rx: 284, ry: 222, wide: 36, turn: 1.8, n: 36, full: 9000 } as const;

/** One piece of the band, `i` of all. */
function piece(g: CanvasRenderingContext2D, i: number): void {
  const step = (2 * BAND.turn) / BAND.n, from = -Math.PI / 2 - BAND.turn + i * step; g.beginPath(); g.ellipse(BAND.x, BAND.y, BAND.rx, BAND.ry, 0, from + 0.012, from + step - 0.012); g.stroke();
}
/** A strip of the cloth of its seats. */
function check(g: CanvasRenderingContext2D, x: number, y: number, n: number, size: number): void {
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { g.fillStyle = (i + k) & 1 ? '#5d594f' : '#c9c3b2'; g.fillRect(x + i * size, y + k * size, size, size); }
}

/** What never changes on the dials, drawn once for each unit. */
const plates: [HTMLCanvasElement | null, HTMLCanvasElement | null] = [null, null];
function plate(mph: boolean): HTMLCanvasElement {
  const made = plates[mph ? 1 : 0]; if (made) return made;
  const c = plates[mph ? 1 : 0] = document.createElement('canvas'); c.width = POD[2]; c.height = POD[3];
  const g = c.getContext('2d')!, glass = g.createRadialGradient(BAND.x, 210, 30, BAND.x, 230, 330);
  glass.addColorStop(0, '#1b1813'); glass.addColorStop(0.7, '#0b0a08'); glass.addColorStop(1, '#050504'); g.fillStyle = glass; g.fillRect(0, 0, POD[2], POD[3]);
  g.lineWidth = BAND.wide; for (let i = 0; i < BAND.n; i++) { g.strokeStyle = (i + 0.5) / BAND.n * BAND.full > 8000 ? '#4a1410' : '#2e261b'; piece(g, i); }
  // The thousands inside the band.
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 30px ${FONT}`;
  for (let k = 0; k <= 9; k++) { const a = -BAND.turn + (k / 9) * 2 * BAND.turn; g.fillStyle = k > 7 ? HOT : DIM; g.fillText(String(k), BAND.x + Math.sin(a) * (BAND.rx - 42), BAND.y - Math.cos(a) * (BAND.ry - 42)); }
  g.fillStyle = DIM; g.font = `600 36px ${FONT}`; g.fillText(mph ? 'mph' : 'km/h', BAND.x, 312);
  return c;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const hot = s.rpm > s.redline * 0.95;
  // ---- the dials.
  g.drawImage(plate(s.mph), POD[0], POD[1]);
  g.lineWidth = BAND.wide; const lit = (s.rpm / BAND.full) * BAND.n;
  for (let i = 0; i < BAND.n && i < lit; i++) { const at = ((i + 0.5) / BAND.n) * BAND.full; g.strokeStyle = at > s.redline * 0.97 ? HOT : at > s.redline * 0.8 ? '#ffc23d' : WARM; piece(g, i); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = INK; g.font = `700 176px ${FONT}`; g.fillText(String(Math.round(speedOf(s))), BAND.x, 210);
  g.fillStyle = hot ? HOT : INK; g.font = `700 92px ${FONT}`; g.fillText(gearOf(s), BAND.x - 132, 366);
  g.fillStyle = INK; g.font = `600 46px ${FONT}`; g.fillText(wayOf(s), BAND.x + 52, 378);
  if (s.hazard) arrows(g, BAND.x, 104, 110, 20);
  // ---- the screen: the map on the side away from the driver, whose hand is before the other one; beside it who is there.
  const [x, y, w, h] = MAP, left = 172;
  g.fillStyle = '#0a0906'; g.fillRect(x, y, w, h);
  g.save(); g.beginPath(); g.roundRect(x + left, y + 12, w - left - 14, h - 24, 12); g.clip(); map(g, s, x + left, y + 12, w - left - 14, h - 24, '#231c12', '#b9a888', '#4a3d29', WARM); g.restore();
  g.fillStyle = DIM; g.font = `600 27px ${FONT}`; g.fillText('Friends', x + left / 2 + 2, y + 56);
  g.fillStyle = INK; g.font = `700 92px ${FONT}`; g.fillText(String(s.count), x + left / 2 + 2, y + 130);
  check(g, x + left / 2 - 52, y + 196, 9, 12);
  // ---- the red digits: how fast, and how far.
  const [lx, ly, lw, lh] = LINE;
  g.fillStyle = '#0b0303'; g.fillRect(lx, ly, lw, lh); g.fillStyle = RED; g.font = `600 66px ui-monospace, Consolas, monospace`;
  g.textAlign = 'left'; g.fillText(`${Math.round(speedOf(s))} ${unitOf(s)}`, lx + 26, ly + lh / 2 + 3); g.textAlign = 'right'; g.fillText(wayOf(s), lx + lw - 26, ly + lh / 2 + 3);
}

export const NANO: CarInside = {
  hands: [(12 * Math.PI) / 180, (196 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [684, 806],
  screens: [
    { at: [0.0004, 1.1779, 0.8204], width: 0.2, height: 0.1292, lean: 0.082, shows: POD },
    { at: [0.0004, 0.9092, 0.4428], width: 0.1803, height: 0.0666, lean: -0.002, shows: MAP },
    { at: [0.0004, 0.8304, 0.4206], width: 0.1912, height: 0.0287, lean: -0.097, shows: LINE },
  ],
  draw,
  // Mirrors: right before the model's own glass.
  mirror: { at: [-0.0214, 1.4223, 0.292], width: 0.25, height: 0.0625, turn: 0, lean: 0.033 },
  doorMirror: { at: [0.7897, 1.1297, 0.506], width: 0.152, height: 0.103, turn: 0, lean: 0 },
  raise: 0.03, wipers: 0.05, roof: [1.6, 0.52, -1.05, 0.3], sill: 1.0, side: 0.66, glow: null, painted: true,
};
