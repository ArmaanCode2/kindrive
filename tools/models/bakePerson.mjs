// Bakes a character (people/<id>.mjs) into src/render/people/<id>.ts: node tools/models/bakePerson.mjs jett ; `hand` bakes the hand
// of the first person. A character is a list of layers, each a field (sculpt.mjs) or triangles, with a colour or a painter:
//   coarse: cells for Low as a multiple of h (2.4);
//   name, part (body | arms | head: what turns with the neck is head), color or paint(x, y, z, n) -> 0xrrggbb,
//   f (field), box [lo, hi], h (cell size, m), or mesh ({ p, n, i }); tris [High, Medium, Low]: how many triangles are left (for a
//   mesh of at most 1: which share), 0: not at that level; hide: takes no light from the others; move: the part of the skeleton it
//   sticks to as a whole; sleeves: a body layer that is only sleeves and follows the forearms (else none does); cover: hair (COVER);
//   swell [High, Medium, Low]: how far it grows (m), so that it stays above what lies under it when both have few triangles;
//   closed: a mesh that came out of a field (facing).
import { writeFileSync } from 'node:fs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { AVATAR_PARTS } from '../../src/game/body.ts';
import { ordered, pack, simplify } from './mesh.mjs';
import { skinOf } from './people/sculpt.mjs';

// QUICK=1.7: cells that much larger, for a quick look. ONLY=hair,head: these layers alone, for a quick look. TALK=1: every layer with its triangles.
const id = isMainThread ? process.argv[2] : workerData, t0 = Date.now(), person = (await import(`./people/${id}.mjs`)).default, layers = person.layers().filter((l) => !process.env.ONLY || process.env.ONLY.split(',').includes(l.name)), say = (...a) => console.log(...a);
const SOFT = [0.35, 0.3, 0.25], levels = [[], [], []], PART = { body: 0, arms: 1, head: 2 };

// ---- fields into triangles, and how much sky points see, in four threads at once: that is most of the work.
const cellsOf = (l, low) => (l.h ?? 0.003) * Number(process.env.QUICK ?? 1) * (low ? l.coarse ?? 2.4 : 1), fields = layers.filter((l) => l.f && !l.hide).map((l) => l.f), scene = (x, y, z) => { let d = 1; for (const f of fields) d = Math.min(d, f(x, y, z)); return d; };
const open = (q, n) => { let dark = 0; for (const [s, w] of [[0.004, 0.5], [0.011, 0.55], [0.028, 0.5], [0.06, 0.35]]) dark += w * Math.max(0, 1 - Math.max(0, scene(q[0] + n[0] * s, q[1] + n[1] * s + s * 0.25, q[2] + n[2] * s)) / s); return Math.max(0, 1 - dark * 0.55); };
if (!isMainThread) {
  parentPort.on('message', ({ job, layer, low, p, n }) => {
    if (p) { const a = new Float32Array(p.length / 3); for (let i = 0; i < a.length; i++) a[i] = open(p.subarray(i * 3, i * 3 + 3), n.subarray(i * 3, i * 3 + 3)); parentPort.postMessage({ job, a }); return; }
    const l = layers[layer]; parentPort.postMessage({ job, m: skinOf(l.f, l.box[0], l.box[1], cellsOf(l, low)) });
  });
  await new Promise(() => {}); // (the main thread ends it)
}
const crew = Array.from({ length: 4 }, () => new Worker(new URL(import.meta.url), { workerData: id })), waiting = [], idle = [...crew], doing = new Map(); let jobs = 0;
const next = () => { while (idle.length && waiting.length) { const w = idle.pop(), [task, ok] = waiting.shift(); doing.set(task.job, [w, ok]); w.postMessage(task); } };
for (const w of crew) { w.on('message', (r) => { const [, ok] = doing.get(r.job); doing.delete(r.job); idle.push(w); ok(r); next(); }); w.on('error', (e) => { throw e; }); }
const ask = (task) => new Promise((ok) => { waiting.push([{ ...task, job: jobs++ }, ok]); next(); });
const size = (l) => l.box[0].reduce((s, a, k) => s * (l.box[1][k] - a), 1) / cellsOf(l) ** 2.2, big = layers.map((l, i) => ({ l, i })).filter(({ l }) => l.f && !l.mesh).sort((a, b) => size(b.l) - size(a.l)), fine = new Map(), rough = new Map();
await Promise.all(big.flatMap(({ i, l }) => [ask({ layer: i, low: false }).then((r) => fine.set(l, r.m)), ...(l.tris[2] ? [ask({ layer: i, low: true }).then((r) => rough.set(l, r.m))] : [])]));

/**
 * The triangles face the way their points look. What comes out of a field is one closed surface: it turns as a whole or not at all (in the
 * narrow gaps between strands of hair a point may look the wrong way: turning single triangles there tears holes, and those grow
 * when it is thinned out). Triangles made by hand are looked at one by one.
 */
function facing(m, whole) {
  const { p, n, i } = m, wrong = [];
  for (let t = 0; t < i.length; t += 3) {
    const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]), g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (g.reduce((q, x, k) => q + x * (n[a + k] + n[b + k] + n[c + k]), 0) < 0) wrong.push(t);
  }
  const turn = !whole ? wrong : wrong.length * 6 > i.length ? Array.from({ length: i.length / 3 }, (_, k) => k * 3) : [];
  for (const t of turn) [i[t + 1], i[t + 2]] = [i[t + 2], i[t + 1]];
  return m;
}
/** Hair is a thin cover: with few triangles it must stay outside the head, so it grows a little (m), and its shape counts more than its shading. */
const COVER = { swell: [0, 0.001, 0.0025], soft: [0.35, 0.1, 0.1] };

// ---- every layer as triangles, then with fewer of them.
for (const l of layers) {
  const raw = l.mesh ?? fine.get(l);
  if (!raw.i.length) { say('EMPTY:', l.name); continue; }
  facing(raw, !l.mesh || l.closed);
  const { p, n, i } = raw;
  let from = { p, n, i, mat: new Array(p.length / 3).fill(0) };
  const whole = i.length / 3, left = l.tris.map((want, k) => {
    const count = want <= 1 ? Math.round(want * whole) : want; if (!count) return 0;
    // Low from large cells: narrow gaps close, and few triangles still make a calm surface.
    if (k === 2 && rough.has(l) && whole > count * 30) { const big = facing(rough.get(l), true); if (big.i.length) from = { ...big, mat: new Array(big.p.length / 3).fill(0) }; }
    const thin = simplify(from, count, l.cover ? COVER.soft[k] : l.soft ?? SOFT[k], 1), by = (l.swell ?? (l.cover ? COVER.swell : null))?.[k] ?? 0, m = by ? { ...thin, p: thin.p.map((v, q) => v + thin.n[q] * by) } : thin; from = thin;
    levels[k].push({ l, m }); return m.i.length / 3;
  });
  if (process.env.TALK) say(l.name.padEnd(18), String(whole).padStart(7), '->', left.join(' '));
}

// ---- how much sky each point sees, from the fields; its colour; what moves it.
const dist = ({ a, b }, r, q) => { const d = [0, 1, 2].map((k) => b[k] - a[k]), t = Math.min(1, Math.max(0, d.reduce((s, v, k) => s + v * (q[k] - a[k]), 0) / d.reduce((s, v) => s + v * v, 0))); return Math.hypot(...q.map((v, k) => v - a[k] - d[k] * t)) - r; };
const at = (name) => AVATAR_PARTS.findIndex((p) => p.name === name), R = AVATAR_PARTS.map((p) => Math.min(p.w, p.h) * 0.5);
const HANGS = { torso: 'pelvis', upperArm: 'torso', forearm: 'upperArm', thigh: 'pelvis', shin: 'thigh' }, NEXT = AVATAR_PARTS.map((p) => AVATAR_PARTS.map((q, i) => ({ q, i })).filter(({ q }) => { const [a, b] = [p.name, q.name], [x, y] = [a, b].map((s) => s.replace(/[LR]$/, '')), side = (s) => (/(Arm|arm|thigh|shin)[LR]$/.test(s) ? s.slice(-1) : ''); return (HANGS[x] === y || HANGS[y] === x) && (!side(a) || !side(b) || side(a) === side(b)); }).map(({ i }) => i));
/** The two parts that move a point, and the share of the second. */
function bones(l, q) {
  if (l.move) return [at(l.move), at(l.move), 0];
  if (l.part === 'head') return q[1] < 0.55 && !l.stiff ? [at('head'), at('torso'), Math.min(0.75, (0.55 - q[1]) / 0.1)] : [at('head'), at('head'), 0];
  // (The hands lie near the knees: trousers must not follow them, nor sleeves the legs.)
  const not = l.part === 'arms' || l.sleeves ? /head|thigh|shin|pelvis/ : /head|forearm/;
  // The part it is nearest to, and the nearest of those that hang on that one: never two limbs that go different ways.
  const w = AVATAR_PARTS.map((p, i) => (not.test(p.name) || (/^upperArm/.test(p.name) && (q[1] < 0.19 || q[2] > 0.3)) ? 0 : Math.exp(-dist(p, R[i], q) / 0.022))), a = w.indexOf(Math.max(...w)), b = NEXT[a].reduce((s, i) => (w[i] > w[s] ? i : s), NEXT[a][0]), share = w[b] / (w[a] + w[b]);
  return [a, b, share < 0.04 ? 0 : Math.min(0.5, share)];
}
const joined = await Promise.all(levels.map(async (list) => {
  const m = { p: [], n: [], mat: [], ao: [], tag: [], i: [] };
  const sky = await Promise.all(list.map(({ l, m: q }) => (l.hide ? null : ask({ p: q.p, n: q.n }).then((r) => r.a))));
  for (const [turn, { l, m: q }] of list.entries()) {
    const base = m.mat.length;
    for (let k = 0; k < q.mat.length; k++) {
      const at3 = [q.p[k * 3], q.p[k * 3 + 1], q.p[k * 3 + 2]], n = [q.n[k * 3], q.n[k * 3 + 1], q.n[k * 3 + 2]];
      m.p.push(...at3); m.n.push(...n); m.mat.push(l.paint ? l.paint(...at3, n) : l.color); m.ao.push(l.hide ? 1 : Math.max(l.dim ?? 0, sky[turn][k])); m.tag.push([PART[l.part ?? 'body'], ...bones(l, at3)]);
    }
    for (const k of q.i) m.i.push(base + k);
  }
  return { ...m, p: Float32Array.from(m.p), n: Float32Array.from(m.n), i: Uint32Array.from(m.i) };
}));
for (const w of crew) void w.terminate();

// ---- at most 250 colours: the steps between them get wider until they fit.
let step = 1, colors; const near = (c) => (step === 1 ? c : [16, 8, 0].reduce((s, q) => s | (Math.min(255, Math.round(((c >> q) & 255) / step) * step) << q), 0));
for (;; step++) { colors = [...new Set(joined.flatMap((m) => m.mat.map(near)))]; if (colors.length <= 250) break; }
const place = new Map(colors.map((c, i) => [c, i]));
const packed = joined.map((m, k) => {
  const o = ordered({ ...m, mat: m.mat.map((c) => place.get(near(c))) }), n = o.mat.length, b = new Uint8Array(n * 4);
  o.tag.forEach(([part, a, c, w], i) => { b[i] = part; b[n + i] = a; b[2 * n + i] = c; b[3 * n + i] = Math.round(w * 255); });
  return { ...pack(o, [1, 2, 3][k], [127, 127, 63][k], true), b: Buffer.from(b).toString('base64') };
});
const hand = id === 'hand', text = hand
  ? `// The left hand round the rim, for the first person: x outward, y along the rim, its back toward the driver (-Z). Made by tools/models/bakePerson.mjs: do not edit.\nimport type { PackedMesh } from '../models/pack';\n\nexport const HAND: PackedMesh = ${JSON.stringify({ ...packed[0], b: undefined, m: Buffer.from(Buffer.from(packed[0].m, 'base64').map((x) => colors[x])).toString('base64') })};\n`
  : `// Made by tools/models/bakePerson.mjs from people/${id}.mjs: do not edit. A fan's own model, built from nothing; more in assets-src/people/SOURCE.md.\nimport type { PersonPack } from './pack';\n\nexport const PERSON: PersonPack = ${JSON.stringify({ colors, levels: packed, sleeve: person.sleeve, hand: person.hand })};\n`;
writeFileSync(new URL(`../../src/render/people/${id}.ts`, import.meta.url), text);
const top = Math.max(...joined[0].p.filter((_, i) => i % 3 === 1)); say(`${id}: triangles ${joined.map((m) => m.i.length / 3).join(' / ')}, ${colors.length} colours (step ${step}), highest ${top.toFixed(3)}, ${Math.round(text.length / 1000)} kB, ${Math.round(gzipSync(text).length / 1000)} on the way, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
