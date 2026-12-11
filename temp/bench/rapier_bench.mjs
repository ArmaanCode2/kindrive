// Usage: node rapier_bench.mjs <path-to-rapier.mjs> <scenario: base|ragdolls|dyntraffic> [steps]
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const [, , modPath, scenario = 'base', stepsArg = '600'] = process.argv;
const STEPS = parseInt(stepsArg, 10);

const t0 = performance.now();
const mod = await import(pathToFileURL(modPath).href);
const RAPIER = mod.default ?? mod;
const tImport = performance.now();
await RAPIER.init();
const tInit = performance.now();

const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = 1 / 60;
if (process.env.CCD === '0') world.maxCcdSubsteps = 0;
const RAG_FILTER = process.env.RAGHIT === '0' ? (G_WORLD_ => G_WORLD_) : null;

// Collision groups: membership<<16 | filter
const G_WORLD = 0x0001, G_CAR = 0x0002, G_TRAFFIC = 0x0004, G_RAGDOLL = 0x0008;
const groups = (member, filter) => (member << 16) | filter;

// Ground: long fixed slab (highway segment)
world.createCollider(
  RAPIER.ColliderDesc.cuboid(30, 0.5, 3000).setTranslation(0, -0.5, 0)
    .setCollisionGroups(groups(G_WORLD, 0xffff))
);

// Player cars with ray-cast vehicle controller
const cars = [];
for (let i = 0; i < 8; i++) {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(-14 + i * 4, 1.2, -2000)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.9, 0.4, 2.1).setDensity(160)
      .setCollisionGroups(groups(G_CAR, 0xffff)), body);
  const vc = world.createVehicleController(body);
  const wheelPos = [[-0.8, 0, 1.4], [0.8, 0, 1.4], [-0.8, 0, -1.4], [0.8, 0, -1.4]];
  for (const [x, y, z] of wheelPos) {
    vc.addWheel({ x, y, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.35, 0.35);
  }
  for (let w = 0; w < 4; w++) {
    vc.setWheelSuspensionStiffness(w, 30);
    vc.setWheelFrictionSlip(w, 1.5);
    vc.setWheelSideFrictionStiffness(w, 1.0);
    vc.setWheelMaxSuspensionForce(w, 20000);
  }
  vc.setIndexUpAxis?.(1);
  cars.push({ body, vc });
}

// Traffic: 80 boxes, kinematic (default) or dynamic
const traffic = [];
const dyn = scenario === 'dyntraffic';
for (let i = 0; i < 80; i++) {
  const lane = i % 4;
  const x = -6 + lane * 4;
  const z = -1900 + Math.floor(i / 4) * 25;
  const desc = dyn ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.kinematicPositionBased();
  const body = world.createRigidBody(desc.setTranslation(x, dyn ? 0.9 : 0.8, z));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.9, 0.75, 2.2).setDensity(150)
      .setCollisionGroups(groups(G_TRAFFIC, G_WORLD | G_CAR | G_RAGDOLL | (dyn ? G_TRAFFIC : 0))), body);
  traffic.push({ body, x, z, speed: 22 + (i % 5) });
}

// Ragdolls: 13 bodies, 12 joints each
const ragdollBodies = [];
function makeRagdoll(ox, oy, oz, vx, vy, vz) {
  const parts = {};
  const mk = (name, hx, hy, hz, px, py, pz) => {
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(ox + px, oy + py, oz + pz).setLinvel(vx, vy, vz).setAngularDamping(0.5));
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setDensity(1000)
      .setCollisionGroups(groups(G_RAGDOLL, process.env.RAGHIT === '0' ? G_WORLD : (G_WORLD | G_CAR | G_TRAFFIC))), b);
    parts[name] = b; ragdollBodies.push(b); return b;
  };
  mk('pelvis', 0.16, 0.10, 0.10, 0, 1.00, 0);
  mk('chest', 0.18, 0.18, 0.10, 0, 1.35, 0);
  mk('head', 0.10, 0.11, 0.10, 0, 1.68, 0);
  mk('uarmL', 0.13, 0.05, 0.05, -0.33, 1.45, 0); mk('uarmR', 0.13, 0.05, 0.05, 0.33, 1.45, 0);
  mk('larmL', 0.12, 0.04, 0.04, -0.58, 1.45, 0); mk('larmR', 0.12, 0.04, 0.04, 0.58, 1.45, 0);
  mk('thighL', 0.07, 0.20, 0.07, -0.10, 0.70, 0); mk('thighR', 0.07, 0.20, 0.07, 0.10, 0.70, 0);
  mk('shinL', 0.06, 0.20, 0.06, -0.10, 0.30, 0); mk('shinR', 0.06, 0.20, 0.06, 0.10, 0.30, 0);
  mk('footL', 0.05, 0.04, 0.11, -0.10, 0.05, 0.05); mk('footR', 0.05, 0.04, 0.11, 0.10, 0.05, 0.05);
  const P = (a, b, a1, a2) => world.createImpulseJoint(RAPIER.JointData.spherical(a1, a2), parts[a], parts[b], true);
  const R = (a, b, a1, a2, axis, lo, hi) => {
    const jd = RAPIER.JointData.revolute(a1, a2, axis); jd.limitsEnabled = true; jd.limits = [lo, hi];
    return world.createImpulseJoint(jd, parts[a], parts[b], true);
  };
  const v = (x, y, z) => ({ x, y, z });
  P('pelvis', 'chest', v(0, 0.10, 0), v(0, -0.18, 0));
  P('chest', 'head', v(0, 0.18, 0), v(0, -0.12, 0));
  P('chest', 'uarmL', v(-0.18, 0.10, 0), v(0.13, 0, 0));
  P('chest', 'uarmR', v(0.18, 0.10, 0), v(-0.13, 0, 0));
  R('uarmL', 'larmL', v(-0.13, 0, 0), v(0.12, 0, 0), v(0, 1, 0), 0, 2.4);
  R('uarmR', 'larmR', v(0.13, 0, 0), v(-0.12, 0, 0), v(0, 1, 0), -2.4, 0);
  P('pelvis', 'thighL', v(-0.10, -0.10, 0), v(0, 0.20, 0));
  P('pelvis', 'thighR', v(0.10, -0.10, 0), v(0, 0.20, 0));
  R('thighL', 'shinL', v(0, -0.20, 0), v(0, 0.20, 0), v(1, 0, 0), -2.4, 0);
  R('thighR', 'shinR', v(0, -0.20, 0), v(0, 0.20, 0), v(1, 0, 0), -2.4, 0);
  R('shinL', 'footL', v(0, -0.20, 0), v(0, 0.04, -0.05), v(1, 0, 0), -0.6, 0.6);
  R('shinR', 'footR', v(0, -0.20, 0), v(0, 0.04, -0.05), v(1, 0, 0), -0.6, 0.6);
}
if (scenario === 'ragdolls') {
  for (let i = 0; i < 8; i++) {
    // Ejected at highway speed with a random-ish sideways/up kick (deterministic pattern)
    makeRagdoll(-14 + i * 4, 1.5, -1980, (i % 3 - 1) * 4, 5 + (i % 4), 30);
  }
}

const tBuild = performance.now();

const dt = world.timestep;
let simTime = 0;
const times = [];
function tick() {
  for (const c of cars) {
    for (let w = 2; w < 4; w++) c.vc.setWheelEngineForce(w, 3000);
    c.vc.setWheelSteering(0, 0.02 * Math.sin(simTime)); c.vc.setWheelSteering(1, 0.02 * Math.sin(simTime));
    c.vc.updateVehicle(dt);
  }
  for (const t of traffic) {
    t.z += t.speed * dt;
    if (dyn) {
      const lv = t.body.linvel();
      t.body.setLinvel({ x: 0, y: lv.y, z: t.speed }, true);
    } else {
      t.body.setNextKinematicTranslation({ x: t.x, y: 0.8, z: t.z });
    }
  }
  world.step();
  simTime += dt;
}
for (let i = 0; i < 60; i++) tick(); // warm-up
for (let i = 0; i < STEPS; i++) {
  const a = performance.now();
  tick();
  times.push(performance.now() - a);
}
const series = times.slice();
const top = series.map((v,i)=>[i,+v.toFixed(1)]).sort((a,b)=>b[1]-a[1]).slice(0,8);
times.sort((a, b) => a - b);
const pct = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))];
const mean = times.reduce((s, x) => s + x, 0) / times.length;
let awake = 0; world.bodies.forEach((b) => { if (!b.isSleeping()) awake++; });
console.log(JSON.stringify({
  engine: 'rapier', modPath: modPath.split(/[\\/]/).slice(-4).join('/'), scenario,
  bodies: world.bodies.len(), joints: world.impulseJoints.len?.() ?? 'n/a', awakeAtEnd: awake,
  importMs: +(tImport - t0).toFixed(1), initMs: +(tInit - tImport).toFixed(1), buildMs: +(tBuild - tInit).toFixed(1),
  stepMs: { mean: +mean.toFixed(3), median: +pct(0.5).toFixed(3), p95: +pct(0.95).toFixed(3), p99: +pct(0.99).toFixed(3), max: +times[times.length - 1].toFixed(3) },
  topSteps: top, ccd: world.maxCcdSubsteps, carSpeed0: +cars[0].vc.currentVehicleSpeed().toFixed(2),
}));
