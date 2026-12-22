// Generated textures for the cockpit (placeholder art until P6, built to the planned budget):
// one 2048x2048 material atlas and one 1024x1024 gauge-face texture.
import * as THREE from 'three';
import { Rng } from '../core/prng';

/** Atlas quadrants (u0, v0, u1, v1). */
export const ATLAS = {
  plastic: [0, 0, 0.5, 0.5] as const,
  fabric: [0.5, 0, 1, 0.5] as const,
  headliner: [0, 0.5, 0.5, 1] as const,
  leather: [0.5, 0.5, 1, 1] as const,
};

export function createCockpitAtlas(anisotropy: number): THREE.CanvasTexture {
  const S = 2048, H = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rng = new Rng(77);
  const noise = (x0: number, y0: number, base: number, spread: number, count: number, size: number) => {
    for (let i = 0; i < count; i++) {
      const l = base + Math.floor((rng.next() - 0.5) * spread);
      g.fillStyle = `rgb(${l},${l},${l})`;
      g.fillRect(x0 + rng.next() * H, y0 + rng.next() * H, size, size);
    }
  };
  // Canvas y grows downward; three's v grows upward. v0..0.5 is the bottom half of the canvas.
  // plastic: bottom-left
  g.fillStyle = 'rgb(200,200,200)';
  g.fillRect(0, H, H, H);
  noise(0, H, 200, 30, 60000, 2);
  // fabric: bottom-right, woven stripes
  g.fillStyle = 'rgb(190,190,190)';
  g.fillRect(H, H, H, H);
  for (let y = 0; y < H; y += 6) {
    g.fillStyle = y % 12 === 0 ? 'rgb(170,170,170)' : 'rgb(210,210,210)';
    g.fillRect(H, H + y, H, 3);
  }
  noise(H, H, 190, 40, 40000, 2);
  // headliner: top-left, soft speckle
  g.fillStyle = 'rgb(225,225,225)';
  g.fillRect(0, 0, H, H);
  noise(0, 0, 225, 18, 50000, 3);
  // leather: top-right, pebbled
  g.fillStyle = 'rgb(185,185,185)';
  g.fillRect(H, 0, H, H);
  for (let i = 0; i < 26000; i++) {
    const l = 170 + Math.floor(rng.next() * 30);
    g.fillStyle = `rgb(${l},${l},${l})`;
    g.beginPath();
    g.arc(H + rng.next() * H, rng.next() * H, 2 + rng.next() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Two dial faces side by side: speedometer (left half, 0-240 km/h) and rev counter (right half, 0-8). */
export function createGaugeTexture(): THREE.CanvasTexture {
  const S = 1024, R = S / 4;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S / 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0d10';
  g.fillRect(0, 0, S, S / 2);
  const dial = (cx: number, max: number, step: number, label: string, red: number) => {
    const cy = S / 4;
    g.lineWidth = 6;
    g.strokeStyle = '#59606b';
    g.beginPath();
    g.arc(cx, cy, R - 10, 0, Math.PI * 2);
    g.stroke();
    for (let v = 0; v <= max; v += step / 2) {
      const a = (-225 + (v / max) * 270) * (Math.PI / 180);
      const major = Math.abs(v % step) < 1e-6;
      const r0 = R - (major ? 46 : 32);
      g.strokeStyle = v >= red ? '#d0453a' : '#e9ecef';
      g.lineWidth = major ? 6 : 3;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * (R - 18), cy + Math.sin(a) * (R - 18));
      g.stroke();
      if (major) {
        g.fillStyle = '#e9ecef';
        g.font = 'bold 30px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(max > 20 ? v : v), cx + Math.cos(a) * (R - 78), cy + Math.sin(a) * (R - 78));
      }
    }
    g.fillStyle = '#93a1b3';
    g.font = '26px system-ui, sans-serif';
    g.fillText(label, cx, cy + R * 0.45);
  };
  dial(S / 4, 240, 20, 'km/h', 1e9);
  dial((3 * S) / 4, 8, 1, 'x1000 rpm', 6.5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Small screen on the dash, redrawn at most 10 times a second. */
export class DashDisplay {
  readonly texture: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private last = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    this.g = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  update(now: number, speedKmh: number, gear: number, distanceKm: number, mph = false): void {
    if (now - this.last < 100) return;
    this.last = now;
    const g = this.g;
    const k = mph ? 0.621371 : 1;
    g.fillStyle = '#05080b';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#7fd6ff';
    g.font = 'bold 64px system-ui, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillText(String(Math.round(speedKmh * k)).padStart(3, ' '), 16, 78);
    g.font = '22px system-ui, sans-serif';
    g.fillStyle = '#93a1b3';
    g.fillText(mph ? 'mph' : 'km/h', 140, 78);
    g.fillText(gear < 0 ? 'Gear R' : `Gear ${gear}`, 16, 112);
    g.fillText(`${(distanceKm * k).toFixed(1)} ${mph ? 'mi' : 'km'}`, 140, 112);
    this.texture.needsUpdate = true;
  }
}
