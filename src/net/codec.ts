// Binary car-state codec: the 44-byte little-endian layout documented in protocol.ts.
// Neither function allocates: values go straight between the record and the DataView.
import type { CarStateRecord } from './contracts';
import { CAR_STATE_BYTES, CAR_STATE_TYPE } from './protocol';

const I32_MIN = -2147483648;
const I32_MAX = 2147483647;
const I16_MIN = -32768;
const I16_MAX = 32767;

/** Smallest-three: each kept component lies in [-1/sqrt2, 1/sqrt2] and maps to 10 bits. */
const Q_MAX = Math.SQRT1_2;
const Q_STEPS = 1023;
const Q_SCALE = Q_STEPS / (2 * Q_MAX);
/** The rest of such a step goes along in 32nds (5 bits, 0 = -16), the rest of a centimetre or millisecond in 256ths (i8). */
const Q_FINE = 32;
const FINE = 256;

/** Round and clamp to [lo, hi]; NaN becomes 0 (DataView would otherwise wrap or write garbage). */
function quantize(value: number, scale: number, lo: number, hi: number): number {
  const v = Math.round(value * scale);
  if (v !== v) return 0;
  return v < lo ? lo : v > hi ? hi : v;
}

function packComponent(c: number): number {
  return quantize(c + Q_MAX, Q_SCALE, 0, Q_STEPS);
}

/** What packComponent left of it, 0..31. */
function restComponent(c: number, bits: number): number {
  return quantize((c + Q_MAX) * Q_SCALE - bits, Q_FINE, -Q_FINE / 2, Q_FINE / 2 - 1) + Q_FINE / 2;
}

function unpackComponent(bits: number, rest: number): number {
  return (bits + (rest - Q_FINE / 2) / Q_FINE) / Q_SCALE - Q_MAX;
}

/** What `coarse`, the whole number that was sent for `value`, left of it, in 256ths. 0 for what had to be cut off, and for NaN. */
function remainder(value: number, coarse: number): number {
  const r = value - coarse;
  return r >= -0.51 && r <= 0.51 ? quantize(r, FINE, -128, 127) : 0;
}

/** The last four bytes, once the whole numbers are in. (Beside encodeCarState, for the same reason as packQuaternion.) */
function packRest(view: DataView, rec: CarStateRecord): void {
  view.setInt8(40, remainder(rec.px * 100, view.getInt32(9, true)));
  view.setInt8(41, remainder(rec.pz * 100, view.getInt32(13, true)));
  view.setInt8(42, remainder(rec.py * 100, view.getInt16(17, true)));
  view.setInt8(43, remainder(rec.runMs, view.getInt32(1, true)));
}

/**
 * Smallest-three packing of rec's quaternion (normalised first; degenerate input packs as identity).
 * It takes the record and writes into the view itself, because passing doubles into, or a u32 out of,
 * a call that the JIT does not inline boxes them (a heap allocation per call).
 */
function packQuaternion(view: DataView, offset: number, fineAt: number, rec: CarStateRecord): void {
  let x = rec.qx, y = rec.qy, z = rec.qz, w = rec.qw;
  let n = Math.sqrt(x * x + y * y + z * z + w * w);
  if (!(n > 1e-9) || !Number.isFinite(n)) {
    x = 0; y = 0; z = 0; w = 1; n = 1;
  }
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z), aw = Math.abs(w);
  let idx = 3;
  let big = aw;
  if (ax > big) { idx = 0; big = ax; }
  if (ay > big) { idx = 1; big = ay; }
  if (az > big) { idx = 2; big = az; }
  // q and -q are the same rotation: flip the sign so the dropped component is positive.
  const largest = idx === 0 ? x : idx === 1 ? y : idx === 2 ? z : w;
  const k = (largest < 0 ? -1 : 1) / n;
  // The three kept components in x, y, z, w order, skipping the dropped one.
  let a = x, b = y, c = z;
  if (idx === 0) { a = y; b = z; c = w; }
  else if (idx === 1) { b = z; c = w; }
  else if (idx === 2) { c = w; }
  a *= k; b *= k; c *= k;
  const pa = packComponent(a), pb = packComponent(b), pc = packComponent(c);
  // Same bytes as setUint32(bits >>> 0), but an int32 never needs boxing.
  view.setInt32(offset, (idx << 30) | (pa << 20) | (pb << 10) | pc, true);
  view.setUint16(fineAt, (restComponent(a, pa) << 10) | (restComponent(b, pb) << 5) | restComponent(c, pc), true);
}

function unpackQuaternion(view: DataView, offset: number, fineAt: number, out: CarStateRecord): void {
  const bits = view.getUint32(offset, true), fine = view.getUint16(fineAt, true);
  const idx = bits >>> 30;
  const a = unpackComponent((bits >>> 20) & 1023, (fine >>> 10) & 31);
  const b = unpackComponent((bits >>> 10) & 1023, (fine >>> 5) & 31);
  const c = unpackComponent(bits & 1023, fine & 31);
  const rest = 1 - a * a - b * b - c * c;
  const d = rest > 0 ? Math.sqrt(rest) : 0;
  let x: number, y: number, z: number, w: number;
  if (idx === 0) { x = d; y = a; z = b; w = c; }
  else if (idx === 1) { x = a; y = d; z = b; w = c; }
  else if (idx === 2) { x = a; y = b; z = d; w = c; }
  else { x = a; y = b; z = c; w = d; }
  // Only a malformed frame can have a^2 + b^2 + c^2 > 1; renormalise so the result is always unit.
  const n = Math.sqrt(x * x + y * y + z * z + w * w);
  out.qx = x / n; out.qy = y / n; out.qz = z / n; out.qw = w / n;
}

/** Write a car state into a CAR_STATE_BYTES-long view (see protocol.ts for the layout). */
export function encodeCarState(rec: CarStateRecord, view: DataView): void {
  view.setUint8(0, CAR_STATE_TYPE);
  // Modulo 2^32 (| 0 wraps, and maps NaN to 0): run times before t0 (the countdown) decode back as
  // negative. Written as int32: same bytes as the u32, and a u32 above 2^31 would be boxed.
  view.setInt32(1, Math.round(rec.runMs) | 0, true);
  view.setUint8(5, rec.playerId & 0xff);
  view.setUint8(6, rec.flags & 0xff);
  view.setUint16(7, rec.tick & 0xffff, true);
  view.setInt32(9, quantize(rec.px, 100, I32_MIN, I32_MAX), true);
  view.setInt32(13, quantize(rec.pz, 100, I32_MIN, I32_MAX), true);
  view.setInt16(17, quantize(rec.py, 100, I16_MIN, I16_MAX), true);
  packQuaternion(view, 19, 38, rec);
  view.setInt16(23, quantize(rec.vx, 100, I16_MIN, I16_MAX), true);
  view.setInt16(25, quantize(rec.vy, 100, I16_MIN, I16_MAX), true);
  view.setInt16(27, quantize(rec.vz, 100, I16_MIN, I16_MAX), true);
  view.setInt16(29, quantize(rec.wx, 1000, I16_MIN, I16_MAX), true);
  view.setInt16(31, quantize(rec.wy, 1000, I16_MIN, I16_MAX), true);
  view.setInt16(33, quantize(rec.wz, 1000, I16_MIN, I16_MAX), true);
  view.setInt8(35, quantize(rec.steer, 127, -127, 127));
  view.setUint8(36, quantize(rec.throttle, 255, 0, 255));
  view.setUint8(37, quantize(rec.brake, 255, 0, 255));
  packRest(view, rec);
}

/**
 * Read a car state from a CAR_STATE_BYTES-long view into `out`. Returns false (and leaves `out`
 * untouched) if the frame has the wrong length or type byte. The run time is read as a signed 32-bit
 * value, so samples sent during the countdown (before t0) come back negative.
 */
export function decodeCarState(view: DataView, out: CarStateRecord, at = 0): boolean {
  if (view.byteLength - at !== CAR_STATE_BYTES || view.getUint8(at) !== CAR_STATE_TYPE) return false;
  out.runMs = view.getInt32(at + 1, true) + view.getInt8(at + 43) / FINE;
  out.playerId = view.getUint8(at + 5);
  out.flags = view.getUint8(at + 6);
  out.tick = view.getUint16(at + 7, true);
  out.px = (view.getInt32(at + 9, true) + view.getInt8(at + 40) / FINE) / 100;
  out.pz = (view.getInt32(at + 13, true) + view.getInt8(at + 41) / FINE) / 100;
  out.py = (view.getInt16(at + 17, true) + view.getInt8(at + 42) / FINE) / 100;
  unpackQuaternion(view, at + 19, at + 38, out);
  out.vx = view.getInt16(at + 23, true) / 100;
  out.vy = view.getInt16(at + 25, true) / 100;
  out.vz = view.getInt16(at + 27, true) / 100;
  out.wx = view.getInt16(at + 29, true) / 1000;
  out.wy = view.getInt16(at + 31, true) / 1000;
  out.wz = view.getInt16(at + 33, true) / 1000;
  const steer = view.getInt8(at + 35) / 127;
  out.steer = steer < -1 ? -1 : steer;
  out.throttle = view.getUint8(at + 36) / 255;
  out.brake = view.getUint8(at + 37) / 255;
  return true;
}

/** A blank record, for reuse. */
export function newCarStateRecord(): CarStateRecord {
  return {
    playerId: 0, flags: 0, tick: 0, runMs: 0, px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, steer: 0, throttle: 0, brake: 0,
  };
}
