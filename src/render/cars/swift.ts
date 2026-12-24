// Sitting in the Swift (inside.ts says what each entry means): two round dials with a small colour display between them, as in the
// model, and the map on the tablet in the middle of the dash.
import { arrows, face, gearOf, map, needle, speedOf, unitOf, wayOf, type DialLook } from './dials';
import type { CarInside, DashState } from './inside';

/** The picture: the instruments on the left, the tablet on the right. */
const WIDE = 1312, HIGH = 340, DASH = 780, TABLET = DASH + 8;
/** The dials: how far in from the sides, height, radius; and the display between them. */
const REVS = 180, SPEED = DASH - 180, MIDDLE = 178, RADIUS = 128, BOX = { x: 330, y: 58, w: 120, h: 232 } as const;
const FONT = 'system-ui, sans-serif', INK = '#f1f4f6', QUIET = '#8d9aa6', BLUE = '#58b9f0';

const REV_FACE: DialLook = { marks: ['0', '1', '2', '3', '4', '5', '6', '7', '8'], between: 4, ink: INK, needle: '#ff5136', redFrom: 0.8, red: '#e23a2c', size: 0.21 };
const KMH_FACE: DialLook = { marks: ['0', '40', '80', '120', '160', '200', '240'], between: 4, ink: INK, needle: '#ff5136', size: 0.2 };
const MPH_FACE: DialLook = { ...KMH_FACE, marks: ['0', '20', '40', '60', '80', '100', '120', '140'], between: 4 };
const KMH_MOST = 240, MPH_MOST = 140, REV_MOST = 8000;

/** What never changes on the instruments, drawn once for each unit. */
const plates: [HTMLCanvasElement | null, HTMLCanvasElement | null] = [null, null];
function plate(mph: boolean, redline: number): HTMLCanvasElement {
  let c = plates[mph ? 1 : 0];
  if (c) return c;
  c = plates[mph ? 1 : 0] = document.createElement('canvas');
  c.width = DASH; c.height = HIGH;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050607'; g.fillRect(0, 0, DASH, HIGH);
  REV_FACE.redFrom = Math.min(0.97, redline / REV_MOST);
  for (const x of [REVS, SPEED]) {
    const shade = g.createRadialGradient(x, MIDDLE, RADIUS * 0.2, x, MIDDLE, RADIUS * 1.1);
    shade.addColorStop(0, '#1b2025'); shade.addColorStop(0.75, '#0d1013'); shade.addColorStop(1, '#07090a');
    g.fillStyle = shade; g.beginPath(); g.arc(x, MIDDLE, RADIUS * 1.1, 0, Math.PI * 2); g.fill();
    // The ring round each: light metal, with a thin blue line inside.
    g.strokeStyle = '#9aa3ab'; g.lineWidth = 5; g.beginPath(); g.arc(x, MIDDLE, RADIUS * 1.1, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#1f5f86'; g.lineWidth = 2; g.beginPath(); g.arc(x, MIDDLE, RADIUS * 1.05, 0, Math.PI * 2); g.stroke();
  }
  face(g, REVS, MIDDLE, RADIUS, REV_FACE);
  face(g, SPEED, MIDDLE, RADIUS, mph ? MPH_FACE : KMH_FACE);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = QUIET; g.font = `500 21px ${FONT}`;
  g.fillText('x1000', REVS, MIDDLE + RADIUS * 0.74); g.fillText(mph ? 'mph' : 'km/h', SPEED, MIDDLE + RADIUS * 0.74);
  g.fillStyle = '#0a1016'; g.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
  g.strokeStyle = '#27323b'; g.lineWidth = 2; g.strokeRect(BOX.x, BOX.y, BOX.w, BOX.h);
  return c;
}

function draw(g: CanvasRenderingContext2D, s: DashState): void {
  const speed = speedOf(s), revs = s.rpm / REV_MOST, mid = BOX.x + BOX.w / 2, way = wayOf(s).replace('-', '');
  g.drawImage(plate(s.mph, s.redline), 0, 0);
  needle(g, REVS, MIDDLE, RADIUS, revs, REV_FACE, '#20252a');
  needle(g, SPEED, MIDDLE, RADIUS, speed / (s.mph ? MPH_MOST : KMH_MOST), KMH_FACE, '#20252a');
  // Between them: the speed as a number, the gear, and the way.
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = INK; g.font = `700 62px ${FONT}`; g.fillText(String(Math.round(speed)), mid, BOX.y + 66);
  g.fillStyle = QUIET; g.font = `500 24px ${FONT}`; g.fillText(unitOf(s), mid, BOX.y + 94);
  g.fillStyle = '#27323b'; g.fillRect(BOX.x + 14, BOX.y + 108, BOX.w - 28, 2);
  g.fillStyle = s.rpm > s.redline * 0.95 ? '#ff5136' : BLUE; g.font = `700 66px ${FONT}`; g.fillText(gearOf(s), mid, BOX.y + 172);
  g.fillStyle = INK; g.font = `500 24px ${FONT}`; g.fillText(way, mid, BOX.y + 214);
  if (s.hazard) arrows(g, mid, 34, 70, 18);

  // The tablet: the road ahead with everybody on it, under a line with the way driven.
  g.fillStyle = '#0b1117'; g.fillRect(TABLET, 0, WIDE - TABLET, HIGH);
  map(g, s, TABLET, 48, WIDE - TABLET, HIGH - 48, '#0f1820', '#5a7084', '#2a3843', BLUE);
  g.fillStyle = '#17222b'; g.fillRect(TABLET, 0, WIDE - TABLET, 48);
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 26px ${FONT}`; g.fillText('Map', TABLET + 20, 25);
  g.textAlign = 'right'; g.fillStyle = QUIET; g.font = `500 24px ${FONT}`; g.fillText(way, WIDE - 20, 25);
}

export const SWIFT: CarInside = {
  hands: [(14 * Math.PI) / 180, (166 * Math.PI) / 180], grip: 1, lock: 2.5,
  picture: [WIDE, HIGH],
  // The instruments stand behind the opening in the dash, which hides their corners; the tablet's glass faces the driver a little.
  screens: [{ at: [0.3295, 0.937, 0.572], width: 0.3, height: 0.1308, lean: 0.12, shows: [0, 0, DASH, HIGH] }, { at: [-0.0275, 1.002, 0.4717], width: 0.23, height: 0.1475, lean: 0.14, turn: -0.137, shows: [TABLET, 0, WIDE - TABLET, HIGH] }],
  draw,
  // Mirrors: right before the model's own glass.
  mirror: { at: [0, 1.2905, 0.3685], width: 0.222, height: 0.056, turn: 0, lean: -0.058 },
  doorMirror: { at: [0.851, 1.058, 0.4495], width: 0.161, height: 0.119, turn: -0.345, lean: 0.01 },
  raise: 0.02, wipers: 0.055, roof: [1.44, 0.56, -1.3, 0.3], sill: 0.95, side: 0.78, glow: null,
};
