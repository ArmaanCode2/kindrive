// Dev-only harness for the P4 render pieces (see crash-harness.html). Two player cars crash at t = 0:
// their 8 occupants become ragdolls launched with the real ejectLaunch (moved here as rigid tumbling
// bodies with a crude ground bounce: the real joints come from the simulation, workstream B), car A's
// windshield cracks at t = -0.6 (hard hit) and shatters at 0 with a glass-chip burst, the camera
// shakes, car B and two claimed traffic cars coast as ghost wrecks. Wired the way game.ts should wire
// the pieces (see the workstream E report). window.__crash: advance(s), measure(), stats().
import * as THREE from 'three';
import { ejectLaunch, newLaunchVector } from '../../src/game/eject';
import { newPose, type Pose } from '../../src/game/snapshot';
import type { BodyState, CrashReport } from '../../src/net/protocol';
import { AVATAR_PARTS } from '../../src/render/avatar';
import { CabinRenderer } from '../../src/render/cabins';
import { CameraRig, type CameraMode } from '../../src/render/cameras';
import { buildCarBody, SHAPES } from '../../src/render/carModel';
import { Cockpit } from '../../src/render/cockpit';
import {
  bodyStateToRender, crashWreckStart, ghostWreckPose, GhostWreckView, newBodyState, trafficRestHeight,
} from '../../src/render/ghostWreck';
import {
  CRACKED, GLASS_SHARDS, GLASS_SHARDS_LOW, GlassShards, INTACT, SHATTERED, warmCrashEffects, WindshieldDecals, type WindshieldState,
} from '../../src/render/glass';
import { PlayerCarView } from '../../src/render/playerCarView';
import { slotColor } from '../../src/render/playerColors';
import { TIERS, type TierName } from '../../src/render/quality';
import { RAGDOLL_CAP, RAGDOLL_CAP_LOW, ragdollPelvis, RagdollView, seatedPartPoses, type RagdollPoses } from '../../src/render/ragdollView';
import { createScene, DECOR_LAYER } from '../../src/render/scene';
import { MODELS } from '../../src/traffic/conveyor';

const params = new URLSearchParams(location.search);
type View = 'ragdoll' | 'chase' | 'cockpit' | 'overview' | 'front';
const view = (params.get('view') ?? 'ragdoll') as View;
const tierName = (params.get('tier') ?? 'mid') as TierName;
const tier = TIERS[tierName] ?? TIERS.mid;
const crackOnly = params.get('glass') === 'cracked';
const START_T = -1.2;
const HIT_T = -0.6;
const DT = 1 / 60;
const logEl = document.getElementById('log')!;

// ---------------------------------------------------------------- renderer and world
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight, false);
document.body.appendChild(renderer.domElement);
renderer.info.autoReset = false;
const ctx = createScene(renderer, tier);
const scene = ctx.scene;
const shadows = tier.shadowMapSize > 0;

const road = new THREE.Mesh(new THREE.PlaneGeometry(16, 600).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x3b3f45 }));
road.receiveShadow = shadows;
scene.add(road);
const grass = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2).translate(0, -0.02, 0), new THREE.MeshLambertMaterial({ color: 0x4a5a3c }));
grass.receiveShadow = shadows;
scene.add(grass);
const lineMat = new THREE.MeshLambertMaterial({ color: 0xe8e6dc });
for (const x of [-1.9, 1.9, 5.7, -5.7]) {
  for (let z = -200; z < 200; z += 12) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.01, 4).translate(x, 0.005, z), lineMat);
    scene.add(m);
  }
}

const carMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const fadedMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false });
const carA = new PlayerCarView(carMat, shadows, slotColor(0), fadedMat);
const carB = new PlayerCarView(carMat, shadows, slotColor(2), fadedMat);
scene.add(carA.root, carB.root);
// The traffic car car A runs into.
const obstacle = new THREE.Mesh(buildCarBody(SHAPES.sedan, 0, new THREE.Color(0x2f4f86)), carMat);
obstacle.position.set(0.2, 0, 4.2);
obstacle.castShadow = shadows;
scene.add(obstacle);

const cabins = new CabinRenderer(scene);
const ragdollView = new RagdollView(scene, cabins.avatars.body.material as THREE.Material);
ragdollView.setCap(Number(params.get('cap')) || (tierName === 'low' ? RAGDOLL_CAP_LOW : RAGDOLL_CAP));
ragdollView.setShadows(shadows);
const decals = new WindshieldDecals(scene, 8);
const shards = new GlassShards(scene, carMat);
shards.setPerBurst(tierName === 'low' ? GLASS_SHARDS_LOW : GLASS_SHARDS);
const ghosts = new GhostWreckView(scene);

const rig = new CameraRig(window.innerWidth / window.innerHeight, tier.drawDistance + 60);
rig.camera.layers.enable(DECOR_LAYER);
if (view === 'chase' || view === 'cockpit') rig.setMode(view as CameraMode);
const IDENTITY = new THREE.Matrix4();
const mirrorTex = new THREE.DataTexture(new Uint8Array([90, 110, 130, 255]), 1, 1);
mirrorTex.needsUpdate = true;
const cockpit = new Cockpit(1, mirrorTex);
cockpit.setAmbient(new THREE.Color(0.93, 0.95, 1.0));
const overviewCam = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.5, 800);
if (view === 'front') {
  // In front of car A, beside the car it hit: the exterior windshield overlay.
  overviewCam.fov = 40;
  overviewCam.position.set(2.6, 1.9, 3.4);
  overviewCam.lookAt(0, 0.95, -0.4);
} else {
  overviewCam.position.set(10, 6.5, -9);
  overviewCam.lookAt(-1, 0.4, 7);
}
overviewCam.updateProjectionMatrix();
overviewCam.layers.enable(DECOR_LAYER);

// ---------------------------------------------------------------- the crashes
function crash(px: number, pz: number, vx: number, vz: number, dx: number, dz: number, yaw: number): CrashReport {
  const dn = Math.hypot(dx, dz);
  return {
    px, py: 0.57, pz, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
    vx, vy: 0, vz, wx: 0, wy: 0, wz: 0, dx: dx / dn, dy: 0, dz: dz / dn,
  };
}
const crashA = crash(0, 0, 0, 14, 0, 1, 0);
const crashB = crash(-3.8, 2, 2, 16, 0.6, 1, 0.12);
const wreckA = crashWreckStart(crashA, newBodyState());
const wreckB = crashWreckStart(crashB, newBodyState());
// Claimed traffic cars (sedan, van) coasting from their claim states.
const claims: { model: number; color: number; state: BodyState }[] = [
  { model: 1, color: 4, state: { ...newBodyState(), px: 4, py: trafficRestHeight(1), pz: 6, vx: -1.5, vz: 21, wy: 1.3 } },
  { model: 3, color: 5, state: { ...newBodyState(), px: 7.4, py: trafficRestHeight(3), pz: -4, vx: 0.8, vz: 17, wy: -0.7 } },
];

/** A synthetic ragdoll: the seated poses moved as one rigid tumbling body with a ground bounce. */
interface FakeRagdoll {
  r: RagdollPoses & { parts: Pose[] };
  c: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; q: THREE.Quaternion;
  rel: THREE.Vector3[]; q0: THREE.Quaternion[];
}
const fakes: FakeRagdoll[] = [];
for (const [ci, cr, seed] of [[0, crashA, 1234], [1, crashB, 5678]] as const) {
  for (let seat = 0; seat < 4; seat++) {
    const carPose: Pose = { x: cr.px, y: cr.py, z: cr.pz, qx: cr.qx, qy: cr.qy, qz: cr.qz, qw: cr.qw };
    const parts = AVATAR_PARTS.map(() => newPose());
    seatedPartPoses(carPose, seat, parts);
    const l = ejectLaunch(seed, seat, cr, newLaunchVector());
    const c = new THREE.Vector3(parts[0].x, parts[0].y, parts[0].z);
    const id = ci * 4 + seat;
    ragdollView.assign(id, ci === 0 ? seat : 2 + seat, slotColor(ci === 0 ? (seat === 0 ? 0 : seat + 3) : (seat === 0 ? 2 : seat + 4)));
    fakes.push({
      r: { id, seat, parts },
      c, v: new THREE.Vector3(l.vx, l.vy, l.vz), w: new THREE.Vector3(l.wx, l.wy, l.wz), q: new THREE.Quaternion(),
      rel: parts.map((p) => new THREE.Vector3(p.x, p.y, p.z).sub(c)),
      q0: parts.map((p) => new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw)),
    });
  }
}
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpAxis = new THREE.Vector3();
function placeParts(f: FakeRagdoll): number {
  let minY = Infinity;
  for (let i = 0; i < f.rel.length; i++) {
    tmpV.copy(f.rel[i]).applyQuaternion(f.q).add(f.c);
    tmpQ.copy(f.q).multiply(f.q0[i]);
    const p = f.r.parts[i];
    p.x = tmpV.x; p.y = tmpV.y; p.z = tmpV.z;
    p.qx = tmpQ.x; p.qy = tmpQ.y; p.qz = tmpQ.z; p.qw = tmpQ.w;
    minY = Math.min(minY, tmpV.y);
  }
  return minY;
}
function stepRagdoll(f: FakeRagdoll, dt: number): void {
  f.v.y -= 9.81 * dt;
  f.c.addScaledVector(f.v, dt);
  const wl = f.w.length();
  if (wl > 1e-6) f.q.premultiply(tmpQ.setFromAxisAngle(tmpAxis.copy(f.w).divideScalar(wl), wl * dt)).normalize();
  const minY = placeParts(f) - 0.07;
  if (minY < 0) {
    f.c.y -= minY;
    if (f.v.y < 0) f.v.y = -f.v.y * 0.25;
    f.v.x *= 0.8; f.v.z *= 0.8;
    f.w.multiplyScalar(0.72);
    placeParts(f);
  }
}

// ---------------------------------------------------------------- state and stepping
let t = START_T;
let glassA: WindshieldState = INTACT;
let crashed = false;
const posA = new THREE.Vector3(), rotA = new THREE.Quaternion(), velA = new THREE.Vector3();
const posB = new THREE.Vector3(), rotB = new THREE.Quaternion();
const gs = newBodyState();
const gPos = new THREE.Vector3(), gRot = new THREE.Quaternion();
const pelvis = { x: 0, y: 0, z: 0 };
const noWheels = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0 }));
let crashFrameMs = -1;
let maxFrameMs = 0;
let frames = 0;

function carPoseAt(cr: CrashReport, wreck: BodyState, time: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  if (time < 0) {
    pos.set(cr.px + cr.vx * time, cr.py, cr.pz + cr.vz * time);
    rot.set(cr.qx, cr.qy, cr.qz, cr.qw);
  } else {
    bodyStateToRender(ghostWreckPose(wreck, time, () => 0, gs), 0, pos, rot);
  }
}

function step(): void {
  const before = t;
  t += DT;
  if (before < HIT_T && t >= HIT_T) {
    glassA = CRACKED;
    rig.shake(6);
  }
  if (before < 0 && t >= 0) {
    crashed = true;
    rig.shake(12);
    if (!crackOnly) {
      glassA = SHATTERED;
      carPoseAt(crashA, wreckA, 0, posA, rotA);
      shards.burst(posA, rotA, velA.set(crashA.vx, crashA.vy, crashA.vz), 11);
      carPoseAt(crashB, wreckB, 0, posB, rotB);
      shards.burst(posB, rotB, velA.set(crashB.vx, crashB.vy, crashB.vz), 12);
    }
    if (view === 'ragdoll') rig.followRagdoll();
  }
  if (crashed && !crackOnly) for (const f of fakes) stepRagdoll(f, DT);
  shards.update(DT);
  carPoseAt(crashA, wreckA, t, posA, rotA);
  carPoseAt(crashB, wreckB, t, posB, rotB);
  velA.set(t < 0 ? crashA.vx : 0, 0, t < 0 ? crashA.vz : 0);
  if (view === 'ragdoll' && rig.followingRagdoll) {
    ragdollPelvis(fakes[0].r, 1, pelvis);
    rig.setRagdollTarget(pelvis.x, pelvis.y, pelvis.z);
  }
  if (view !== 'overview' && view !== 'front') rig.update(posA, rotA, velA, t < 0 ? 14 : 0, DT);
}

function drawScene(): void {
  const showRagdolls = crashed && !crackOnly;
  const cockpitView = view === 'cockpit';
  carA.update(posA, rotA, noWheels);
  carA.setVisible(!cockpitView);
  carB.update(posB, rotB, noWheels);
  carB.setVisible(!showRagdolls); // after its crash, car B is a ghost wreck
  cabins.begin();
  if (!cockpitView) {
    cabins.setCar(posA, rotA);
    cabins.addGlass();
    if (!showRagdolls) for (let s = 0; s < 4; s++) cabins.addOccupant(s, s, 0, 0, slotColor(s === 0 ? 0 : s + 3));
  }
  if (!showRagdolls) {
    cabins.setCar(posB, rotB);
    cabins.addGlass();
    for (let s = 0; s < 4; s++) cabins.addOccupant(s, 2 + s, 0, 0, slotColor(s === 0 ? 2 : s + 4));
  }
  cabins.end();
  decals.begin();
  if (!cockpitView) decals.add(posA, rotA, glassA);
  decals.end();
  ragdollView.begin();
  if (showRagdolls) for (const f of fakes) ragdollView.add(f.r, 1);
  ragdollView.end();
  ghosts.begin();
  if (showRagdolls) {
    ghosts.addPlayer(posB, rotB, slotColor(2));
    for (const c of claims) {
      bodyStateToRender(ghostWreckPose(c.state, t + 0.6, () => 0, gs, trafficRestHeight(c.model)), 0, gPos, gRot);
      ghosts.addTraffic(c.model, c.color, gPos, gRot);
    }
  }
  ghosts.end();
}

function render(): void {
  drawScene();
  const cam = view === 'overview' || view === 'front' ? overviewCam : rig.camera;
  renderer.info.reset();
  const t0 = performance.now();
  if (view === 'cockpit') {
    cockpit.setWindshield(glassA);
    cockpit.occupants.begin();
    if (!crashed || crackOnly) for (let s = 1; s < 4; s++) cockpit.occupants.add(IDENTITY, s, s, 0, 0, true, slotColor(s + 3));
    cockpit.occupants.end();
    cockpit.update(posA, rotA, rig.camera, { steer: 0, speedKmh: t < 0 ? 50 : 0, distanceKm: 1.2, now: performance.now() });
    renderer.render(scene, cam);
    renderer.autoClear = false;
    cockpit.render(renderer);
    renderer.autoClear = true;
  } else {
    renderer.render(scene, cam);
  }
  const ms = performance.now() - t0;
  frames++;
  if (crashed && crashFrameMs < 0) crashFrameMs = ms;
  if (frames > 10) maxFrameMs = Math.max(maxFrameMs, ms);
  logEl.textContent = [
    `view ${view} · tier ${tier.name} · t ${t.toFixed(2)} s · warm ${params.has('nowarm') ? 'no' : 'yes'}`,
    `ragdolls ${ragdollView.drawn} · chips ${shards.active} · glass ${['intact', 'cracked', 'shattered'][glassA]}`,
    `draw calls ${renderer.info.render.calls} · triangles ${renderer.info.render.triangles}`,
    `crash frame ${crashFrameMs < 0 ? '-' : crashFrameMs.toFixed(1)} ms · max frame ${maxFrameMs.toFixed(1)} ms`,
  ].join('\n');
}

/** World-pass draw calls with everything, and what each P4 piece adds. */
function measure(): Record<string, number> {
  drawScene();
  const cam = view === 'overview' || view === 'front' ? overviewCam : rig.camera;
  const calls = () => {
    renderer.info.reset();
    renderer.render(scene, cam);
    return renderer.info.render.calls;
  };
  const all = calls();
  const without = (objs: THREE.Object3D[]) => {
    const was = objs.map((o) => o.visible);
    for (const o of objs) o.visible = false;
    const n = calls();
    objs.forEach((o, i) => { o.visible = was[i]; });
    return all - n;
  };
  return {
    all,
    ragdolls: without([ragdollView.mesh]),
    chips: without(scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).geometry.type === 'TetrahedronGeometry')),
    ghosts: without(ghosts.meshes),
    ragdollCount: ragdollView.drawn,
  };
}

if (!params.has('nowarm')) warmCrashEffects(renderer, [[scene, rig.camera], [cockpit.scene, cockpit.camera]]);

// Pre-roll: the camera settles behind the car before the crash.
step();
render();
const api = {
  advance(seconds: number) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) step();
    render();
    return t;
  },
  measure,
  stats: () => ({ t, ragdolls: ragdollView.drawn, chips: shards.active, glass: glassA, crashFrameMs, maxFrameMs, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, models: MODELS.length }),
};
(window as unknown as { __crash: typeof api }).__crash = api;

if (!params.has('paused')) {
  let last = performance.now();
  let acc = 0;
  const loop = (now: number) => {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= DT) {
      step();
      acc -= DT;
    }
    render();
    if (t < 8) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  rig.camera.aspect = overviewCam.aspect = window.innerWidth / window.innerHeight;
  rig.camera.updateProjectionMatrix();
  overviewCam.updateProjectionMatrix();
});
