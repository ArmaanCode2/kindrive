// Rapier vs Jolt step-cost benchmark (plan P1, first task).
// Open bench.html on the floor laptop (Intel UHD 620 class) in Chrome and press Run.
// Add ?auto to the URL to start immediately; results also appear as JSON for copying.
import { buildJolt, buildRapier, type BenchScene, type Scenario } from './scenes';
import { engineVerdict, summarize, type StepStats } from './stats';

const WARMUP = 60;
const STEPS = 600;

interface Row { engine: string; scenario: Scenario; bodies: number; buildMs: number; stats: StepStats }

const root = document.getElementById('bench')!;
root.innerHTML = `
  <h1>Physics benchmark</h1>
  <p class="muted">Runs the same scene in Rapier and Jolt: 8 cars with ray-cast wheels, 30 kinematic traffic cars,
  and in the second scenario 8 ragdolls of 13 parts thrown at highway speed. ${STEPS} steps at 60 Hz after ${WARMUP} warm-up steps.
  Close other tabs and plug the laptop in before running.</p>
  <p class="muted">Device: ${navigator.hardwareConcurrency} logical CPUs · ${navigator.userAgent}</p>
  <button id="run">Run benchmark</button>
  <div id="status" class="muted"></div>
  <table id="results"><thead><tr><th>Engine</th><th>Scenario</th><th>Bodies</th><th>Build ms</th>
  <th>Median ms</th><th>p95 ms</th><th>p99 ms</th><th>Max ms</th></tr></thead><tbody></tbody></table>
  <div id="verdict"></div>
  <pre id="json" class="muted"></pre>`;

const status = root.querySelector<HTMLDivElement>('#status')!;
const tbody = root.querySelector<HTMLTableSectionElement>('tbody')!;
const runButton = root.querySelector<HTMLButtonElement>('#run')!;

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 30));

async function measure(build: (s: Scenario) => Promise<BenchScene>, scenario: Scenario): Promise<Row> {
  const t0 = performance.now();
  const scene = await build(scenario);
  const buildMs = performance.now() - t0;
  for (let i = 0; i < WARMUP; i++) scene.step();
  const samples: number[] = [];
  for (let i = 0; i < STEPS; i++) {
    const a = performance.now();
    scene.step();
    samples.push(performance.now() - a);
  }
  const row = { engine: scene.engine, scenario, bodies: scene.bodies, buildMs, stats: summarize(samples) };
  scene.dispose();
  return row;
}

function addRow(r: Row): void {
  const f = (n: number) => n.toFixed(2);
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${r.engine}</td><td>${r.scenario}</td><td>${r.bodies}</td><td>${r.buildMs.toFixed(0)}</td>
    <td>${f(r.stats.median)}</td><td>${f(r.stats.p95)}</td><td>${f(r.stats.p99)}</td><td>${f(r.stats.max)}</td>`;
  tbody.appendChild(tr);
}

async function run(): Promise<void> {
  runButton.disabled = true;
  tbody.innerHTML = '';
  const rows: Row[] = [];
  const plan: [string, (s: Scenario) => Promise<BenchScene>, Scenario][] = [
    ['Rapier', buildRapier, 'base'], ['Rapier', buildRapier, 'ragdolls'],
    ['Jolt', buildJolt, 'base'], ['Jolt', buildJolt, 'ragdolls'],
  ];
  try {
    for (const [name, build, scenario] of plan) {
      status.textContent = `Running ${name} / ${scenario}…`;
      await nextFrame();
      const row = await measure(build, scenario);
      rows.push(row);
      addRow(row);
    }
    const r = rows.find((x) => x.engine === 'rapier' && x.scenario === 'ragdolls')!;
    const j = rows.find((x) => x.engine === 'jolt' && x.scenario === 'ragdolls')!;
    const v = engineVerdict(r.stats.median, j.stats.median);
    const comparison = v.joltFasterBy >= 0
      ? `Jolt is ${Math.round(v.joltFasterBy * 100)}% faster`
      : `Jolt takes ${(j.stats.median / r.stats.median).toFixed(1)}× as long`;
    const budget = Math.max(r.stats.median, j.stats.median) <= 4 && Math.max(r.stats.p99, j.stats.p99) <= 8
      ? 'Both engines are inside the plan budget (≤ 4 ms median, ≤ 8 ms p99).'
      : 'At least one engine is outside the plan budget (≤ 4 ms median, ≤ 8 ms p99).';
    root.querySelector('#verdict')!.innerHTML = `<div class="verdict"><strong>${
      v.verdict === 'switch-to-jolt' ? 'Switch to Jolt' : 'Keep Rapier'}</strong>: ${comparison} than Rapier on the ragdoll scene
      (median ${j.stats.median.toFixed(2)} vs ${r.stats.median.toFixed(2)} ms). The plan switches only at 30% or more. ${budget}
      Timer resolution in the browser is about 0.1 ms, so very small medians are rounded.</div>`;
    root.querySelector('#json')!.textContent = JSON.stringify({ cpus: navigator.hardwareConcurrency, rows, verdict: v }, null, 2);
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
