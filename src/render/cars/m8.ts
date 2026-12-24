// Sitting in the M8 (inside.ts says what each entry means): a wide display behind the wheel with an angular scale on each side, the speed
// on the left and the revs on the right, as in the real one, and the map on the wide screen in the middle of the dash.
import { arrows, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { CarInside, DashState } from './inside';

const FONT = 'px "Segoe UI", system-ui, sans-serif', W = 832, H = 314, MID = W / 2, INK = '#e9eef2', DIM = '#8b949c', LIT = '#ff4a2e', FULL = '#ff2a1c';
/** The screen in the middle, below the instruments in the same picture. */
const TOP = 320, WIDE = 620, HIGH = 192, SIDE = 132;
/** The left scale from its lowest value on; the right one is its mirror image. How far along it each corner is, 0..1. */
const LINE = [[286, 292], [66, 190], [66, 126], [262, 18]] as const;
/** The scale of the revs goes to 9000: red from where the engine is not to turn. */
const REVS = 9000, RED = 0.905;
const LONG = LINE.map((p, i) => (i ? Math.hypot(p[0] - LINE[i - 1][0], p[1] - LINE[i - 1][1]) : 0)), ALL = LONG.reduce((a, b) => a + b, 0), AT = LONG.map((_, i) => LONG.slice(0, i + 1).reduce((a, b) => a + b, 0) / ALL);

/** The scale's line from its start to `share` of it. `side`: 1 left, -1 right. */
function along(g: CanvasRenderingContext2D, share: number, side: 1 | -1): void {
  const x = (v: number): number => (side > 0 ? v : W - v);
  g.beginPath(); g.moveTo(x(LINE[0][0]), LINE[0][1]);
  for (let i = 1; i < LINE.length; i++) {
    const k = Math.min(1, (share - AT[i - 1]) / (AT[i] - AT[i - 1])), a = LINE[i - 1], b = LINE[i];
    g.lineTo(x(a[0] + (b[0] - a[0]) * k), a[1] + (b[1] - a[1]) * k);
    if (k < 1) break;
  }
  g.stroke();
}

/** What never changes on both screens, drawn once for each unit of speed. */
const still: (HTMLCanvasElement | undefined)[] = [];
function plate(mph: boolean): HTMLCanvasElement {
  const have = still[+mph];
  if (have) return have;
  const c = (still[+mph] = document.createElement('canvas')); c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050607'; g.fillRect(0, 0, 1024, 512);
  for (const side of [1, -1] as const) {
    const glow = g.createLinearGradient(side > 0 ? 60 : W - 60, 0, side > 0 ? 290 : W - 290, 0);
    glow.addColorStop(0, '#2a1210'); glow.addColorStop(0.55, '#0d0a0b'); glow.addColorStop(1, '#050607');
    g.fillStyle = glow; g.beginPath(); LINE.forEach(([x, y], i) => { const at = side > 0 ? x : W - x; if (i) g.lineTo(at, y); else g.moveTo(at, y); }); g.fill();
    g.lineJoin = 'round'; g.lineCap = 'butt'; g.strokeStyle = '#3d444b'; g.lineWidth = 12; along(g, 1, side);
    g.strokeStyle = '#0b0d0f'; g.lineWidth = 8; along(g, 1, side);
    // Lines and numbers on the inner side.
    const marks = side < 0 ? REVS / 1000 : 6, step = side < 0 ? 1 : mph ? 30 : 50, few = 5;
    for (let i = 0; i <= marks * few; i++) {
      const t = i / (marks * few), k = Math.max(1, AT.findIndex((v) => v >= t - 1e-6)), a = LINE[k - 1], b = LINE[k], q = (t - AT[k - 1]) / (AT[k] - AT[k - 1]);
      const x = a[0] + (b[0] - a[0]) * q, y = a[1] + (b[1] - a[1]) * q, big = i % few === 0, toX = 262 - x, toY = 156 - y, d = Math.hypot(toX, toY), put = (r: number): [number, number] => { const at = x + (toX / d) * r; return [side > 0 ? at : W - at, y + (toY / d) * r]; };
      g.strokeStyle = side < 0 && t > RED ? FULL : big ? INK : DIM; g.lineWidth = big ? 5 : 2;
      g.beginPath(); g.moveTo(...put(10)); g.lineTo(...put(big ? 28 : 19)); g.stroke();
      if (big) { g.fillStyle = side < 0 && t > RED ? FULL : INK; g.font = `600 29${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String((i / few) * step), ...put(side < 0 ? 47 : 54)); }
    }
  }
  g.strokeStyle = '#2a3036'; g.lineWidth = 2; g.beginPath(); g.moveTo(MID - 80, 180); g.lineTo(MID + 80, 180); g.stroke();
  // The screen in the middle of the car.
  g.fillStyle = '#0c1014'; g.fillRect(0, TOP, WIDE, HIGH);
  const panel = g.createLinearGradient(0, TOP, 0, TOP + HIGH); panel.addColorStop(0, '#1b232b'); panel.addColorStop(1, '#0f1419');
  g.fillStyle = panel; g.fillRect(0, TOP, SIDE, HIGH); g.fillStyle = '#c0281b'; g.fillRect(SIDE - 2, TOP, 2, HIGH);
  return c;
}

/** The lamps that say when to change up: lit from this share of the red line on, and how many there are. */
const SHIFT = 0.8, LAMPS = 9;

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const revs = Math.min(1, Math.max(0, s.rpm / REVS)), speed = Math.max(0, speedOf(s)), high = s.rpm > s.redline * 0.95;
  g.drawImage(plate(s.mph), 0, 0);
  // ---- both scales as far as they are lit, with a bright end.
  g.lineJoin = 'round'; g.lineCap = 'butt'; g.lineWidth = 8;
  g.strokeStyle = LIT; along(g, Math.max(0.004, Math.min(1, speed / (s.mph ? 180 : 300))), 1);
  g.strokeStyle = high ? '#ffffff' : LIT; along(g, Math.max(0.004, revs), -1);
  // ---- between them the lamps for the gear change, the speed, the gear and the way.
  const lit = Math.round(((s.rpm / s.redline - SHIFT) / (0.97 - SHIFT)) * LAMPS);
  for (let i = 0; i < LAMPS; i++) { g.fillStyle = i >= lit ? '#1b1f23' : i < 4 ? '#ffc53a' : FULL; g.fillRect(MID - 88 + i * 20, 14, 16, 9); }
  g.textBaseline = 'alphabetic'; g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = `600 112${FONT}`; g.fillText(String(Math.round(speed)), MID, 134);
  g.fillStyle = DIM; g.font = `500 28${FONT}`; g.fillText(unitOf(s), MID, 168);
  g.fillStyle = high ? FULL : '#ffffff'; g.font = `700 66${FONT}`; g.fillText(gearOf(s), MID, 242);
  g.fillStyle = DIM; g.font = `500 22${FONT}`; g.fillText(wayOf(s), MID, 276);
  if (s.hazard) arrows(g, MID, 218, 104, 15);
  // ---- in the middle of the car: the map with the friends, beside it the way and who is there.
  map(g, s, SIDE, TOP, WIDE - SIDE, HIGH, '#0c1116', '#66727e', '#242e37', LIT);
  g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 27${FONT}`; g.fillText(wayOf(s), 16, TOP + 46);
  g.fillStyle = DIM; g.font = `500 21${FONT}`; g.fillText('Map', 16, TOP + 78);
  for (let i = 0; i < s.count; i++) { g.fillStyle = `#${s.others[i].color.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(24 + (i % 4) * 26, TOP + 124 + Math.floor(i / 4) * 26, 9, 0, Math.PI * 2); g.fill(); }
}

export const M8: CarInside = {
  hands: [(18 * Math.PI) / 180, (162 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [1024, 512],
  screens: [{ at: [0.3945, 0.9096, 0.5335], width: 0.312, height: 0.118, lean: 0.306, shows: [0, 0, W, H] }, { at: [-0.0147, 0.9465, 0.4472], width: 0.284, height: 0.088, lean: 0.262, turn: -0.135, shows: [0, TOP, WIDE, HIGH] }],
  draw,
  // Mirrors: right before the model's own glass.
  mirror: { at: [0.0105, 1.191, 0.2393], width: 0.236, height: 0.052, turn: 0.472, lean: -0.26 },
  // (Less than nothing: its glass faces inwards, to the driver.)
  doorMirror: { at: [0.9693, 1.0046, 0.4434], width: 0.168, height: 0.112, turn: -0.332, lean: 0.044 },
  raise: 0, wipers: 0.11, roof: [1.31, 0.53, -1, 0.19], sill: 0.96, side: 0.81, glow: null,
};
