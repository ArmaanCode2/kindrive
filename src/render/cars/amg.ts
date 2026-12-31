// Sitting in the AMG GT (inside.ts says what each entry means). A race car: the display behind the wheel is laid out as the picture on the model's, but
// alive; the ten small lights over it say when to change up; the screen on the console, empty in the model, has the map with the friends.
import { arrows, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { CarInside, DashState } from './inside';

const FONT = 'px "Segoe UI", system-ui, sans-serif', W = 768, HIGH = 582, MAP_HIGH = 384, MAP_WIDE = 640, LIGHTS = HIGH + MAP_HIGH + 4;
/** From a place on the model's picture (shares of it; it stands upside down there) to one on ours: the display shows only a part of it. */
const X = (u: number): number => ((u - 0.022) / 0.962) * W, Y = (v: number): number => ((0.83 - v) / 0.728) * HIGH;
/** The frames: left, right, top, bottom on the model's picture, and the word at the foot of each. */
const CELLS: readonly (readonly [number, number, number, number, string])[] = [
  [0.079, 0.217, 0.672, 0.562, 'T Water'], [0.231, 0.37, 0.672, 0.562, 'V Batt'], [0.384, 0.62, 0.68, 0.567, 'RPM'], [0.634, 0.921, 0.675, 0.565, 'Speed'],
  [0.079, 0.217, 0.545, 0.433, 'T Oil'], [0.231, 0.37, 0.545, 0.433, 'T Gear'], [0.405, 0.593, 0.545, 0.309, 'Gear'], [0.634, 0.719, 0.545, 0.435, 'ABS'], [0.734, 0.82, 0.545, 0.435, 'TC'], [0.834, 0.921, 0.545, 0.435, 'MAP'],
  [0.079, 0.37, 0.417, 0.303, 'Distance'], [0.634, 0.921, 0.415, 0.304, 'Fuel'],
];
/** What stands in those that never change: a warm car on the road. */
const STILL: Readonly<Record<string, string>> = { 'T Water': '88', 'V Batt': '14.2', 'T Oil': '102', 'T Gear': '91', ABS: '5', TC: '4', MAP: '1', Fuel: '62.0' };
const cell = (name: string): readonly [x: number, y: number, w: number, h: number] => { const [a, b, c, d] = CELLS.find((q) => q[4] === name)!; return [X(a), Y(c), X(b) - X(a), Y(d) - Y(c)]; };
const SPEED = cell('Speed'), GEAR = cell('Gear'), RPM = cell('RPM'), WAY = cell('Distance'), BAR = [X(0.073), Y(0.78), X(0.925) - X(0.073), Y(0.702) - Y(0.78)] as const, FOOT = [X(0.078), Y(0.283), X(0.921) - X(0.078), Y(0.208) - Y(0.283)] as const;
/** The lights over the display, from the outside in: how far along their strip (they stand in twos, sixes and twos), and their colours. */
const DOTS = [0, 0.095, 0.267, 0.362, 0.457, 0.543, 0.638, 0.733, 0.905, 1], SHIFT = ['#2fe04a', '#2fe04a', '#ffc414', '#ff2418', '#2f6bff'], FIRST = 0.62, LAST = 0.95;

/** All that never changes, drawn once. */
let still: HTMLCanvasElement | null = null;
function plate(): HTMLCanvasElement {
  if (still) return still;
  still = document.createElement('canvas'); still.width = W; still.height = 1024;
  const g = still.getContext('2d')!;
  g.fillStyle = '#000000'; g.fillRect(0, 0, W, 1024);
  g.strokeStyle = '#8d8d8d'; g.lineWidth = 2; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (const [a, b, c, d, name] of CELLS) {
    const x = X(a), y = Y(c), w = X(b) - x, h = Y(d) - y, words = name.length > 6 || w > 100 ? 25 : 23;
    g.font = `500 ${words}${FONT}`; const half = g.measureText(name).width / 2 + 5;
    // (The frame is open where the word stands.)
    g.beginPath(); g.moveTo(x + w / 2 - half, y + h); g.lineTo(x, y + h); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x + w / 2 + half, y + h); g.stroke();
    g.fillStyle = '#ffffff'; g.fillText(name, x + w / 2, y + h + 3);
    const v = STILL[name]; if (v) { g.font = `500 ${name === 'Fuel' ? 52 : 40}${FONT}`; g.fillText(v, x + w / 2, y + h - 27); }
  }
  g.strokeRect(...FOOT);
  // The signs in the foot: lights, dimmed as they are while nothing is wrong.
  const y = FOOT[1] + FOOT[3] / 2, lamp = (x: number, c: string, high: boolean): void => { g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 14, -Math.PI / 2, Math.PI / 2); g.closePath(); g.stroke(); for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(x - 8, y + i * 11); g.lineTo(x - 32, y + i * 11 + (high ? 0 : 7)); g.stroke(); } };
  lamp(X(0.485), '#1f9a34', false); lamp(X(0.575), '#4a86d8', true); lamp(X(0.655), '#d08a1c', false);
  g.fillStyle = '#ffffff'; g.font = `600 24${FONT}`; for (const [u, t] of [[0.148, '0'], [0.208, '0'], [0.27, '0'], [0.885, '0']] as const) g.fillText(t, X(u), y + 9);
  g.fillStyle = '#e01212'; g.fillRect(X(0.68), FOOT[1] + 7, X(0.868) - X(0.68), FOOT[3] - 14); g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.strokeRect(X(0.68), FOOT[1] + 7, X(0.868) - X(0.68), FOOT[3] - 14);
  g.fillStyle = '#ffffff'; g.font = `700 21${FONT}`; g.fillText('F-Pump ON', X(0.774), y + 8);
  // The strip of the lights, in the colour of the box round it.
  g.fillStyle = '#0d0d0e'; g.fillRect(0, LIGHTS, MAP_WIDE, 50);
  return still;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const share = Math.max(0, s.rpm / s.redline), speed = speedOf(s);
  g.drawImage(plate(), 0, 0);
  // ---- the bar at the top: the model's words as slow as in the pit lane, faster the revs.
  const [bx, by, bw, bh] = BAR, slow = s.speedKmh < 60; g.fillStyle = slow ? '#0a0ac0' : '#07072e'; g.fillRect(bx, by, bw, bh);
  g.textBaseline = 'alphabetic'; g.fillStyle = '#ffffff';
  if (slow) { g.textAlign = 'left'; g.font = `600 36${FONT}`; g.fillText('PITSPEED ACTIVE', bx + 50, by + bh / 2 + 13); g.textAlign = 'right'; g.fillText(`${speed.toFixed(1).replace('.', ',')}${unitOf(s)}`, bx + bw - 50, by + bh / 2 + 13); }
  else { const full = Math.min(1, share); g.fillStyle = share > LAST ? '#e01212' : share > 0.8 ? '#d08a1c' : '#2430e8'; g.fillRect(bx + 3, by + 3, (bw - 6) * full, bh - 6); }
  g.strokeStyle = '#6a78ff'; g.lineWidth = 2; g.strokeRect(bx, by, bw, bh);
  // ---- the numbers.
  g.textAlign = 'center'; g.fillStyle = share > LAST ? '#ff3b2e' : '#ffffff';
  g.font = `600 118${FONT}`; g.fillText(gearOf(s), GEAR[0] + GEAR[2] / 2, GEAR[1] + GEAR[3] * 0.68); g.fillStyle = '#ffffff';
  g.font = `600 60${FONT}`; g.fillText(String(Math.round(speed)), SPEED[0] + SPEED[2] / 2, SPEED[1] + SPEED[3] - 26);
  g.font = `500 44${FONT}`; g.fillText(String(Math.round(s.rpm / 10) * 10), RPM[0] + RPM[2] / 2, RPM[1] + RPM[3] - 30);
  g.fillText(wayOf(s).replace('-0.0', '0.0'), WAY[0] + WAY[2] / 2, WAY[1] + WAY[3] - 30);
  if (s.hazard) { g.save(); g.translate(X(0.372), FOOT[1] + FOOT[3] / 2); arrows(g, 0, 0, 16, 19); g.restore(); }
  // ---- the screen on the console: the road ahead and who is on it.
  map(g, s, 0, HIGH, MAP_WIDE, MAP_HIGH, '#05070a', '#6c7682', '#232a32', '#ffffff');
  g.textAlign = 'left'; g.fillStyle = '#ffffff'; g.font = `600 34${FONT}`; g.fillText('MAP', 26, HIGH + 50); g.textAlign = 'right'; g.fillText(wayOf(s).replace('-0.0', '0.0'), MAP_WIDE - 26, HIGH + 50);
  for (let i = 0; i < s.count; i++) { g.fillStyle = `#${s.others[i].color.toString(16).padStart(6, '0')}`; g.beginPath(); g.arc(120 + i * 30, HIGH + 39, 10, 0, Math.PI * 2); g.fill(); }
  // ---- the lights: two more with each step, from the outside in; all blue when it is time.
  const steps = Math.round(((share - FIRST) / (LAST - FIRST)) * 5);
  for (let i = 0; i < 10; i++) {
    const k = Math.min(i, 9 - i), on = k < steps, x = 26 + DOTS[i] * (MAP_WIDE - 52), y = LIGHTS + 25 + (1 - Math.sin((DOTS[i] * 0.6 + 0.2) * Math.PI)) * 38;
    g.fillStyle = on ? (share > LAST ? SHIFT[4] : SHIFT[k]) : '#2b2c2e'; g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.fill();
  }
}

export const AMG: CarInside = {
  hands: [-0.04, Math.PI + 0.04], grip: 0.93, lock: 1.9,
  picture: [W, 1024], draw,
  screens: [
    { at: [0.399, 0.77, 0.1078], width: 0.118, height: 0.0895, lean: 0.0745, turn: 0.012, shows: [0, 0, W, HIGH] },
    { at: [0.114, 0.809, 0.0095], width: 0.153, height: 0.0919, lean: 0.193, turn: -0.2815, shows: [0, HIGH, MAP_WIDE, MAP_HIGH] },
    { at: [0.399, 0.8255, 0.1097], width: 0.1025, height: 0.008, lean: 0.0745, turn: 0.012, shows: [0, LIGHTS, MAP_WIDE, 50] },
  ],
  mirror: { at: [0, 1.0475, 0.0085], width: 0.216, height: 0.0613, turn: 0 },
  // (Its glass faces the driver.)
  doorMirror: { at: [0.9375, 0.9105, -0.0335], width: 0.175, height: 0.086, turn: -0.4617 },
  raise: 0.02, wipers: 0.02, roof: [1.2, 0.55, -0.95, -0.1], sill: 0.845, side: 0.8, glow: null,
};
