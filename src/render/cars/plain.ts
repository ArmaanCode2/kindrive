// A plain cluster on the left half of the picture and the map on its right half: until a car has displays of its own.
import { arrows, bars, gearOf, map, speedOf, unitOf, wayOf } from './dials';
import type { DashState } from './inside';

export function plain(g: CanvasRenderingContext2D, s: DashState): void {
  const share = Math.min(1, Math.max(0, s.rpm / (s.redline * 1.03)));
  g.fillStyle = '#070b0f'; g.fillRect(0, 0, 1024, 256);
  bars(g, share, 24, 20, 464, 44);
  g.textBaseline = 'alphabetic'; g.textAlign = 'right'; g.fillStyle = '#f4f8fb'; g.font = '700 128px system-ui, sans-serif'; g.fillText(String(Math.round(speedOf(s))), 300, 200);
  g.textAlign = 'left'; g.fillStyle = '#7f93a5'; g.font = '500 32px system-ui, sans-serif'; g.fillText(unitOf(s), 314, 200); g.fillText(wayOf(s), 314, 150);
  g.textAlign = 'center'; g.fillStyle = share > 0.9 ? '#ff4a3d' : '#5fd0ff'; g.font = '700 96px system-ui, sans-serif'; g.fillText(gearOf(s), 452, 196);
  if (s.hazard) arrows(g, 256, 232, 40, 16);
  map(g, s, 524, 12, 488, 232);
}
