// What stands on the players' number plates (plates.ts): one picture with a row for each place in a room, painted again only when a
// name changes. White with dark letters, a thin rim, two screws, some dirt low in the corners, and the game's own small green road
// sign with a K where others have their country.
import * as THREE from 'three';
import { MAX_PLAYERS } from '../net/protocol';
import { LETTERS } from '../world/landmarks';

/** The plate, metres; how far its screws are from the middle; and the pixels of a row. */
export const PLATE = { wide: 0.52, high: 0.11, screw: 0.246, pixels: [512, 128] } as const;
export const ROWS = MAX_PLAYERS;
/** On the plates of whoever has no name yet. */
export const NO_NAME = 'KINDRIVE';

/** The room for the name, mm from the upper left: its middle and its size; how high a capital is at most. */
export const NAME = { x: 285, y: 55.5, wide: 404, high: 78, capital: 64 } as const;
/** Long names are first drawn narrower, down to this share, and only then smaller. */
export const NARROW = 0.68;
const PAPER = '#ffffff', INK = '#0d1013', SIGN = '#0f7a4a', FONT = `700 100px ${LETTERS}`;

/** As on a plate: capitals, in the scripts that have them on every computer. (A letter whose capital is two letters stays as it is: a name must not change.) */
export const capitals = (name: string): string => name.replace(/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/gu, (c) => { const big = c.toUpperCase(); return big.length === c.length ? big : c; });
/** Does this name run from right to left? What its first letter says. */
export const runsLeft = (name: string): boolean => /^\P{L}*[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u.test(name);

/** How much wider and higher than with letters of 100 mm a name is drawn, by its size then: `wide`, `high` all of it, `capital` a capital letter. */
export function fitted(wide: number, high: number, capital: number): readonly [number, number] {
  const tall = Math.min(NAME.capital / Math.max(capital, 1), NAME.high / Math.max(high, 1)), across = Math.min(tall, NAME.wide / Math.max(wide, 1));
  return [across, Math.min(tall, across / NARROW)];
}

/** The part of a plate that shows a name of this size (mm) alone, as big as it goes without its letters getting out of shape: middle and size, as shares of the plate, from its lower left. */
export function closeUp(wide: number, high: number): readonly [number, number, number, number] {
  const W = PLATE.wide * 1000, H = PLATE.high * 1000, across = W / (wide + 16), up = H / (high + 18), a = 1 / Math.min(across, up * 1.3), b = 1 / Math.min(up, across * 1.4);
  const inside = (at: number, size: number): number => Math.min(1 - size / 2, Math.max(size / 2, at));
  return a >= 1 || b >= 1 ? WHOLE : [inside(NAME.x / W, a), inside(1 - NAME.y / H, b), a, b];
}
const WHOLE = [0.5, 0.5, 1, 1] as const;

/** A rectangle with round corners as a path. */
function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** One plate, in mm from its upper left corner. Gives back where the name on it is (closeUp). */
function paint(g: CanvasRenderingContext2D, name: string): readonly [number, number, number, number] {
  const W = PLATE.wide * 1000, H = PLATE.high * 1000;
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
  // Dirt from the road, low in the corners and along the lower edge; and the shade of the holder along the upper one.
  for (const [x, y, r, k] of [[4, H, 78, 0.5], [W - 2, H + 4, 92, 0.46], [150, H + 12, 60, 0.22], [372, H + 14, 66, 0.22], [0, 0, 28, 0.24], [W, 2, 24, 0.2]] as const) {
    const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(104,88,64,${k})`); s.addColorStop(0.55, `rgba(112,96,72,${k * 0.38})`); s.addColorStop(1, 'rgba(112,96,72,0)');
    g.fillStyle = s; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const shade = g.createLinearGradient(0, 0, 0, 7); shade.addColorStop(0, 'rgba(0,0,0,0.4)'); shade.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = shade; g.fillRect(0, 0, W, 7);
  g.strokeStyle = INK; g.lineWidth = 2.4; round(g, 5.6, 5.6, W - 11.2, H - 11.2, 7); g.stroke();
  // The screws.
  for (const x of [W / 2 - PLATE.screw * 1000, W / 2 + PLATE.screw * 1000]) {
    const s = g.createRadialGradient(x - 1.2, H / 2 - 1.4, 0.4, x, H / 2, 4.4); s.addColorStop(0, '#e8ebee'); s.addColorStop(0.6, '#9aa1a8'); s.addColorStop(1, '#4e555c');
    g.fillStyle = s; g.beginPath(); g.arc(x, H / 2, 4.2, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = '#2c3136'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(x - 2.4, H / 2 + 1.5); g.lineTo(x + 2.4, H / 2 - 1.5); g.stroke();
  }
  // The sign.
  g.fillStyle = SIGN; round(g, 28, 28, 42, 54, 7); g.fill();
  g.strokeStyle = '#eef4ee'; g.lineWidth = 2.2; round(g, 31.4, 31.4, 35.2, 47.2, 4.6); g.stroke();
  g.fillStyle = '#ffffff'; g.font = FONT; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.direction = 'ltr';
  write(g, 'K', 49, 55, 0.4, 0.4);
  // The name.
  g.fillStyle = INK; g.direction = runsLeft(name) ? 'rtl' : 'ltr';
  const text = capitals(name), size = g.measureText(text), wide = size.actualBoundingBoxLeft + size.actualBoundingBoxRight, high = size.actualBoundingBoxAscent + size.actualBoundingBoxDescent, [across, tall] = fitted(wide, high, g.measureText('H').actualBoundingBoxAscent);
  write(g, text, NAME.x, NAME.y, across, tall);
  return closeUp(wide * across, high * tall);
}

/** Text with its middle at (x, y), whatever its letters are, `across` and `tall` times its size. */
function write(g: CanvasRenderingContext2D, text: string, x: number, y: number, across: number, tall: number): void {
  const m = g.measureText(text);
  g.save(); g.translate(x, y); g.scale(across, tall);
  g.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  g.restore();
}

export class PlatePicture {
  readonly texture: THREE.CanvasTexture | null = null;
  private readonly names: string[] = Array.from({ length: ROWS }, () => NO_NAME);
  private readonly boxes: (readonly [number, number, number, number])[] = this.names.map(() => WHOLE);
  private readonly g: CanvasRenderingContext2D | null = null;

  constructor() {
    if (typeof document === 'undefined') return; // (the tests have no page)
    const c = document.createElement('canvas');
    [c.width, c.height] = [PLATE.pixels[0], PLATE.pixels[1] * ROWS];
    this.g = c.getContext('2d');
    const t = (this.texture = new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8; // (on Low too: a few pixels, and a name that can be read from beside)
    this.all();
    // Again in the right letters once they have come.
    void document.fonts?.load(FONT).then(() => { this.all(); }, () => { /* the system's letters do */ });
  }

  /** What stands in a row; empty: the game's own name. Painted only when it is another one than before. */
  name(row: number, name: string): void {
    const text = name || NO_NAME;
    if (row < 0 || row >= ROWS || this.names[row] === text) return;
    this.names[row] = text;
    this.row(row);
  }

  /** The part of a row with the name alone (closeUp). */
  nameAt(row: number): readonly [number, number, number, number] { return this.boxes[row] ?? WHOLE; }

  private all(): void { for (let i = 0; i < ROWS; i++) this.row(i); }

  private row(i: number): void {
    const g = this.g, [w, h] = PLATE.pixels;
    if (!g || !this.texture) return;
    g.save();
    g.beginPath(); g.rect(0, i * h, w, h); g.clip(); // (marks piled on a letter reach far beyond it: not onto the plate of the next player)
    g.translate(0, i * h); g.scale(w / (PLATE.wide * 1000), h / (PLATE.high * 1000));
    this.boxes[i] = paint(g, this.names[i]);
    g.restore();
    this.texture.needsUpdate = true;
  }
}
