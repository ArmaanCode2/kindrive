# Physics engine benchmark results (P1 first task)

Page: `bench.html` (run `npm run dev`, open `http://localhost:5173/bench.html`, press Run).

**Scene:** 8 cars with ray-cast wheels, 30 kinematic traffic cars, plus 8 ragdolls of 13 parts in the
ragdoll scenario.

**Method:**
- 3 rounds, alternating which engine runs first.
- 600 steps at 60 Hz per run.
- Steps timed in batches of 10.
- Ragdolls thrown again every 2 s so they stay active.
- The verdict uses the median across rounds.

**Plan rule:** switch to Jolt only if it is at least 30% faster on the ragdoll scene **on the floor laptop**.

## 2026-12-11: development laptop (not the floor device)

- AMD Ryzen 7 4800H, 16 logical CPUs; Chromium 153 on Windows 11. Ran on the integrated Radeon graphics; the CPU decides these numbers.
- Rapier 0.21.0 (`@dimforge/rapier3d-compat`), Jolt 1.1.2 (`jolt-physics/wasm-compat`, single-threaded).

| Engine | Scenario | Median ms/step (median of 3 rounds) | p99 (batch means) |
|---|---|---|---|
| Rapier | base | 0.06 | 0.22 |
| Jolt | base | 0.14 | 0.19 |
| Rapier | ragdolls | 0.54 | 1.00 |
| Jolt | ragdolls | 1.51 | 2.55 |

**Verdict on this machine:** keep Rapier. Jolt takes 2.8× as long on the ragdoll scene, and every round agrees (Rapier 0.52-0.58 ms, Jolt 1.45-1.53 ms).

An earlier single-run version of this page, without interleaving, batching or relaunching, gave the same direction: Rapier 1.2 ms against Jolt 2.7 ms.

## Still needed: floor laptop (Intel UHD 620 / i5-8250U class)

Run the page there and add the numbers here. The engine choice is final only after that run:
- switch to Jolt only if it is at least 30% faster there;
- check that both stay within ≤ 4 ms median and ≤ 8 ms p99.
