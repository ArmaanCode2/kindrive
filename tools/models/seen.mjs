// Which triangles of a car can be seen at all: from far away in any direction, and from the seats. Half of a model lies behind
// something. Works on several threads (a model has up to two million triangles); refine.mjs uses it.
import { availableParallelism } from 'node:os';
import { isMainThread, Worker, workerData } from 'node:worker_threads';

/** Directions spread evenly over the sphere, from straight up down to y = `low`. */
export const around = (n, low) => Array.from({ length: n }, (_, i) => { const y = 1 - (i + 0.5) / n * (1 - low), r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });

/** One job: a direction { d }, or a side of the cube round a place { e, f, u, v }. */
function look(P, count, mine, out, slack, job, Q, ok) {
  const res = job.d ? 1100 : 800;
  if (job.d) {
    const d = job.d, up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let u = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...u), px = res / 5.8; u = u.map((x) => x / l); const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < count * 9; i += 3) { const x = P[i], y = P[i + 1] - 0.92, z = P[i + 2]; Q[i] = (x * u[0] + y * u[1] + z * u[2] + 2.9) * px; Q[i + 1] = (x * v[0] + y * v[1] + z * v[2] + 2.9) * px; Q[i + 2] = x * d[0] + y * d[1] + z * d[2]; }
    ok.fill(1);
  } else {
    const { e, f, u, v } = job, half = res / 2; ok.fill(1);
    for (let i = 0; i < count * 9; i += 3) { const x = P[i] - e[0], y = P[i + 1] - e[1], z = P[i + 2] - e[2], far = x * f[0] + y * f[1] + z * f[2]; if (far < 0.03) { ok[Math.floor(i / 9)] = 0; continue; } Q[i] = ((x * u[0] + y * u[1] + z * u[2]) / far + 1) * half; Q[i + 1] = ((x * v[0] + y * v[1] + z * v[2]) / far + 1) * half; Q[i + 2] = 1 / far; }
  }
  const depth = new Float64Array(res * res).fill(-1e9), id = new Int32Array(res * res).fill(-1);
  for (let t = 0; t < count; t++) {
    if (!ok[t]) continue; const o = t * 9, ax = Q[o], ay = Q[o + 1], bx = Q[o + 3] - ax, by = Q[o + 4] - ay, cx = Q[o + 6] - ax, cy = Q[o + 7] - ay, area = bx * cy - by * cx; if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))), x1 = Math.min(res - 1, Math.ceil(ax + Math.max(0, bx, cx))), y0 = Math.max(0, Math.floor(ay + Math.min(0, by, cy))), y1 = Math.min(res - 1, Math.ceil(ay + Math.max(0, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const gx = x + 0.5 - ax, gy = y + 0.5 - ay, a = (gx * cy - gy * cx) / area, b = (bx * gy - by * gx) / area; if (a < 0 || b < 0 || a + b > 1) continue; const z = Q[o + 2] + a * (Q[o + 5] - Q[o + 2]) + b * (Q[o + 8] - Q[o + 2]), k = y * res + x; if (z > depth[k]) { depth[k] = z; id[k] = t; } }
  }
  for (let k = 0; k < id.length; k++) if (id[k] >= 0 && id[k] < mine) out[id[k]] = 1;
  const back = job.d ? (z, top) => z + slack >= top : (z, top) => 1 / z - slack <= 1 / Math.max(top, 1e-6);
  for (let t = 0; t < mine; t++) { if (out[t] || !ok[t]) continue; const o = t * 9; for (let s = 0; s < 4 && !out[t]; s++) { const w = s === 0 ? [1 / 3, 1 / 3, 1 / 3] : [0, 1, 2].map((k) => (k === s - 1 ? 0.8 : 0.1)), x = Math.floor(w[0] * Q[o] + w[1] * Q[o + 3] + w[2] * Q[o + 6]), y = Math.floor(w[0] * Q[o + 1] + w[1] * Q[o + 4] + w[2] * Q[o + 7]); if (x < 0 || y < 0 || x >= res || y >= res) continue; if (back(w[0] * Q[o + 2] + w[1] * Q[o + 5] + w[2] * Q[o + 8], depth[y * res + x])) out[t] = 1; } }
}

if (!isMainThread && workerData?.seen) {
  const { points, count, mine, out, next, done, slack, jobs } = workerData.seen, P = new Float64Array(points), o = new Uint8Array(out), n = new Int32Array(next), d = new Int32Array(done), Q = new Float64Array(P.length), ok = new Uint8Array(count);
  for (let i = Atomics.add(n, 0, 1); i < jobs.length; i = Atomics.add(n, 0, 1)) look(P, count, mine, o, slack, jobs[i], Q, ok);
  Atomics.add(d, 0, 1); Atomics.notify(d, 0);
}

/**
 * Marks the triangles of `list` that are seen from far away (`dirs`) or from a place (`eyes`) past all of `list` and `others`:
 * they win a point of the picture, or lie less than `slack` behind what does (for those smaller than a point).
 */
export function seen(list, others, dirs, eyes, slack = 0.0025) {
  const count = list.length + others.length, points = new SharedArrayBuffer(count * 72), P = new Float64Array(points), out = new SharedArrayBuffer(Math.max(1, list.length));
  let at = 0; for (const l of [list, others]) for (const t of l) for (const p of t.v) { P[at++] = p[0]; P[at++] = p[1]; P[at++] = p[2]; }
  const SIDES = [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]];
  const jobs = [...dirs.map((d) => ({ d })), ...eyes.flatMap((e) => SIDES.map(([f, u, v]) => ({ e, f, u, v })))], next = new SharedArrayBuffer(4), done = new SharedArrayBuffer(4), n = Math.min(jobs.length, 6, Math.max(1, availableParallelism() - 2));
  const crew = Array.from({ length: n }, () => new Worker(new URL(import.meta.url), { workerData: { seen: { points, count, mine: list.length, out, next, done, slack, jobs } } }));
  const d = new Int32Array(done); for (let k = Atomics.load(d, 0); k < n; k = Atomics.load(d, 0)) if (Atomics.wait(d, 0, k, 300000) === 'timed-out') throw new Error('seen: a thread did not come back');
  for (const w of crew) w.unref();
  return new Uint8Array(new Uint8Array(out).subarray(0, list.length));
}
