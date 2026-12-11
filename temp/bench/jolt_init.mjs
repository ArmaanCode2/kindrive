// Usage: node jolt_init.mjs <path-to-jolt-physics.wasm-compat.js>
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
const t0 = performance.now();
const mod = await import(pathToFileURL(process.argv[2]).href);
const t1 = performance.now();
const Jolt = await mod.default();
const t2 = performance.now();
const hasVehicle = typeof Jolt.WheeledVehicleControllerSettings === 'function';
const hasRagdoll = typeof Jolt.RagdollSettings === 'function';
const hasSwingTwist = typeof Jolt.SwingTwistConstraintSettings === 'function';
const hasEstimate = typeof Jolt.EstimateCollisionResponse === 'function' || typeof Jolt.CollisionEstimationResult === 'function';
console.log(JSON.stringify({ importMs: +(t1 - t0).toFixed(1), initMs: +(t2 - t1).toFixed(1), hasVehicle, hasRagdoll, hasSwingTwist, hasEstimate,
  heapBytes: Jolt.HEAP8 ? Jolt.HEAP8.length : 'n/a' }));
