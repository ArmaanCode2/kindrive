// A small reader for glTF files as Sketchfab gives them (scene.gltf with scene.bin and textures/, or one .glb): every mesh part
// with its material, places and normals in the file's world, and the colour of its texture at any point. No animation. Nothing
// but Node is needed.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const READ = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const UNIT = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

const times = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [p, q, r] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1];
}

/** A PNG as { width, height, rgba }: 8 bits a channel (grey, grey with alpha, colour, palette, colour with alpha), not interlaced. */
export function readPng(file) {
  const b = readFileSync(file); let at = 8, w = 0, h = 0, depth = 0, kind = 0, palette = null, clear = null; const data = [];
  while (at < b.length) {
    const n = b.readUInt32BE(at), name = b.toString('latin1', at + 4, at + 8), d = b.subarray(at + 8, at + 8 + n); at += 12 + n;
    if (name === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; kind = d[9]; if (d[12]) throw new Error(`${file}: interlaced`); }
    else if (name === 'PLTE') palette = d; else if (name === 'tRNS') clear = d; else if (name === 'IDAT') data.push(d); else if (name === 'IEND') break;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind], raw = inflateSync(Buffer.concat(data)), wide = depth === 16 ? 2 : 1, step = channels * wide, row = Math.ceil((w * channels * depth) / 8), lines = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const how = raw[y * (row + 1)], from = y * (row + 1) + 1, to = y * row;
    for (let i = 0; i < row; i++) {
      const left = i >= step ? lines[to + i - step] : 0, up = y ? lines[to + i - row] : 0, corner = y && i >= step ? lines[to + i - row - step] : 0; let add = 0;
      if (how === 1) add = left; else if (how === 2) add = up; else if (how === 3) add = (left + up) >> 1;
      else if (how === 4) { const p = left + up - corner, a = Math.abs(p - left), c = Math.abs(p - up), e = Math.abs(p - corner); add = a <= c && a <= e ? left : c <= e ? up : corner; }
      lines[to + i] = (raw[from + i] + add) & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4), bit = (y, i) => (depth >= 8 ? lines[y * row + i * wide] : (lines[y * row + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, v = (k) => bit(y, x * channels + k); rgba[o + 3] = 255;
    if (kind === 3) { const k = v(0); rgba[o] = palette[k * 3]; rgba[o + 1] = palette[k * 3 + 1]; rgba[o + 2] = palette[k * 3 + 2]; if (clear && k < clear.length) rgba[o + 3] = clear[k]; }
    else if (channels < 3) { rgba[o] = rgba[o + 1] = rgba[o + 2] = depth < 8 ? (v(0) * 255) / ((1 << depth) - 1) : v(0); if (channels === 2) rgba[o + 3] = v(1); }
    else { for (let k = 0; k < channels; k++) rgba[o + k] = v(k); }
  }
  return { width: w, height: h, rgba };
}

/** `where`: a .glb, a .gltf or the folder with scene.gltf in it. */
export function readModel(where) {
  const file = statSync(where).isDirectory() ? join(where, 'scene.gltf') : where, buf = readFileSync(file), dir = dirname(file); let j, bin;
  if (buf.toString('latin1', 0, 4) === 'glTF') { const n = buf.readUInt32LE(12); j = JSON.parse(buf.toString('utf8', 20, 20 + n)); bin = [buf.subarray(28 + n)]; }
  else { j = JSON.parse(buf.toString('utf8')); bin = j.buffers.map((b) => readFileSync(join(dir, decodeURIComponent(b.uri)))); }
  const read = (index) => {
    const a = j.accessors[index], v = j.bufferViews[a.bufferView], k = SIZE[a.type], n = BYTES[a.componentType], step = v.byteStride ?? k * n, b = bin[v.buffer], d = new DataView(b.buffer, b.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0)), unit = a.normalized ? 1 / UNIT[a.componentType] : 1, out = new Float64Array(a.count * k), get = READ[a.componentType];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < k; c++) out[i * k + c] = d[get](i * step + c * n, true) * unit;
    return out;
  };
  const images = new Map(), image = (index) => { if (index === undefined) return null; if (!images.has(index)) { const f = join(dir, decodeURIComponent(j.images[j.textures[index].source].uri ?? '')); images.set(index, /\.png$/i.test(f) && existsSync(f) ? readPng(f) : null); } return images.get(index); };
  /** A picture of a material: its file, which of the points' places on pictures it goes by, and how those are moved. */
  const placed = (t) => { if (!t) return null; const x = t.extensions?.KHR_texture_transform ?? {}; return { file: decodeURIComponent(j.images[j.textures[t.index].source].uri ?? '').split('/').pop(), set: x.texCoord ?? t.texCoord ?? 0, scale: x.scale ?? [1, 1], offset: x.offset ?? [0, 0], turn: x.rotation ?? 0, strength: t.scale ?? 1 }; };
  const materials = (j.materials ?? []).map((m) => { const p = m.pbrMetallicRoughness ?? {}, s = m.extensions?.KHR_materials_pbrSpecularGlossiness; return { name: m.name ?? '', color: p.baseColorFactor ?? s?.diffuseFactor ?? [1, 1, 1, 1], texture: p.baseColorTexture?.index ?? s?.diffuseTexture?.index, metal: p.metallicFactor ?? 1, rough: p.roughnessFactor ?? 1, picture: placed(p.baseColorTexture), bumps: placed(m.normalTexture), alpha: m.alphaMode ?? 'OPAQUE', glow: m.emissiveFactor ?? [0, 0, 0] }; });
  const parts = [];
  const walk = (index, parent, path) => {
    const n = j.nodes[index], m = times(parent, local(n)), down = `${path}/${n.name ?? ''}`;
    for (const q of n.mesh === undefined ? [] : j.meshes[n.mesh].primitives) {
      if ((q.mode ?? 4) !== 4) continue;
      const p = Float32Array.from(read(q.attributes.POSITION)), nor = q.attributes.NORMAL === undefined ? new Float32Array(p.length) : Float32Array.from(read(q.attributes.NORMAL));
      const uv = q.attributes.TEXCOORD_0 === undefined ? null : Float32Array.from(read(q.attributes.TEXCOORD_0));
      const uvs = [0, 1, 2, 3, 4, 5].map((k) => (q.attributes[`TEXCOORD_${k}`] === undefined ? null : Float32Array.from(read(q.attributes[`TEXCOORD_${k}`]))));
      // Normals turn with the inverse transpose, so that an uneven scale does not bend them.
      const c = (a, b) => m[a] * m[b], co = [c(5, 10) - c(6, 9), c(6, 8) - c(4, 10), c(4, 9) - c(5, 8), c(2, 9) - c(1, 10), c(0, 10) - c(2, 8), c(1, 8) - c(0, 9), c(1, 6) - c(2, 5), c(2, 4) - c(0, 6), c(0, 5) - c(1, 4)], det = m[0] * co[0] + m[1] * co[1] + m[2] * co[2], sign = Math.sign(det) || 1;
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = [p[i], p[i + 1], p[i + 2]], [a, b, d] = [nor[i], nor[i + 1], nor[i + 2]];
        for (let r = 0; r < 3; r++) { p[i + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]; nor[i + r] = sign * (co[r] * a + co[3 + r] * b + co[6 + r] * d); }
        const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l;
      }
      const idx = q.indices === undefined ? Uint32Array.from({ length: p.length / 3 }, (_, i) => i) : Uint32Array.from(read(q.indices));
      if (det < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
      const look = materials[q.material] ?? { name: '', color: [1, 1, 1, 1] };
      parts.push({ node: n.name ?? '', path: down, material: look.name, look, p, n: nor, uv, uvs, i: idx });
    }
    for (const k of n.children ?? []) walk(k, m, down);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], '');
  /** The colour (r g b a, 0..1, as in the picture) of part `q` at texture place u, v. */
  const colorAt = (q, u, v) => {
    const t = image(q.look.texture), f = q.look.color; if (!t || !q.uv) return f;
    const x = Math.min(t.width - 1, Math.floor((u - Math.floor(u)) * t.width)), y = Math.min(t.height - 1, Math.floor((v - Math.floor(v)) * t.height)), o = (y * t.width + x) * 4;
    return [0, 1, 2, 3].map((k) => (t.rgba[o + k] / 255) * f[k]);
  };
  return { parts, colorAt, materials };
}
