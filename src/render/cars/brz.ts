// Sitting in the BRZ (inside.ts says what each entry means): a display under the hood of the instruments with one big round dial
// for the revs, as in the real one, and the map on the screen in the middle of the dash.
import { arrows, face, gearOf, map, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The dial goes to 9000: red from where the engine is not to turn. */
const MOST = 9000, X = 320, Y = 146, R = 90, FONT = 'px "Segoe UI", system-ui, sans-serif';
const LOOK: DialLook = { marks: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], between: 4, ink: '#dfe5ea', needle: '#ff3b2f', redFrom: 0.911, red: '#ff4336', font: '600', size: 0.18, from: -2.25, to: 2.25 };

/** What never changes on the display, drawn once. */
let still: HTMLCanvasElement | null = null;
function plate(): HTMLCanvasElement {
  if (still) return still;
  still = document.createElement('canvas'); still.width = 640; still.height = 240;
  const g = still.getContext('2d')!, glow = g.createRadialGradient(X, Y, R * 0.3, X, Y, R * 1.25);
  g.fillStyle = '#050608'; g.fillRect(0, 0, 640, 240);
  glow.addColorStop(0, '#0b0d10'); glow.addColorStop(0.78, '#171a1f'); glow.addColorStop(0.8, '#2b1213'); glow.addColorStop(1, '#050608');
  g.fillStyle = glow; g.fillRect(X - R * 1.3, 0, R * 2.6, 240);
  g.strokeStyle = '#3c424a'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, R * 0.52, 0, Math.PI * 2); g.stroke();
  face(g, X, Y, R, LOOK);
  g.fillStyle = '#7d8790'; g.font = `500 11${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('x1000 r/min', X, Y + R * 0.84);
  return still;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const share = Math.min(1, Math.max(0, s.rpm / MOST)), from = LOOK.from!, to = from + (LOOK.to! - from) * share, high = s.rpm > s.redline * 0.95, sin = Math.sin(to), cos = -Math.cos(to);
  // ---- before the driver: the revs with the gear in the middle, the speed on the right, the way on the left.
  g.drawImage(plate(), 0, 0);
  g.lineCap = 'butt'; g.strokeStyle = high ? '#ff4336' : '#d8261d'; g.lineWidth = 6;
  g.beginPath(); g.arc(X, Y, R * 1.015, from - Math.PI / 2, to - Math.PI / 2); g.stroke();
  g.fillStyle = LOOK.needle; g.beginPath();
  g.moveTo(X + sin * R * 0.96, Y + cos * R * 0.96); g.lineTo(X + sin * R * 0.53 + cos * 5, Y + cos * R * 0.53 - sin * 5); g.lineTo(X + sin * R * 0.53 - cos * 5, Y + cos * R * 0.53 + sin * 5); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = high ? '#ff5a4d' : '#ffffff'; g.font = `700 68${FONT}`; g.fillText(gearOf(s), X, Y + 4);
  g.textBaseline = 'alphabetic'; g.textAlign = 'right'; g.fillStyle = '#ffffff'; g.font = `600 70${FONT}`; g.fillText(String(Math.round(speedOf(s))), 552, 180);
  g.textAlign = 'left'; g.fillStyle = '#97a1ab'; g.font = `500 22${FONT}`; g.fillText(unitOf(s), 560, 180);
  g.textAlign = 'right'; g.fillText(wayOf(s), 208, 180);
  if (s.hazard) arrows(g, X, 118, 230, 15);
  // ---- in the middle of the car: the map with the friends.
  map(g, s, 640, 34, 384, 195, '#0a0e13', '#59636e', '#222a33', '#ff4b3e');
  g.fillStyle = '#12161b'; g.fillRect(640, 0, 384, 34); g.fillStyle = '#a3201a'; g.fillRect(640, 32, 384, 2);
  g.textAlign = 'left'; g.fillStyle = '#e8edf1'; g.font = `600 19${FONT}`; g.fillText(wayOf(s), 656, 23);
  for (let i = 0; i < s.count; i++) { g.fillStyle = `#${s.others[i].color.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(1004 - i * 20, 17, 7, 0, Math.PI * 2); g.fill(); }
}

export const BRZ: CarInside = {
  // (The left one high, to be in view; the right one lower, so that its arm leaves the screen in the middle free.)
  hands: [(32 * Math.PI) / 180, (169 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [1024, 256],
  screens: [{ at: [0.354, 0.812, 0.4585], width: 0.272, height: 0.102, lean: 0, shows: [0, 0, 640, 240] }, { at: [0, 0.7465, 0.313], width: 0.181, height: 0.108, lean: 0.326, shows: [640, 0, 384, 229] }],
  draw,
  mirror: { at: [0, 1.1075, 0.1965], width: 0.232, height: 0.055, turn: 0, lean: -0.06 },
  // (Less than nothing: its glass faces inwards, to the driver.)
  doorMirror: { at: [0.8975, 0.9305, 0.2057], width: 0.172, height: 0.116, turn: -0.49 },
  raise: -0.012, roof: [1.25, 0.52, -0.95, 0.14], sill: 0.88, side: 0.77, glow: null,
};
