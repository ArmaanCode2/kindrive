// A small reader for binary glTF files, enough for the car models: every mesh part with its material, in world
// coordinates. No textures, no animation. Compressed (Draco, meshopt, quantised) files are not read.
import { readFileSync } from 'node:fs';

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPE = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

const times = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [p, q, r] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1];
}

/** [{ node, path (names of the nodes above it), material, p: Float32Array (x y z), n: Float32Array, i: Uint32Array, c: colours or null }] */
export function readGlb(file) {
  const buf = readFileSync(file), jsonLength = buf.readUInt32LE(12), j = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
  const bin = buf.subarray(20 + jsonLength + 8), at = bin.byteOffset;
  const read = (index) => {
    const a = j.accessors[index], v = j.bufferViews[a.bufferView], T = TYPE[a.componentType], k = SIZE[a.type], step = v.byteStride ?? k * T.BYTES_PER_ELEMENT, out = new T(a.count * k);
    const data = new DataView(bin.buffer, at + (v.byteOffset ?? 0) + (a.byteOffset ?? 0)), get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) out[i * k + c] = data[get](i * step + c * T.BYTES_PER_ELEMENT, true);
    return out;
  };
  const parts = [];
  const walk = (index, parent, path = '') => {
    const n = j.nodes[index], m = times(parent, local(n));
    for (const q of n.mesh === undefined ? [] : j.meshes[n.mesh].primitives) {
      const p = Float32Array.from(read(q.attributes.POSITION)), nor = q.attributes.NORMAL === undefined ? new Float32Array(p.length) : Float32Array.from(read(q.attributes.NORMAL));
      const flip = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = [p[i], p[i + 1], p[i + 2]], [a, b, c] = [nor[i], nor[i + 1], nor[i + 2]];
        for (let r = 0; r < 3; r++) { p[i + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]; nor[i + r] = m[r] * a + m[4 + r] * b + m[8 + r] * c; }
        const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l;
      }
      const idx = q.indices === undefined ? Uint32Array.from({ length: p.length / 3 }, (_, i) => i) : Uint32Array.from(read(q.indices));
      if (flip) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
      let c = null; // vertex colours as r g b a, 0..1
      if (q.attributes.COLOR_0 !== undefined) { const a = j.accessors[q.attributes.COLOR_0], raw = read(q.attributes.COLOR_0), k = SIZE[a.type], top = a.componentType === 5126 ? 1 : a.componentType === 5121 ? 255 : 65535; c = Float32Array.from({ length: a.count * 4 }, (_, i) => (i % 4 < k ? raw[(i >> 2) * k + (i % 4)] / top : 1)); }
      parts.push({ node: n.name ?? '', path, material: j.materials?.[q.material]?.name ?? '', p, n: nor, i: idx, c });
    }
    for (const c of n.children ?? []) walk(c, m, `${path}/${n.name ?? ''}`);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return parts;
}
