// Sitting in the Porsche (inside.ts says what each entry means): one wide race display behind the wheel, as in the real one, with the
// lights that say when to change up along its top edge, the gear in the middle, and the map; and a small one beside it for the way.
import { arrows, bars, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { CarInside, DashState } from './inside';

const FONT = 'px "Segoe UI", system-ui, sans-serif', W = 1024, H = 432, LINE = '#2f7391', DIM = '#8297a5';
/** The lights: eight pairs from the outside in, and from which share of the red line on the first and the last one are lit. */
const PAIRS = 8, FIRST = 0.62, LAST = 0.95;

/** What never changes on the display, drawn once: frames, names, and lights that are off. */
let still: HTMLCanvasElement | null = null;
function plate(): HTMLCanvasElement {
  if (still) return still;
  still = document.createElement('canvas'); still.width = W; still.height = 576;
  const g = still.getContext('2d')!;
  g.fillStyle = '#050607'; g.fillRect(0, 0, W, 576);
  g.fillStyle = '#04080c'; g.fillRect(66, 76, 892, 340);
  g.fillStyle = '#24282c'; for (let i = 0; i < PAIRS * 2; i++) { g.beginPath(); g.arc(240 + i * 36.2, 26, 8, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = LINE; g.lineWidth = 3;
  g.strokeRect(82, 126, 316, 176); g.strokeRect(414, 92, 196, 210); g.strokeRect(626, 126, 316, 176);
  g.fillStyle = LINE; g.fillRect(82, 92, 316, 34); g.fillRect(626, 92, 316, 34);
  g.fillStyle = '#e4eef4'; g.font = `600 22${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('MAP', 96, 110); g.fillText('SPEED', 640, 110);
  g.strokeStyle = '#d9831f'; g.strokeRect(82, 318, 860, 84);
  // The small one.
  g.strokeStyle = LINE; g.strokeRect(2, 442, 172, 130);
  return still;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const share = Math.max(0, s.rpm / s.redline), lit = Math.round(((share - FIRST) / (LAST - FIRST)) * PAIRS), full = share > LAST + 0.02;
  g.drawImage(plate(), 0, 0);
  for (let i = 0; i < PAIRS && i < lit; i++) {
    g.fillStyle = full ? '#4d86ff' : i < 3 ? '#3ee05a' : i < 6 ? '#ffc53a' : '#ff4336';
    for (const k of [i, PAIRS * 2 - 1 - i]) { g.beginPath(); g.arc(240 + k * 36.2, 26, 9, 0, Math.PI * 2); g.fill(); }
  }
  // ---- the gear in the middle, the map with the friends on the left, the speed on the right, the revs below.
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = share > LAST ? '#ff5a4d' : '#ffffff'; g.font = `700 196${FONT}`; g.fillText(gearOf(s), 512, 268);
  map(g, s, 84, 128, 312, 172, '#04080c', '#54697a', '#1b2831', '#ff8c1a');
  for (let i = 0; i < s.count; i++) { g.fillStyle = `#${s.others[i].color.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(380 - i * 20, 109, 7, 0, Math.PI * 2); g.fill(); }
  g.textAlign = 'right'; g.fillStyle = '#ffffff'; g.font = `700 118${FONT}`; g.fillText(String(Math.round(speedOf(s))), 858, 258);
  g.textAlign = 'left'; g.fillStyle = DIM; g.font = `600 26${FONT}`; g.fillText(unitOf(s), 868, 258);
  bars(g, Math.min(1, share * 0.93), 94, 328, 836, 64, 44);
  if (s.hazard) arrows(g, 512, 284, 96, 15);
  // ---- the small one: how far it has gone.
  g.textAlign = 'center'; g.fillStyle = '#e4eef4'; g.font = `600 40${FONT}`; g.fillText(wayOf(s).replace('-0.0', '0.0'), 88, 522);
}

export const PORSCHE: CarInside = {
  hands: [0, Math.PI], grip: 0.9, lock: 1.9,
  picture: [1024, 576],
  screens: [{ at: [0.3, 0.782, 0.5725], width: 0.284, height: 0.12, lean: 0.054, shows: [0, 0, W, H] }, { at: [0.5303, 0.7485, 0.545], width: 0.049, height: 0.0378, lean: 0, turn: 0.262, shows: [0, 440, 176, 134] }],
  draw,
  mirror: { at: [-0.0568, 1.0598, 0.261], width: 0.333, height: 0.055, turn: 0.207, lean: 0.046 },
  // (Less than nothing: its glass faces inwards, to the driver.)
  doorMirror: { at: [0.9134, 0.8524, 0.327], width: 0.179, height: 0.114, turn: -0.349, lean: 0.07 },
  raise: 0.005, wipers: 0.045, roof: [1.2, 0.5, -0.9, 0.2], sill: 0.83, side: 0.8, glow: null,
};
