// What the displays of several cars are drawn with: a round dial, a row of bars for the revs, the little map.
import type { DashState } from './inside';

/** How far ahead and behind the little map looks, metres. */
const AHEAD = 1100, BEHIND = 160;

/** The road from a little behind to a kilometre ahead, lying on its side in this rectangle: left on the map is behind. */
export function map(g: CanvasRenderingContext2D, s: DashState, x: number, y: number, w: number, h: number, back = '#0d151c', road = '#4b5f70', edge = '#25323d', own = '#5fd0ff'): void {
  const x0 = x + 12, x1 = x + w - 10, mid = y + h / 2, most = h * 0.37;
  g.fillStyle = back;
  g.fillRect(x, y, w, h);
  if (!s.road) return;
  const step = (AHEAD + BEHIND) / 48, here = s.road.lateral(s.z), slope = s.road.lateralSlope(s.z);
  // Seen from the car: straight ahead stays in the middle, so a bend is a bend.
  const at = (z: number): number => mid - Math.max(-most, Math.min(most, (s.road!.lateral(z) - here - slope * (z - s.z)) * 0.3)), px = (z: number): number => x0 + ((z - s.z + BEHIND) / (AHEAD + BEHIND)) * (x1 - x0);
  g.lineCap = g.lineJoin = 'round';
  for (const [wide, c] of [[17, edge], [13, road], [2, back]] as const) {
    g.strokeStyle = c;
    g.lineWidth = wide;
    g.beginPath();
    for (let i = 0; i <= 48; i++) { const z = s.z - BEHIND + i * step; if (i === 0) g.moveTo(px(z), at(z)); else g.lineTo(px(z), at(z)); }
    g.stroke();
  }
  for (let i = 0; i < s.count; i++) {
    const o = s.others[i];
    if (o.z < s.z - BEHIND || o.z > s.z + AHEAD) continue;
    g.fillStyle = `#${o.color.toString(16).padStart(6, '0')}`;
    g.beginPath(); g.arc(px(o.z), at(o.z), 9, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = own;
  g.beginPath(); g.moveTo(px(s.z) + 15, mid); g.lineTo(px(s.z) - 10, mid - 11); g.lineTo(px(s.z) - 4, mid); g.lineTo(px(s.z) - 10, mid + 11); g.fill();
}

/** Revs as a row of bars that turn red. */
export function bars(g: CanvasRenderingContext2D, share: number, x: number, y: number, w: number, h: number, n = 40): void {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, on = t < share, red = t > 0.9, tall = h * (0.47 + 0.53 * t * t);
    g.fillStyle = on ? (red ? '#ff4a3d' : t > 0.72 ? '#ffb340' : '#5fd0ff') : red ? '#3b1613' : '#16212b';
    g.fillRect(x + (w * i) / n, y + h - tall, w / n - 3, tall);
  }
}

export interface DialLook { /** Numbers round it, evenly from the lowest to the highest. */ marks: readonly string[]; /** Lines between two numbers. */ between: number; ink: string; needle: string; /** From this share of the way on it is red. */ redFrom?: number; red?: string; font?: string; size?: number; /** Angles of the lowest and the highest mark, rad, clockwise from straight up. */ from?: number; to?: number }
/** The face of a round dial: middle, radius. It never changes, so a car may draw it once onto a picture of its own. */
export function face(g: CanvasRenderingContext2D, x: number, y: number, r: number, l: DialLook): void {
  const from = l.from ?? -2.3, to = l.to ?? 2.3, n = (l.marks.length - 1) * l.between;
  g.lineCap = 'butt';
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = from + (to - from) * t, s = Math.sin(a), c = -Math.cos(a), big = i % l.between === 0, inner = big ? 0.83 : 0.9;
    g.strokeStyle = l.redFrom !== undefined && t >= l.redFrom ? (l.red ?? '#e0342a') : l.ink; g.lineWidth = r * (big ? 0.026 : 0.012);
    g.beginPath(); g.moveTo(x + s * r * inner, y + c * r * inner); g.lineTo(x + s * r * 0.97, y + c * r * 0.97); g.stroke();
    if (!big) continue;
    g.fillStyle = l.redFrom !== undefined && t >= l.redFrom ? (l.red ?? '#e0342a') : l.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${l.font ?? '600'} ${Math.round(r * (l.size ?? 0.16))}px system-ui, sans-serif`;
    g.fillText(l.marks[i / l.between], x + s * r * 0.68, y + c * r * 0.68);
  }
}
/** The needle of a dial at `share` of its way. */
export function needle(g: CanvasRenderingContext2D, x: number, y: number, r: number, share: number, l: DialLook, hub = '#15171a'): void {
  const from = l.from ?? -2.3, to = l.to ?? 2.3, a = from + (to - from) * Math.min(1.03, Math.max(0, share)), s = Math.sin(a), c = -Math.cos(a);
  g.fillStyle = l.needle; g.beginPath();
  g.moveTo(x + s * r * 0.88, y + c * r * 0.88); g.lineTo(x + c * r * 0.03 - s * r * 0.14, y - s * r * 0.03 - c * r * 0.14); g.lineTo(x - c * r * 0.03 - s * r * 0.14, y + s * r * 0.03 - c * r * 0.14); g.fill();
  g.fillStyle = hub; g.beginPath(); g.arc(x, y, r * 0.12, 0, Math.PI * 2); g.fill();
}

/** Two arrows that blink with the hazard lights. */
export function arrows(g: CanvasRenderingContext2D, x: number, y: number, apart: number, size: number): void {
  g.fillStyle = '#ffa31a';
  for (const d of [-1, 1]) { g.beginPath(); g.moveTo(x + d * (apart / 2 + size), y); g.lineTo(x + d * (apart / 2), y - size * 0.8); g.lineTo(x + d * (apart / 2), y + size * 0.8); g.fill(); }
}
export const speedOf = (s: DashState): number => s.speedKmh * (s.mph ? 0.621371 : 1);
export const unitOf = (s: DashState): string => (s.mph ? 'mph' : 'km/h');
export const wayOf = (s: DashState): string => `${(Math.max(0, s.distanceKm) * (s.mph ? 0.621371 : 1)).toFixed(1)} ${s.mph ? 'mi' : 'km'}`;
export const gearOf = (s: DashState): string => (s.gear < 0 ? 'R' : String(s.gear));
