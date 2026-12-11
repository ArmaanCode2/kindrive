// Micro-benchmark: IDM car-following + MOBIL lane changes for N cars on a multi-lane ring road.
// Usage: node idm_bench.mjs [cars] [lanes] [mobilEveryStep 0|1]
// Pre-allocated typed arrays, no per-step allocation (mirrors what a worker would do).
const N = +(process.argv[2] ?? 100);
const LANES = +(process.argv[3] ?? 3);
const MOBIL_EVERY_STEP = (process.argv[4] ?? '0') === '1';
const ROAD = 2000; // ring length (m)
const DT = 1 / 60;

// IDM params (Treiber): v0, T, s0, a, b, delta=4
const v0 = new Float64Array(N), T = new Float64Array(N);
const S0 = 2, A = 1.0, B = 1.5, LEN = 4.5;
const pos = new Float64Array(N), vel = new Float64Array(N), acc = new Float64Array(N);
const lane = new Int32Array(N);
const laneLists = Array.from({ length: LANES }, () => new Int32Array(N));
const laneCount = new Int32Array(LANES);

let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
for (let i = 0; i < N; i++) {
  lane[i] = i % LANES;
  // clustered, uneven spacing and mixed desired speeds so MOBIL actually accepts lane changes
  pos[i] = ((i / N) * ROAD * 0.6 + rnd() * 15) % ROAD;
  vel[i] = 15 + rnd() * 15;
  v0[i] = (i % 5 === 0) ? 22 : 30 + rnd() * 8; // every 5th car is a slow "truck"
  T[i] = 1.0 + rnd() * 0.8;
}

function idm(i, v, gap, vLead) {
  const dv = v - vLead;
  const sStar = S0 + Math.max(0, v * T[i] + (v * dv) / (2 * Math.sqrt(A * B)));
  const r = v / v0[i];
  const r2 = r * r;
  const q = sStar / Math.max(gap, 0.1);
  return A * (1 - r2 * r2 - q * q);
}

// insertion sort lane lists by position (nearly sorted each step -> ~O(n))
function buildLanes() {
  laneCount.fill(0);
  for (let i = 0; i < N; i++) { const l = lane[i]; laneLists[l][laneCount[l]++] = i; }
  for (let l = 0; l < LANES; l++) {
    const arr = laneLists[l], n = laneCount[l];
    for (let k = 1; k < n; k++) {
      const x = arr[k], px = pos[x]; let j = k - 1;
      while (j >= 0 && pos[arr[j]] > px) { arr[j + 1] = arr[j]; j--; }
      arr[j + 1] = x;
    }
  }
}

// find index in lane list of first car with pos > p (binary search)
function upper(l, p) {
  const arr = laneLists[l]; let lo = 0, hi = laneCount[l];
  while (lo < hi) { const m = (lo + hi) >> 1; if (pos[arr[m]] > p) hi = m; else lo = m + 1; }
  return lo;
}
function gapTo(from, to) { let g = pos[to] - pos[from]; if (g < 0) g += ROAD; return g - LEN; }

const selfIdx = new Int32Array(N);
function idmStep() {
  for (let l = 0; l < LANES; l++) {
    const arr = laneLists[l], n = laneCount[l];
    for (let k = 0; k < n; k++) {
      const i = arr[k]; selfIdx[i] = k;
      if (n === 1) { acc[i] = idm(i, vel[i], 1e6, vel[i]); continue; }
      const lead = arr[(k + 1) % n];
      acc[i] = idm(i, vel[i], gapTo(i, lead), vel[lead]);
    }
  }
}

let laneChanges = 0;
const P = 0.2, ATH = 0.2, BSAFE = 4;
function mobil(i) {
  for (let d = -1; d <= 1; d += 2) {
    const tl = lane[i] + d; if (tl < 0 || tl >= LANES) continue;
    const n = laneCount[tl]; if (n === 0) continue;
    const arr = laneLists[tl];
    const u = upper(tl, pos[i]);
    const lead = arr[u % n], back = arr[(u - 1 + n) % n];
    const gapFront = gapTo(i, lead), gapBack = gapTo(back, i);
    if (gapFront < 0 || gapBack < 0) continue;
    const accBackNew = idm(back, vel[back], gapBack, vel[i]);
    if (accBackNew < -BSAFE) continue; // safety criterion
    const accSelfNew = idm(i, vel[i], gapFront, vel[lead]);
    const accBackOld = idm(back, vel[back], gapTo(back, lead), vel[lead]);
    if (accSelfNew - acc[i] > P * (accBackOld - accBackNew) + ATH) { lane[i] = tl; laneChanges++; return; }
  }
}

function integrate() {
  for (let i = 0; i < N; i++) {
    let v = vel[i] + acc[i] * DT; if (v < 0) v = 0;
    pos[i] += v * DT; if (pos[i] >= ROAD) pos[i] -= ROAD;
    vel[i] = v;
  }
}

const STEPS = 60 * 600; // 10 simulated minutes at 60 Hz
const MOBIL_PERIOD = 30; // each car evaluates MOBIL every 0.5 s (staggered)
function run(steps) {
  for (let s = 0; s < steps; s++) {
    buildLanes();
    idmStep();
    if (MOBIL_EVERY_STEP) { for (let i = 0; i < N; i++) mobil(i); }
    else { for (let i = s % MOBIL_PERIOD; i < N; i += MOBIL_PERIOD) mobil(i); }
    integrate();
  }
}
run(3000); // warm-up (JIT)
laneChanges = 0;
const t0 = performance.now();
run(STEPS);
const t1 = performance.now();
const msPerStep = (t1 - t0) / STEPS;
console.log(JSON.stringify({ cars: N, lanes: LANES, mobilEveryStep: MOBIL_EVERY_STEP, steps: STEPS,
  totalMs: +(t1 - t0).toFixed(1), usPerStep: +(msPerStep * 1000).toFixed(2),
  usPerCarPerStep: +((msPerStep * 1000) / N).toFixed(3), laneChanges }));
