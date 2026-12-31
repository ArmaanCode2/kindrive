// The AMG GT, second half of its recipe (amg.mjs): three more seats in a race car that has one, what nobody can see left out, and its levels of
// detail, each kind of material by itself: in one pot the many small edges of the black parts would take all triangles, and the livery would get dents.
import { compact, openness, simplify, weld, WHEEL_DIRS } from '../mesh.mjs';
import { around, next, seen } from '../refine.mjs';

const mix = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);
const unit = (n) => { const l = Math.hypot(...n) || 1; return n.map((x) => x / l); };
/** `list` without what of it lies in a box ([x0, x1], [y0, y1], [z0, z1]): triangles are cut along its sides, and keep their place on the picture. `ends`: what is cut through there is a tube, and gets a lid of its own material. */
export function outside(list, box, where = () => true, ends = false) {
  const rims = box.flatMap(() => [new Map(), new Map()]), near = (p) => p.map((x) => Math.round(x * 2000)).join();
  const out = [], sides = box.flatMap(([lo, hi], k) => [[k, 1, lo], [k, -1, hi]]);
  for (const t of list) {
    const lo = [0, 1, 2].map((k) => Math.min(...t.v.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...t.v.map((p) => p[k])));
    if (!where(t) || box.some(([a, b], k) => hi[k] <= a || lo[k] >= b)) { out.push(t); continue; }
    if (box.every(([a, b], k) => lo[k] >= a && hi[k] <= b)) continue;
    let rest = t.v.map((v, i) => ({ v, n: t.n[i], s: t.s?.[i] }));
    const put = (poly) => { for (let i = 1; i + 1 < poly.length; i++) { const q = [poly[0], poly[i], poly[i + 1]]; out.push({ v: q.map((c) => c.v), n: q.map((c) => c.n), mat: t.mat, ...(t.s ? { s: q.map((c) => c.s) } : {}) }); } };
    for (const [side, [k, way, at]] of sides.entries()) {
      const over = [], under = [], far = (c) => (c.v[k] - at) * way;
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i], b = rest[(i + 1) % rest.length], p = far(a), q = far(b); (p >= 0 ? over : under).push(a);
        if (p >= 0 !== q >= 0) { const w = p / (p - q), m = { v: mix(a.v, b.v, w), n: unit(mix(a.n, b.n, w)), s: a.s && mix(a.s, b.s, w) }; over.push(m); under.push(m); }
      }
      if (ends) { const cut = over.filter((c) => Math.abs(c.v[k] - at) < 1e-6); if (cut.length === 2 && near(cut[0].v) !== near(cut[1].v)) for (const [p, q] of [cut, [...cut].reverse()]) { const m = rims[side]; if (!m.has(near(p.v))) m.set(near(p.v), { p, to: [], mat: t.mat }); m.get(near(p.v)).to.push(near(q.v)); } }
      if (under.length > 2) put(under); rest = over; if (rest.length < 3) break;
    }
  }
  // The lids: each rim is a ring of points; a fan from its middle, looking into the box.
  for (const [side, m] of rims.entries()) { const done = new Set(), [k, way] = sides[side]; for (const start of m.keys()) { if (done.has(start)) continue; const ring = [], todo = [start]; while (todo.length) { const a = todo.pop(); if (done.has(a) || !m.has(a)) continue; done.add(a); ring.push(m.get(a)); todo.push(...m.get(a).to); }
    const inBox = ring.filter(({ p }) => box.every(([lo, hi], j) => p.v[j] > lo - 1e-4 && p.v[j] < hi + 1e-4)); if (inBox.length < 5) continue;
    const mid = [0, 1, 2].map((j) => inBox.reduce((s, r) => s + r.p.v[j], 0) / inBox.length), [u, v] = [[1, 2], [2, 0], [0, 1]][k], n = [0, 0, 0]; n[k] = way; const turn = (r) => Math.atan2(r.p.v[v] - mid[v], r.p.v[u] - mid[u]); inBox.sort((a, b) => turn(a) - turn(b)); const uv = inBox[0].p.s;
    inBox.forEach((a, i) => { const b = inBox[(i + 1) % inBox.length], tri = way > 0 ? [mid, a.p.v, b.p.v] : [mid, b.p.v, a.p.v]; out.push({ v: tri, n: [n, n, n], mat: a.mat, ...(uv ? { s: [uv, uv, uv] } : {}) }); }); } }
  return out;
}
const moved = (t, f, turn = (n) => n) => ({ ...t, v: t.v.map(f), n: t.n.map((n) => unit(turn(n))) });
const other = (t) => ({ ...t, v: t.v.map(([x, y, z]) => [-x, y, z]).reverse(), n: t.n.map(([x, y, z]) => [-x, y, z]).reverse(), ...(t.s ? { s: [...t.s].reverse() } : {}) });

/** The hips of the driver and of the one behind (src/vehicle/shapes.ts), heights above the road. */
const HIP = [0.374, 0.305, -0.54], REAR = [0.33, 0.35, -1.25], SMALL = 0.68, UPRIGHT = 0.35;
/** The headrest of a seat of a friend: narrower than the driver's, and without the wings beside the head, or the friends would not see each other's faces (src/render/lookRound.ts). From the shoulders up it turns into that. */
const LOW = 0.74, HEAD = 0.86, BACK = -0.93;
const plain = (p) => { const t = Math.min(1, Math.max(0, (p[1] - LOW) / (HEAD - LOW))), k = t * t * (3 - 2 * t); return p[2] < BACK ? [HIP[0] + (p[0] - HIP[0]) * (1 - 0.36 * k), p[1], p[2]] : [HIP[0] + (p[0] - HIP[0]) * (1 - 0.36 * k), p[1], BACK + (p[2] - BACK) * (1 - 0.68 * k)]; };
/** The holes for the two behind in the deck over the tank and in the wall before it: across, on each side. */
const HOLE = [0.095, 0.565];
/**
 * The seats of the friends are the driver's own: once more beside it, and two small ones behind, sunk into the deck, their backs upright. What the model has
 * in those places (battery, boxes and cables on the floor; the slanted tubes of the cage behind the roof hoop) makes room, and nothing else.
 */
export function seats(bins, L, { seat, boxes, deck }) {
  const mine = bins.cabin.filter((t) => seat.includes(t.mat) && t.v.every((p) => p[0] > 0.028 && p[0] < 0.722 && p[2] < 0.05)), theirs = mine.map((t) => ({ ...t, v: t.v.map(plain) }));
  bins.cabin = outside(bins.cabin, [[-0.722, -0.028], [0.105, 1], [-0.935, 0.045]], (t) => boxes.includes(t.mat));
  for (const s of [1, -1]) {
    const x = s > 0 ? HOLE : [-HOLE[1], -HOLE[0]];
    for (const part of ['cabin', 'shell']) bins[part] = outside(bins[part], [x, [0.2, 0.935], [-1.5, -0.84]], (t) => deck.includes(t.mat) || boxes.includes(t.mat));
    bins.body = outside(bins.body, [x, [0.2, 0.9], [-1.5, -0.84]]);
  }
  // (The tubes from the hoop down to the deck cross the places of both heads.)
  for (const part of ['cabin', 'shell']) bins[part] = outside(bins[part], [[-0.62, 0.62], [0.845, 1.079], [-1.36, -1.03]], (t) => deck.includes(t.mat), true);
  bins.cabin.push(...theirs.map(other));
  for (const s of [1, -1]) {
    const to = ([x, y, z]) => [s * REAR[0] + (x - HIP[0]) * SMALL, REAR[1] + (y - HIP[1]) * SMALL, REAR[2] + (z - HIP[2] + UPRIGHT * (y - HIP[1])) * SMALL];
    bins.cabin.push(...theirs.map((t) => moved(t, to, ([x, y, z]) => [x, y - UPRIGHT * z, z])));
    // The hole goes down to the floor: dark walls round it.
    const [a, b] = s > 0 ? HOLE : [-HOLE[1], -HOLE[0]], low = 0.165, high = 0.833, wall = (p, n) => { for (const k of [[0, 1, 2], [0, 2, 3]]) { const v = k.map((i) => p[i]), e = v[1].map((q, i) => q - v[0][i]), g = v[2].map((q, i) => q - v[0][i]), d = (e[1] * g[2] - e[2] * g[1]) * n[0] + (e[2] * g[0] - e[0] * g[2]) * n[1] + (e[0] * g[1] - e[1] * g[0]) * n[2]; bins.cabin.push({ v: d < 0 ? v.reverse() : v, n: [n, n, n], mat: L.dark }); } };
    wall([[a, low, -1.5], [b, low, -1.5], [b, high, -1.5], [a, high, -1.5]], [0, 0, 1]); wall([[a, low, -1.5], [b, low, -1.5], [b, low, -0.75], [a, low, -0.75]], [0, 1, 0]);
    wall([[a, low, -1.5], [a, low, -0.8], [a, high, -0.93], [a, high, -1.5]], [1, 0, 0]); wall([[b, low, -1.5], [b, low, -0.8], [b, high, -0.93], [b, high, -1.5]], [-1, 0, 0]);
  }
}

/** The flanks behind the doors, seen from the back seats: the model has nothing there but the back of its paint, which the game does not draw. The same sheets again, 2 cm further in and looking inward. */
export function lining(bins, skin, mat) {
  for (const t of bins.body) {
    if (!skin.includes(t.mat)) continue; const c = [0, 1, 2].map((k) => (t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3), n = unit([0, 1, 2].map((k) => t.n[0][k] + t.n[1][k] + t.n[2][k])), out = Math.sign(c[0]) * n[0];
    if (Math.abs(c[0]) < 0.42 || c[1] < 0.5 || c[1] > 1.2 || c[2] > -0.5 || c[2] < -1.72 || Math.abs(c[0]) > 1.03 || out < 0.12 || (c[1] < 0.75 && Math.hypot(c[1] - 0.355, c[2] + 1.281) < 0.42)) continue;
    bins.cabin.push({ v: t.v.map((p, i) => p.map((x, k) => x - t.n[i][k] * 0.02)).reverse(), n: t.n.map((m) => m.map((x) => -x)).reverse(), mat });
  }
}
/** What the rear number plate is screwed to: a thin board on the edge of the diffuser, under the lettering (src/render/plates.ts, PLACES). */
export function board(body, mat) {
  const X = 0.2165, [low, high] = [0.314, 0.404], [near, far] = [-2.262, -2.284], side = (p, n) => { for (const k of [[0, 1, 2], [0, 2, 3]]) { const v = k.map((i) => p[i]), e = v[1].map((q, i) => q - v[0][i]), g = v[2].map((q, i) => q - v[0][i]), d = (e[1] * g[2] - e[2] * g[1]) * n[0] + (e[2] * g[0] - e[0] * g[2]) * n[1] + (e[0] * g[1] - e[1] * g[0]) * n[2]; body.push({ v: d < 0 ? v.reverse() : v, n: [n, n, n], mat }); } };
  side([[-X, low, far], [X, low, far], [X, high, far], [-X, high, far]], [0, 0, -1]); side([[-X, high, near], [X, high, near], [X, high, far], [-X, high, far]], [0, 1, 0]);
  for (const s of [1, -1]) side([[s * X, low, near], [s * X, low, far], [s * X, high, far], [s * X, high, near]], [s, 0, 0]);
  side([[-X, low, near], [X, low, near], [X, high, near], [-X, high, near]], [0, 0, 1]);
}

// ------------------------------------------------------------------ what nobody sees

/** The heads of all four: looking ahead, leaning to the middle and back, and a little about. */
const EYES = [[0.374, 0.95, -0.62], [0.374, 0.99, -0.6], [0.34, 0.93, -0.56], [0.42, 0.94, -0.6], [0.2, 0.95, -0.66], [0.17, 0.95, -0.84], [-0.374, 0.95, -0.62], [-0.33, 0.97, -0.56], [-0.2, 0.95, -0.66], [-0.17, 0.95, -0.84]];
const BEHIND = [[0.13, 1.03, -1.01], [-0.13, 1.03, -1.01], [0.33, 1.02, -1.02], [-0.33, 1.02, -1.02], [0.05, 1.03, -0.93], [-0.05, 1.03, -0.93]];
/** Leaves out all that no direction and no head can see. `wheels`: { at, radius, half } on both sides. `net`: what one sees through, and what only the outside has (materials). */
export function visible(bins, net, wheels) {
  const discs = []; for (const { at: [x, y, z], radius, half } of wheels) for (const s of [1, -1]) for (let i = 0; i < 20; i++) { const p = (k) => [s * (x - half * 0.55), y + radius * 0.95 * Math.sin((k * Math.PI) / 10), z + radius * 0.95 * Math.cos((k * Math.PI) / 10)]; discs.push({ v: [[s * (x - half * 0.55), y, z], p(i), p(i + 1)] }); }
  const said = Object.fromEntries(Object.keys(bins).map((k) => [k, [bins[k].length]])), inner = [...bins.cabin, ...bins.shell, ...bins.steering];
  const nets = bins.body.filter((t) => net.includes(t.mat)); bins.body = bins.body.filter((t) => !net.includes(t.mat));
  const mark = seen(bins.body, [...inner, ...discs], around(110, -0.12), []), low = seen(bins.body, [...inner, ...discs], around(26, -1).filter((d) => d[1] < -0.12), []);
  // (What one sees of the outside from a seat, the game draws with the inside: door mirrors and the frames of the windows. The bonnet is drawn by itself.)
  const near = bins.body.filter((t) => t.v.some((p) => p[2] < 0.56 && p[2] > -1.8 && p[1] > 0.7)), mine = seen(near, inner, [], EYES, 0.003); next(near, mine);
  const own = near.filter((_, i) => mine[i]); next(bins.body, mark);
  const body = bins.body.filter((_, i) => mark[i] || low[i]);
  for (const part of ['cabin', 'shell']) {
    const rest = [...body, ...(part === 'cabin' ? bins.shell : bins.cabin), ...bins.steering], a = seen(bins[part], rest, [], EYES, 0.003), b = seen(bins[part], rest, around(40, -0.05), [], 0.003), c = seen(bins[part], rest, [], BEHIND, 0.003); for (let i = 0; i < a.length; i++) if (c[i]) a[i] = 1; next(bins[part], a);
    // (What only shows through the windows from outside: there the game draws the simple levels.)
    bins[part] = bins[part].filter((t, i) => { if (!a[i]) t.beyond = true; return a[i] || b[i]; }); said[part].push(bins[part].length);
  }
  const wheel = seen(bins.steering, [], around(60, -0.8).filter((d) => d[2] < 0.45), [], 0.002); bins.steering = bins.steering.filter((_, i) => wheel[i]);
  const outer = seen(bins.wheel, [], around(90, -1).filter((d) => d[0] > 0.1), [], 0.002); next(bins.wheel, outer); bins.wheel = bins.wheel.filter((_, i) => outer[i]);
  bins.body = [...body, ...nets]; bins.cabin.push(...own); for (const k of ['body', 'steering', 'wheel']) said[k].push(bins[k].length); said.cabin.push(own.length);
  console.log('seen', JSON.stringify(said));
}

// ------------------------------------------------------------------ levels of detail

/** Those triangles of a mesh whose middle is wanted. */
const half = (m, keep) => { const i = []; for (let t = 0; t < m.i.length; t += 3) { const c = [0, 1, 2].map((k) => (m.p[m.i[t] * 3 + k] + m.p[m.i[t + 1] * 3 + k] + m.p[m.i[t + 2] * 3 + k]) / 3); if (keep(c)) i.push(m.i[t], m.i[t + 1], m.i[t + 2]); } return compact({ ...m, i: Uint32Array.from(i) }); };
/** The mesh in one material without a picture: what differed only in its place on one becomes one point. */
const flat = (m, mat) => { const t = [], of = (l, j) => [l[j * 3], l[j * 3 + 1], l[j * 3 + 2]]; for (let i = 0; i < m.i.length; i += 3) { const k = [m.i[i], m.i[i + 1], m.i[i + 2]]; t.push({ v: k.map((j) => of(m.p, j)), n: k.map((j) => of(m.n, j)), mat }); } return weld(t); };
/** A ring round the axle, seen from outside (+X): from radius `a` at `xa` to radius `b` at `xb`; its normals lean `up` (1: straight out from the axle). */
function ring(a, xa, b, xb, up, mat, round) {
  const out = [], at = (r, x, i) => { const w = (i / round) * Math.PI * 2; return [x, r * Math.cos(w), r * Math.sin(w)]; }, n = (i) => { const w = (i / round) * Math.PI * 2; return [Math.sqrt(1 - up * up), up * Math.cos(w), up * Math.sin(w)]; };
  for (let i = 0; i < round; i++) for (const [v, m] of [[[at(a, xa, i), at(b, xb, i), at(b, xb, i + 1)], [n(i), n(i), n(i + 1)]], [[at(a, xa, i), at(b, xb, i + 1), at(a, xa, i + 1)], [n(i), n(i + 1), n(i + 1)]]]) put(out, v, m, mat);
  return out;
}
/** A triangle that looks the way its first normal does; none without a surface. */
function put(out, v, n, mat) {
  const e = v[1].map((x, k) => x - v[0][k]), f = v[2].map((x, k) => x - v[0][k]), c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; if (Math.hypot(...c) < 1e-9) return;
  out.push(c[0] * n[0][0] + c[1] * n[0][1] + c[2] * n[0][2] < 0 ? { v: [...v].reverse(), n: [...n].reverse(), mat } : { v, n, mat });
}
/** The wheel from far away (radius 1, half its width 0.3): a closed dark disc in a tyre, with ten plain spokes before it. What the simplifier leaves of the real one are a few splinters one sees through. */
export function plainWheel({ tyre, rim, dark }) {
  const out = [ring(0, 0.13, 0.16, 0.13, 0, rim, 8), ring(0.16, 0.08, 0.68, 0.11, 0, dark, 12), ring(0.68, 0.17, 0.76, 0.24, 0.3, rim, 16), ring(0.76, 0.25, 0.93, 0.285, 0.2, tyre, 16), ring(0.93, 0.285, 1, 0.22, 0.8, tyre, 16), ring(1, 0.22, 1, -0.28, 1, tyre, 16)].flat();
  for (let i = 0; i < 10; i++) { const w = (i / 10) * Math.PI * 2, at = (r, s, x) => [x, r * Math.cos(w) - s * Math.sin(w), r * Math.sin(w) + s * Math.cos(w)], q = [at(0.14, -0.035, 0.13), at(0.14, 0.035, 0.13), at(0.7, 0.028, 0.19), at(0.7, -0.028, 0.19)], n = [[1, 0, 0], [1, 0, 0], [1, 0, 0]]; put(out, [q[0], q[1], q[2]], n, rim); put(out, [q[0], q[2], q[3]], n, rim); }
  return out;
}
/** How fine a place on a picture is written: a point of what that level shows of it. */
const GRID = [8192, 4096, 2048, 1024];
/** What bakeCar.mjs counts triangles with (`counts`): it asks a list for its levels, and gets those made here. `groups`: [{ mats (null: all), where (a place on the car: there only), counts, error, soft, fix (what is done to each level afterwards), away (from far away: this material, on the same picture), flat (there: this one, without a picture), own (level: a mesh made by hand, or null), dim (this share of the sky it sees) }], each out of what the ones before left, all by level. */
export const levels = (of, groups, light) => ({ map() {
  const said = []; let rest = of(); const block = light.block?.(rest), one = [[], [], [], []];
  for (const g of groups) {
    const wanted = (t) => (!g.mats || g.mats.includes(t.mat)) && (!g.where || g.where(t.v[0])), own = rest.filter(wanted); rest = rest.filter((t) => !wanted(t));
    // (`whole`: what this is only a part of, here and in another part of the car: all of it is made simpler together and cut afterwards (`keep`: its half, by the middle of a triangle), or there would be gaps where they meet.)
    const mine = g.whole ? g.whole() : own; if (!mine.length) continue;
    const near = mine.filter((t) => !t.beyond), row = [`${mine.length} (${near.length})`]; let from = weld(near);
    for (let k = 0; k < 4; k++) { if (k === 2 && near.length < mine.length) from = weld(mine); const by = g.own?.(k); if (by) { one[k].push(weld(by)); row.push(`${by.length}*`); continue; } if (!g.counts[k]) { row.push(0); continue; }
      const s = k === 3 && g.flat ? simplify(flat(from, g.flat), g.counts[k], 0.12, 0.2) : simplify(from, g.counts[k], (g.soft ?? [0.5, 0.4, 0.3, 0.2])[k], (g.error ?? [0.0015, 0.005, 0.012, 0.03])[k]); if (k === 3 && g.away) s.mat.fill(g.away); g.fix?.(s, k); if (k) from = s; const put = g.whole ? half(s, g.keep) : s; put.dim = g.dim; row.push(put.i.length / 3); one[k].push(put); }
    said.push(`${g.name} ${row.join(' ')}`);
  }
  console.log('   ', said.join(' | '));
  return one.map((parts, k) => {
    const m = { p: [], n: [], mat: [], s: [], i: [] }, dim = [];
    for (const q of parts) { const base = m.mat.length; for (let i = 0; i < q.mat.length; i++) dim.push(q.dim ?? 1); for (const x of q.p) m.p.push(x); for (const x of q.n) m.n.push(x); for (const x of q.mat) m.mat.push(x); if (q.s) for (const x of q.s) m.s.push(x); else for (let i = 0; i < q.mat.length * 2; i++) m.s.push(0); for (const x of q.i) m.i.push(x + base); }
    const s = { p: Float32Array.from(m.p), n: Float32Array.from(m.n), mat: m.mat, s: Float32Array.from(m.s, (x) => Math.round(x * GRID[k]) / GRID[k]), i: Uint32Array.from(m.i) }; s.ao = Array.from(light.sky(s, block, k), (x, i) => x * dim[i]); return s;
  });
} });
/** The tubes of the cage behind the hoop, right before the eyes of those in the back: polished metal under the rear window would mirror the whole sky there; in the model they are as dark as the rest of the cage. */
const shaded = (s, sky) => sky.map((x, i) => (s.p[i * 3 + 2] < -0.8 && s.p[i * 3 + 1] > 0.84 ? x * 0.35 : x));
export const SKY = {
  body: { block: (l) => simplify(weld(l), 16000), sky: (s, b) => openness(s, [b]) },
  cabin: { block: (l) => simplify(weld(l), 16000), sky: (s, b) => shaded(s, openness(s, [b], undefined, 0.02)) },
  wheel: { block: (l) => simplify(weld(l), 6000, 0.4), sky: (s, b, k) => k === 3 ? s.mat.map(() => 0.9) : openness(s, [b], WHEEL_DIRS).map((x) => [0.4, 0.3, 0.1, 0.4][k] + [0.6, 0.55, 0.35, 0.6][k] * x) },
  steering: { block: (l) => simplify(weld(l), 6000), sky: (s, b) => openness(s, [b], undefined, 0.05).map((x) => 0.4 + 0.6 * x) },
  none: { sky: (s) => s.mat.map(() => 1) },
  shell: { sky: (s) => shaded(s, s.mat.map(() => 1)) },
};
