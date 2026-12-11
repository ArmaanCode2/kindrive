// Rapier vs Jolt step-cost benchmark (plan P1, first task).
// Open bench.html on the floor laptop (Intel UHD 620 class) in Chrome and press Run.
// Add ?auto to the URL to start immediately; results also appear as JSON for copying.
//
// Method: 3 rounds, alternating which engine runs first (heat and turbo would otherwise favour the
// first one). Steps are timed in batches of 10, because browser timers are rounded to about 0.1 ms.
// Ragdolls are thrown again every 2 s so the ragdoll scene stays active instead of settling.
import { buildJolt, buildRapier, type BenchScene, type Scenario } from './scenes';
import { combineRounds, engineVerdict, summarize, type StepStats } from './stats';

const WARMUP = 60;
const STEPS = 600;
const BATCH = 10;
const RELAUNCH_EVERY = 120;
const ROUNDS = 3;

type Engine = 'rapier' | 'jolt';
interface Row { engine: Engine; scenario: Scenario; round: number; bodies: number; buildMs: number; stats: StepStats }

const root = document.getElementById('bench')!;
root.innerHTML = `
  <h1>Physics benchmark</h1>
  <p class="muted">Runs the same scene in Rapier and Jolt: 8 cars with ray-cast wheels, 30 kinematic traffic cars,
  and in the second scenario 8 ragdolls of 13 parts thrown at highway speed every 2 s. ${ROUNDS} rounds of ${STEPS} steps
  at 60 Hz, engines alternating. Close other tabs and plug the laptop in before running; it takes about a minute.</p>
  <p class="muted">Device: ${navigator.hardwareConcurrency} logical CPUs · ${navigator.userAgent}</p>
  <button id="run">Run benchmark</button>
  <div id="status" class="muted"></div>
  <table id="results"><thead><tr><th>Engine</th><th>Scenario</th><th>Round</th><th>Bodies</th>
  <th>Median ms</th><th>p95 ms</th><th>p99 ms</th><th>Max ms</th></tr></thead><tbody></tbody></table>
  <div id="verdict"></div>
  <pre id="json" class="muted"></pre>`;

const status = root.querySelector<HTMLDivElement>('#status')!;
const tbody = root.querySelector<HTMLTableSectionElement>('tbody')!;
const runButton = root.querySelector<HTMLButtonElement>('#run')!;

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 30));
const builders: Record<Engine, (s: Scenario) => Promise<BenchScene>> = { rapier: buildRapier, jolt: buildJolt };

async function measure(engine: Engine, scenario: Scenario, round: number): Promise<Row> {
  const t0 = performance.now();
  const scene = await builders[engine](scenario);
  const buildMs = performance.now() - t0;
  for (let i = 0; i < WARMUP; i++) scene.step();
  // Per-step cost from batches of BATCH steps (each sample is a batch mean).
  const samples: number[] = [];
  for (let i = 0; i < STEPS; i += BATCH) {
    if (scenario === 'ragdolls' && i % RELAUNCH_EVERY === 0) scene.relaunch();
    const a = performance.now();
    for (let k = 0; k < BATCH; k++) scene.step();
    samples.push((performance.now() - a) / BATCH);
  }
  const row: Row = { engine, scenario, round, bodies: scene.bodies, buildMs, stats: summarize(samples) };
  scene.dispose();
  return row;
}

function addRow(r: Row): void {
  const f = (n: number) => n.toFixed(2);
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${r.engine}</td><td>${r.scenario}</td><td>${r.round}</td><td>${r.bodies}</td>
    <td>${f(r.stats.median)}</td><td>${f(r.stats.p95)}</td><td>${f(r.stats.p99)}</td><td>${f(r.stats.max)}</td>`;
  tbody.appendChild(tr);
}

async function run(): Promise<void> {
  runButton.disabled = true;
  tbody.innerHTML = '';
  const rows: Row[] = [];
  try {
    for (let round = 1; round <= ROUNDS; round++) {
      const order: Engine[] = round % 2 === 1 ? ['rapier', 'jolt'] : ['jolt', 'rapier'];
      for (const scenario of ['base', 'ragdolls'] as Scenario[]) {
        for (const engine of order) {
          status.textContent = `Round ${round}: ${engine} / ${scenario}…`;
          await nextFrame();
          const row = await measure(engine, scenario, round);
          rows.push(row);
          addRow(row);
        }
      }
    }
    const pick = (e: Engine, s: Scenario) => combineRounds(rows.filter((r) => r.engine === e && r.scenario === s).map((r) => r.stats));
    const r = pick('rapier', 'ragdolls');
    const j = pick('jolt', 'ragdolls');
    const v = engineVerdict(r.median, j.median);
    const comparison = v.joltFasterBy >= 0
      ? `Jolt is ${Math.round(v.joltFasterBy * 100)}% faster than`
      : `Jolt takes ${(j.median / r.median).toFixed(1)}× as long as`;
    const budget = Math.max(r.median, j.median) <= 4 && Math.max(r.p99, j.p99) <= 8
      ? 'Both engines are inside the plan budget (≤ 4 ms median, ≤ 8 ms p99).'
      : 'At least one engine is outside the plan budget (≤ 4 ms median, ≤ 8 ms p99).';
    root.querySelector('#verdict')!.innerHTML = `<div class="verdict"><strong>${
      v.verdict === 'switch-to-jolt' ? 'Switch to Jolt' : 'Keep Rapier'}</strong>: ${comparison} Rapier on the ragdoll scene
      (median of ${ROUNDS} rounds: ${j.median.toFixed(2)} vs ${r.median.toFixed(2)} ms per step). The plan switches only at 30% or more.
      ${budget} p99 figures are batch means of 10 steps, so single-step spikes are averaged.</div>`;
    root.querySelector('#json')!.textContent = JSON.stringify({ cpus: navigator.hardwareConcurrency, ua: navigator.userAgent, rows, verdict: v,
      combined: { rapier: r, jolt: j } }, null, 2);
    status.textContent = 'Done.';
  } catch (err) {
    status.textContent = `Failed: ${(err as Error).message}`;
    console.error(err);
  } finally {
    runButton.disabled = false;
  }
}

runButton.addEventListener('click', () => void run());
if (new URLSearchParams(location.search).has('auto')) void run();
