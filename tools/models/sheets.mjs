// The pictures of a car that has any (a race car's livery, dials, stitching, carbon): which goes where, and the files the game loads.
//   node tools/models/sheets.mjs <id> [folder with the unpacked models]      (default: car_models/raw; needs ffmpeg for the .webp files)
// A recipe (tools/models/cars/<id>.mjs) says in `pictures`:
//   livery   { file }: one picture for itself, the paint of the whole body. 4096 pixels wide on High, else 2048
//   cells    { name: { file, size: [w, h], bumps, part: [u0, v0, u1, v1], tint } }: pictures side by side on sheets of 2048 pixels (half as many on Low). `bumps`: the relief that belongs to it (a normal
//            map laid out the same); `file` may be missing (only relief); `part`: only this piece of it is used; `tint`: multiplied into it; `emboss`: how strongly its relief is drawn into the picture
//            as light and shade, as if lit from the middle outwards: the letters on a tyre are only relief, and too fine for what the game keeps of it
//   weaves   { name: { file } }: small pictures of relief that repeat (carbon, cloth); a look says how often
// and its looks (`looks` in the recipe) say which one is on them: `picture: name` (or 'livery'), `over: true` (what is clear in it shows the colour of the look: a badge on paint), `cut: 1` (what is clear in it is a hole: signs on a panel; 2: a net, which from far off has as many holes as it has near by), `weave: [name, times, strength]`,
// `bump`: how strong the relief of its cell is (1).
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readPng } from './gltf.mjs';

export const SHEET = 2048, WEAVE = 256;
/** Pixels of a sheet left round each cell, filled with its edge: the smaller copies of a sheet mix neighbours. */
const RIM = 8;

/** Where each cell lies: { sheet, x, y, w, h } in pixels of a sheet; and how many sheets there are. The biggest first, in rows. */
export function layout(pictures) {
  const at = {}, open = [];
  for (const [name, c] of Object.entries(pictures?.cells ?? {}).sort((a, b) => b[1].size[1] - a[1].size[1] || b[1].size[0] - a[1].size[0])) {
    const [w, h] = c.size; let done = false;
    for (let s = 0; !done; s++) {
      open[s] ??= { rows: [], used: 0 };
      let row = open[s].rows.find((r) => r.high >= h && r.high <= h * 2 && r.used + w <= SHEET);
      if (!row && open[s].used + h <= SHEET) open[s].rows.push((row = { y: open[s].used, high: h, used: 0 })), (open[s].used += h);
      if (!row) continue;
      at[name] = { sheet: s, x: row.used, y: row.y, w, h, part: c.part ?? [0, 0, 1, 1] }; row.used += w; done = true;
    }
  }
  return { at, sheets: open.length };
}
/** From a place on the model's own picture to the one on the car's sheets, 0..1. */
export const placeOn = (c, u, v) => { const [a, b, e, f] = c.part; return [(c.x + RIM + ((u - a) / (e - a)) * (c.w - 2 * RIM)) / SHEET, (c.y + RIM + ((v - b) / (f - b)) * (c.h - 2 * RIM)) / SHEET]; };

/** Where a small relief repeats over many whole pictures of the model, its places are written so many times smaller (the file keeps them in 1/16384, up to 2). */
export const spanOf = (look) => (!look.picture && look.weave && look.weave[1] < 8 ? 32 : 1);
/** The whole numbers a look needs for the shader: sheet (0 none, 1 the livery, 2 and more a sheet), weave, and whether it lies over the colour. */
export function markOf(pictures, look) {
  const l = layout(pictures), weaves = Object.keys(pictures.weaves ?? {}), cell = look.picture && look.picture !== 'livery' ? l.at[look.picture] : null;
  if (look.picture && look.picture !== 'livery' && !cell) throw new Error(`no such picture: ${look.picture}`);
  const weave = look.weave ? 1 + weaves.indexOf(look.weave[0]) : 0; if (look.weave && !weave) throw new Error(`no such weave: ${look.weave[0]}`);
  // (How often it repeats is said for the model's own picture: over a cell of a sheet it is more.)
  const more = cell ? (SHEET * (cell.part[2] - cell.part[0])) / (cell.w - 2 * RIM) : 1;
  return [look.picture === 'livery' ? 1 : cell ? 2 + cell.sheet : 0, weave, look.over || look.cut ? 1 : 0, (look.weave?.[1] ?? 0) * more * spanOf(look), look.weave?.[2] ?? 0, look.bump ?? 1, ...(look.cut ? [look.cut] : [])];
}

// ------------------------------------------------------------------ making the files

/** A piece of a picture at another size: every new pixel is the mean of what it covers. */
function sized(t, [u0, v0, u1, v1], w, h) {
  const out = new Float32Array(w * h * 4), x0 = u0 * t.width, y0 = v0 * t.height, sx = ((u1 - u0) * t.width) / w, sy = ((v1 - v0) * t.height) / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = x0 + x * sx, b = y0 + y * sy; let s = 0; const o = (y * w + x) * 4;
    if (sx <= 1 && sy <= 1) { // larger: between four
      const px = Math.max(0, Math.min(t.width - 1.001, a + sx / 2 - 0.5)), py = Math.max(0, Math.min(t.height - 1.001, b + sy / 2 - 0.5)), i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j, i1 = Math.min(t.width - 1, i + 1), j1 = Math.min(t.height - 1, j + 1);
      for (const [p, q, k] of [[i, j, (1 - fx) * (1 - fy)], [i1, j, fx * (1 - fy)], [i, j1, (1 - fx) * fy], [i1, j1, fx * fy]]) for (let c = 0; c < 4; c++) out[o + c] += t.rgba[(q * t.width + p) * 4 + c] * k;
      continue;
    }
    for (let q = Math.floor(b); q < Math.ceil(b + Math.max(sy, 1) - 1e-6); q++) for (let p = Math.floor(a); p < Math.ceil(a + Math.max(sx, 1) - 1e-6); p++) {
      const i = (Math.max(0, Math.min(t.height - 1, q)) * t.width + Math.max(0, Math.min(t.width - 1, p))) * 4; for (let c = 0; c < 4; c++) out[o + c] += t.rgba[i + c]; s++;
    }
    for (let c = 0; c < 4; c++) out[o + c] /= s || 1;
  }
  return out;
}
/** RGBA pixels as a .webp file. */
function write(file, rgba, w, h, quality, alpha) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-', '-c:v', 'libwebp', '-pix_fmt', alpha ? 'bgra' : 'bgr0', '-quality', String(quality), '-compression_level', '6', file], { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  console.log(file.split(/[\\/]/).slice(-2).join('/'), `${w} x ${h}`, Math.round(statSync(file).size / 1000), 'kB');
}
/** What is half clear has half of its light in the file: so nothing dark or bright of what is clear mixes into an edge (index.ts of skins adds the rest from below). */
const veiled = (v, a) => { const x = v / 255, l = (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * a; return Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); };
const half = (rgba, w, h) => { const out = new Uint8Array(rgba.length / 4); for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) for (let c = 0; c < 4; c++) { const o = (2 * y * w + 2 * x) * 4 + c; out[(y * (w / 2) + x) * 4 + c] = (rgba[o] + rgba[o + 4] + rgba[o + w * 4] + rgba[o + w * 4 + 4] + 2) >> 2; } return out; };

/** Relief as a grey picture twice as high: how it slopes across, and under it how it slopes down. (These files keep colours half as sharp as light and dark: small writing in relief would be gone.) */
function slopes(rgba, size) { const out = new Uint8Array(size * size * 8).fill(255); for (let i = 0; i < size * size; i++) for (const c of [0, 1]) out.fill(rgba[i * 4 + c], (c * size * size + i) * 4, (c * size * size + i) * 4 + 3); return out; }

async function make(id, folder) {
  const { pictures } = (await import(pathToFileURL(new URL(`./cars/${id}.mjs`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1')).href)).default, dir = `${folder}/${id}/textures/`, out = new URL(`../../src/render/skins/${id}/`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  mkdirSync(out, { recursive: true }); for (const f of readdirSync(out)) if (f.endsWith('.webp')) rmSync(out + f);
  const files = new Map(), read = (f) => files.get(f) ?? (files.set(f, readPng(dir + f)), files.get(f)), whole = [0, 0, 1, 1];
  if (pictures.livery) for (const [name, w, q] of [['livery', 4096, 88], ['liveryLow', 2048, 88]]) write(`${out}${name}.webp`, Uint8Array.from(sized(read(pictures.livery.file), whole, w, w), Math.round), w, w, q, false);
  const { at, sheets } = layout(pictures);
  for (let s = 0; s < sheets; s++) {
    const colour = new Uint8Array(SHEET * SHEET * 4).fill(255), bumps = new Uint8Array(SHEET * SHEET * 4); let any = false, clear = false;
    for (let i = 0; i < bumps.length; i += 4) { bumps[i] = bumps[i + 1] = 128; bumps[i + 2] = bumps[i + 3] = 255; }
    for (const [name, c] of Object.entries(at)) {
      if (c.sheet !== s) continue;
      const cell = pictures.cells[name], w = c.w - 2 * RIM, h = c.h - 2 * RIM, tint = cell.tint ?? [1, 1, 1];
      for (const [file, to] of [[cell.file, colour], [cell.bumps, bumps]]) {
        if (!file) continue;
        const p = sized(read(file), c.part, w, h); if (to === bumps) any = true;
        if (to === colour && cell.emboss) { const b = sized(read(cell.bumps), c.part, w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, u = x - w / 2, v = y - h / 2, far = Math.hypot(u, v) || 1, lit = Math.max(0.15, 1 + cell.emboss * (((b[i] / 127.5 - 1) * u - (b[i + 1] / 127.5 - 1) * v) / far)); for (let k = 0; k < 3; k++) p[i + k] = Math.min(255, p[i + k] * lit); } }
        for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
          const i = (Math.max(0, Math.min(h - 1, y - RIM)) * w + Math.max(0, Math.min(w - 1, x - RIM))) * 4, o = ((c.y + y) * SHEET + c.x + x) * 4;
          for (let k = 0; k < 4; k++) to[o + k] = Math.round(p[i + k] * (to === colour && k < 3 ? tint[k] : 1));
          if (to === colour && to[o + 3] < 255) for (let k = 0; k < 3; k++) to[o + k] = veiled(to[o + k], to[o + 3] / 255);
          if (to === colour && to[o + 3] < 250) clear = true;
        }
      }
    }
    write(`${out}sheet${s}.webp`, colour, SHEET, SHEET, 86, clear); write(`${out}sheetLow${s}.webp`, half(colour, SHEET, SHEET), SHEET / 2, SHEET / 2, 84, clear);
    if (any) { const b = half(bumps, SHEET, SHEET); write(`${out}bumps${s}.webp`, slopes(b, SHEET / 2), SHEET / 2, SHEET, 90, false); }
  }
  const weaves = Object.values(pictures.weaves ?? {});
  if (weaves.length) { const all = new Uint8Array(WEAVE * WEAVE * weaves.length * 4); weaves.forEach((q, k) => all.set(Uint8Array.from(sized(read(q.file), whole, WEAVE, WEAVE), Math.round), k * WEAVE * WEAVE * 4)); write(`${out}weaves.webp`, all, WEAVE, WEAVE * weaves.length, 92, false); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await make(process.argv[2], process.argv[3] ?? 'car_models/raw');
