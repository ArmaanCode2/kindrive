// The wide display on the dash (P7C): speed, revs and gear before the driver, the road ahead with friends on it in the middle.
import * as THREE from 'three';
import type { Road } from '../world/road';

/** What the display shows. */
export interface DashState {
  speedKmh: number; gear: number; rpm: number; redline: number; distanceKm: number; mph: boolean; hazard: boolean;
  /** The road, where the car is along it, and where the others are (`others`: metres along the road, colour), `count` of them. */
  road: Road | null; z: number; others: readonly { z: number; color: number }[]; count: number;
}

const W = 1024, H = 168;
/** How far ahead the little map looks, metres. */
const AHEAD = 1100, BEHIND = 160;

export class DashDisplay {
  readonly texture: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private last = -1000;
  private readonly shade: CanvasGradient;

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.g = c.getContext('2d')!;
    this.shade = this.g.createLinearGradient(0, 0, 0, H);
    this.shade.addColorStop(0, '#0b1016');
    this.shade.addColorStop(1, '#05070a');
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** Redrawn at most 12 times a second. */
  update(now: number, s: DashState): void {
    if (Math.abs(now - this.last) < 83) return;
    this.last = now;
    const g = this.g, k = s.mph ? 0.621371 : 1;
    g.fillStyle = this.shade;
    g.fillRect(0, 0, W, H);
    this.map(s);
    // Revs: a row of bars that turn red.
    const x0 = 24, x1 = 520, n = 40, share = Math.min(1, Math.max(0, s.rpm / (s.redline * 1.03)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, on = t < share, red = t > 0.9, tall = 14 + 16 * t * t;
      g.fillStyle = on ? (red ? '#ff4a3d' : t > 0.72 ? '#ffb340' : '#5fd0ff') : red ? '#3b1613' : '#16212b';
      g.fillRect(x0 + ((x1 - x0) * i) / n, 40 - tall, (x1 - x0) / n - 3, tall);
    }
    g.textBaseline = 'alphabetic';
    g.textAlign = 'right';
    g.fillStyle = '#f4f8fb';
    g.font = '700 104px system-ui, sans-serif';
    g.fillText(String(Math.round(s.speedKmh * k)), 300, 142);
    g.textAlign = 'left';
    g.fillStyle = '#7f93a5';
    g.font = '500 28px system-ui, sans-serif';
    g.fillText(s.mph ? 'mph' : 'km/h', 314, 142);
    g.fillText(`${(s.distanceKm * k).toFixed(1)} ${s.mph ? 'mi' : 'km'}`, 314, 100);
    g.fillStyle = share > 0.9 ? '#ff4a3d' : '#5fd0ff';
    g.font = '700 84px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(s.gear < 0 ? 'R' : String(s.gear), 482, 136);
    if (s.hazard) {
      g.fillStyle = '#ffa31a';
      for (const [x, d] of [[60, -1], [100, 1]] as const) { g.beginPath(); g.moveTo(x + d * 18, 108); g.lineTo(x, 92); g.lineTo(x, 124); g.fill(); }
    }
    this.texture.needsUpdate = true;
  }

  /** The road from a little behind to a kilometre ahead, lying on its side: left on the map is behind. */
  private map(s: DashState): void {
    const g = this.g, x0 = 560, x1 = W - 18, mid = H / 2;
    g.fillStyle = '#0d151c';
    g.fillRect(x0 - 12, 10, x1 - x0 + 22, H - 20);
    if (!s.road) return;
    const step = (AHEAD + BEHIND) / 48, here = s.road.lateral(s.z), slope = s.road.lateralSlope(s.z);
    // Seen from the car: straight ahead stays in the middle, so a bend is a bend.
    const at = (z: number): number => mid - Math.max(-62, Math.min(62, (s.road!.lateral(z) - here - slope * (z - s.z)) * 0.3)), px = (z: number): number => x0 + ((z - s.z + BEHIND) / (AHEAD + BEHIND)) * (x1 - x0);
    g.lineCap = g.lineJoin = 'round';
    for (const [w, c] of [[17, '#25323d'], [13, '#4b5f70'], [2, '#0d151c']] as const) {
      g.strokeStyle = c;
      g.lineWidth = w;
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
    g.fillStyle = '#5fd0ff';
    g.beginPath(); g.moveTo(px(s.z) + 15, mid); g.lineTo(px(s.z) - 10, mid - 11); g.lineTo(px(s.z) - 4, mid); g.lineTo(px(s.z) - 10, mid + 11); g.fill();
  }
}
