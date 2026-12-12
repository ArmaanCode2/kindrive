// Procedural low-poly car bodies (placeholder art until P6), built as one vertex-coloured
// geometry per model so each model is one draw call (or one instanced draw for traffic).
// Cars face +Z; y = 0 is the road surface.
import * as THREE from 'three';

export interface CarShape {
  length: number;
  width: number;
  /** Height of the lower body (bonnet/boot line). */
  bodyHeight: number;
  /** Ground clearance under the body. */
  clearance: number;
  /** Cabin start/end along z as fractions of length from the rear (0) to the front (1). */
  cabinRear: number;
  cabinFront: number;
  cabinHeight: number;
  wheelRadius: number;
  wheelInset: number;
}

export const SHAPES: Record<string, CarShape> = {
  hatch: { length: 3.9, width: 1.72, bodyHeight: 0.62, clearance: 0.2, cabinRear: 0.08, cabinFront: 0.62, cabinHeight: 0.62, wheelRadius: 0.31, wheelInset: 0.55 },
  sedan: { length: 4.6, width: 1.8, bodyHeight: 0.6, clearance: 0.18, cabinRear: 0.24, cabinFront: 0.66, cabinHeight: 0.6, wheelRadius: 0.33, wheelInset: 0.7 },
  suv: { length: 4.7, width: 1.9, bodyHeight: 0.8, clearance: 0.26, cabinRear: 0.1, cabinFront: 0.66, cabinHeight: 0.72, wheelRadius: 0.38, wheelInset: 0.72 },
  van: { length: 5.0, width: 1.95, bodyHeight: 0.9, clearance: 0.22, cabinRear: 0.02, cabinFront: 0.78, cabinHeight: 1.05, wheelRadius: 0.35, wheelInset: 0.7 },
  truck: { length: 8.5, width: 2.45, bodyHeight: 2.2, clearance: 0.45, cabinRear: 0.78, cabinFront: 0.98, cabinHeight: 0.9, wheelRadius: 0.5, wheelInset: 1.1 },
  bus: { length: 11.5, width: 2.5, bodyHeight: 2.3, clearance: 0.35, cabinRear: 0.02, cabinFront: 0.98, cabinHeight: 0.7, wheelRadius: 0.5, wheelInset: 2.2 },
  player: { length: 4.4, width: 1.8, bodyHeight: 0.62, clearance: 0.2, cabinRear: 0.22, cabinFront: 0.64, cabinHeight: 0.6, wheelRadius: 0.34, wheelInset: 0.84 },
};

const GLASS = new THREE.Color(0x1b2430);
const TRIM = new THREE.Color(0x202226);
const HEAD = new THREE.Color(0xf2efe2);
const TAIL = new THREE.Color(0xb3221c);
const TYRE = new THREE.Color(0x151517);
const RIM = new THREE.Color(0x9a9ea5);

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.Color): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Concatenate non-indexed geometries that all have position, normal and color. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const total = parts.reduce((s, g) => s + g.getAttribute(name).array.length, 0);
    const arr = new Float32Array(total);
    let off = 0;
    for (const g of parts) {
      arr.set(g.getAttribute(name).array as Float32Array, off);
      off += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere();
  return out;
}

/** The cabin's glass band (LOD 0): size and centre, road-level coordinates. */
export function cabinGlassBox(s: CarShape): { w: number; h: number; d: number; x: number; y: number; z: number } {
  const zCab0 = -s.length / 2 + s.cabinRear * s.length;
  const zCab1 = -s.length / 2 + s.cabinFront * s.length;
  const glassH = s.cabinHeight * 0.72;
  return { w: s.width * 0.9, h: glassH, d: (zCab1 - zCab0) * 0.96, x: 0, y: s.clearance + s.bodyHeight + glassH / 2, z: (zCab0 + zCab1) / 2 };
}

const SEAT_GREY = new THREE.Color(0x3b3f46);

/**
 * Car body without wheels. LOD 0 has a tapered cabin, bumpers, lights and side windows;
 * LOD 1 is three boxes. `bodyColor` is white so instanced traffic can tint it per instance.
 * `cabinGlass: false` (player cars, P3) leaves the solid glass band out and puts seat backs and a dash
 * in the cabin instead: the glass is drawn separately, see-through, so the people inside show.
 */
export function buildCarBody(s: CarShape, lod: 0 | 1, bodyColor = new THREE.Color(0xffffff), opts: { cabinGlass?: boolean } = {}): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const L = s.length, W = s.width;
  const yBody = s.clearance + s.bodyHeight / 2;
  const zCab0 = -L / 2 + s.cabinRear * L;
  const zCab1 = -L / 2 + s.cabinFront * L;
  const cabLen = zCab1 - zCab0;
  const cabMid = (zCab0 + zCab1) / 2;
  const roofY = s.clearance + s.bodyHeight + s.cabinHeight;

  parts.push(box(W, s.bodyHeight, L, 0, yBody, 0, bodyColor));
  if (lod === 1) {
    parts.push(box(W * 0.92, s.cabinHeight, cabLen, 0, roofY - s.cabinHeight / 2, cabMid, GLASS));
    return merge(parts);
  }

  // Cabin: glass band plus a body-coloured roof, slightly narrower than the body, tapered by a smaller top box.
  const glassH = s.cabinHeight * 0.72;
  const belt = s.clearance + s.bodyHeight;
  if (opts.cabinGlass ?? true) {
    const g = cabinGlassBox(s);
    parts.push(box(g.w, g.h, g.d, g.x, g.y, g.z, GLASS));
  } else {
    // Seen through the glass: four seat backs with headrests, the dash and a dark floor at the belt line.
    parts.push(box(W * 0.86, 0.02, cabLen * 0.94, 0, belt + 0.01, cabMid, TRIM));
    parts.push(box(W * 0.86, 0.12, 0.3, 0, belt + 0.06, zCab1 - 0.2, TRIM));
    for (const z of [cabMid - cabLen * 0.06, zCab0 + 0.14]) {
      for (const side of [-1, 1]) {
        parts.push(box(0.44, 0.3, 0.1, side * 0.37, belt + 0.15, z, SEAT_GREY));
        parts.push(box(0.24, 0.12, 0.09, side * 0.37, belt + 0.36, z - 0.02, SEAT_GREY));
      }
    }
  }
  parts.push(box(W * 0.84, s.cabinHeight - glassH, cabLen * 0.82, 0, roofY - (s.cabinHeight - glassH) / 2, cabMid - cabLen * 0.03, bodyColor));
  // Pillars between windows.
  for (const zf of [0.02, 0.5, 0.97]) {
    for (const side of [-1, 1]) {
      parts.push(box(0.06, glassH, 0.1, side * W * 0.451, s.clearance + s.bodyHeight + glassH / 2, zCab0 + cabLen * zf, bodyColor));
    }
  }
  // Bumpers and lights.
  parts.push(box(W * 1.01, 0.22, 0.16, 0, s.clearance + 0.12, L / 2 + 0.02, TRIM));
  parts.push(box(W * 1.01, 0.22, 0.16, 0, s.clearance + 0.12, -L / 2 - 0.02, TRIM));
  for (const side of [-1, 1]) {
    parts.push(box(W * 0.22, 0.12, 0.06, side * W * 0.34, s.clearance + s.bodyHeight * 0.72, L / 2 + 0.01, HEAD));
    parts.push(box(W * 0.24, 0.12, 0.06, side * W * 0.33, s.clearance + s.bodyHeight * 0.75, -L / 2 - 0.01, TAIL));
  }
  // Wheel arch shadows.
  for (const zSign of [-1, 1]) {
    for (const side of [-1, 1]) {
      parts.push(box(0.05, s.wheelRadius * 1.2, s.wheelRadius * 2.3, side * W * 0.5, s.wheelRadius, zSign * (L / 2 - s.wheelInset), TRIM));
    }
  }
  return merge(parts);
}

/** One wheel (tyre and rim) centred at the origin with its axle along X. */
export function buildWheel(radius: number, width: number, segments = 14): THREE.BufferGeometry {
  const tyre = paint(new THREE.CylinderGeometry(radius, radius, width, segments).rotateZ(Math.PI / 2), TYRE);
  const rimL = paint(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 1.04, segments).rotateZ(Math.PI / 2), RIM);
  return merge([tyre, rimL]);
}

/** Positions (car-local) of the four wheel centres for a shape, front-left, front-right, rear-left, rear-right. */
export function wheelPositions(s: CarShape): [number, number, number][] {
  const x = s.width / 2 - 0.12;
  const zf = s.length / 2 - s.wheelInset;
  return [[x, s.wheelRadius, zf], [-x, s.wheelRadius, zf], [x, s.wheelRadius, -zf], [-x, s.wheelRadius, -zf]];
}
