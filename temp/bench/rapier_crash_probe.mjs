// Usage: node rapier_crash_probe.mjs <path-to-rapier.mjs>
// A ~1000 kg chassis on 4 ray-cast wheels (DynamicRayCastVehicleController) is launched at a given speed into
// (a) a fixed wall, (b) a 15 cm curb across the road, (c) a kinematic "traffic" box moving the same way at 40% speed,
// (d) a 1.5 m-tall sloped barrier hit at a 15 degree glancing angle.
// Reports: peak chassis contact-force-event magnitude (ground is never touched by the chassis), peak per-tick
// horizontal and vertical velocity change in g, and peak 100 ms (6-tick) windowed horizontal delta-v.
import { pathToFileURL } from 'node:url';
const mod = await import(pathToFileURL(process.argv[2]).href);
const RAPIER = mod.default ?? mod;
await RAPIER.init();

function probe(kind, speed) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 2000).setTranslation(0, -0.5, 0));
  const hitZ = speed * 1.0 + 8; // impact roughly 1 s after start
  let kin = null;
  if (kind === 'wall') world.createCollider(RAPIER.ColliderDesc.cuboid(10, 2, 0.5).setTranslation(0, 2, hitZ));
  if (kind === 'curb') world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.075, 0.15).setTranslation(0, 0.075, hitZ));
  if (kind === 'glancing') {
    // long barrier rotated 15 degrees about Y, its face crossing the car's path
    const a = (15 * Math.PI) / 180;
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 0.75, 60)
      .setTranslation(2.5 + 0, 0.75, hitZ + 0)
      .setRotation({ x: 0, y: Math.sin(-a / 2), z: 0, w: Math.cos(-a / 2) }));
  }
  if (kind === 'kinematic') {
    kin = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.9, hitZ));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.75, 2.2), kin);
  }
  let dynT = null;
  if (kind === 'dyn1000' || kind === 'dyn1500') {
    dynT = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.76, hitZ).setLinvel(0, 0, speed * 0.4));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.75, 2.2).setMass(kind === 'dyn1000' ? 1000 : 1500).setFriction(0.05), dynT);
  }
  const car = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.95, 0).setLinvel(0, 0, speed));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.4, 2.1).setMass(1000)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(0), car);
  const vc = world.createVehicleController(car);
  vc.setIndexForwardAxis = 2; vc.indexUpAxis = 1;
  for (const [x, z] of [[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]]) {
    vc.addWheel({ x, y: -0.2, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.3, 0.35);
  }
  for (let w = 0; w < 4; w++) {
    vc.setWheelSuspensionStiffness(w, 40); vc.setWheelMaxSuspensionForce(w, 60000);
    vc.setWheelFrictionSlip(w, 2.0); vc.setWheelSuspensionCompression(w, 4); vc.setWheelSuspensionRelaxation(w, 5);
  }
  const q = new RAPIER.EventQueue(true);
  let peakForce = 0, peakH = 0, peakV = 0, peakWin = 0, kz = hitZ;
  const hist = [];
  let prev = car.linvel();
  // settle suspension for 0.5 s while holding speed
  for (let i = 0; i < 30; i++) { vc.updateVehicle(1 / 60); car.setLinvel({ x: 0, y: car.linvel().y, z: speed }, true); if (dynT) dynT.setLinvel({ x: 0, y: dynT.linvel().y, z: speed * 0.4 }, true); world.step(q); q.drainContactForceEvents(() => {}); }
  prev = car.linvel();
  for (let i = 0; i < 180; i++) {
    if (kin) { kz += (speed * 0.4) / 60; kin.setNextKinematicTranslation({ x: 0, y: 0.9, z: kz }); }
    // promoted traffic: AI keeps driving it at lane speed until the gap closes, then physics takes over
    if (dynT && dynT.translation().z - car.translation().z > 4.6) dynT.setLinvel({ x: 0, y: dynT.linvel().y, z: speed * 0.4 }, true);
    vc.updateVehicle(1 / 60);
    world.step(q);
    q.drainContactForceEvents((e) => { peakForce = Math.max(peakForce, e.totalForceMagnitude()); });
    const v = car.linvel();
    const dh = Math.hypot(v.x - prev.x, v.z - prev.z), dvv = Math.abs(v.y - prev.y);
    peakH = Math.max(peakH, (dh * 60) / 9.81); peakV = Math.max(peakV, (dvv * 60) / 9.81);
    hist.push(v); if (hist.length > 7) hist.shift();
    peakWin = Math.max(peakWin, Math.hypot(v.x - hist[0].x, v.z - hist[0].z));
    prev = v;
  }
  return { kind, kmh: Math.round(speed * 3.6), peakChassisContactForceN: Math.round(peakForce),
    peakTickHorizG: +peakH.toFixed(1), peakTickVertG: +peakV.toFixed(1), peak100msHorizDeltaV_ms: +peakWin.toFixed(2) };
}
for (const kind of (process.env.KINDS ? process.env.KINDS.split(',') : ['wall', 'kinematic', 'dyn1000', 'dyn1500', 'glancing', 'curb'])) for (const s of [8, 15, 30]) console.log(JSON.stringify(probe(kind, s)));
