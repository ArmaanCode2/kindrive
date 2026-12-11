// Usage: node rapier_spherical_limits.mjs <path-to-rapier.mjs>
// Tests whether per-axis angular limits on a spherical joint are reachable from JS via the raw API.
import { pathToFileURL } from 'node:url';
const mod = await import(pathToFileURL(process.argv[2]).href);
const RAPIER = mod.default ?? mod;
await RAPIER.init();

function run(useLimits) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const anchor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, 0));
  const arm = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.05, 0.5, 0.05), arm);
  const j = world.createImpulseJoint(
    RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.5, z: 0 }), anchor, arm, true);
  if (useLimits) {
    const AX = RAPIER.JointAxis ?? { AngX: 3, AngY: 4, AngZ: 5 };
    for (const a of [AX.AngX, AX.AngY, AX.AngZ]) world.impulseJoints.raw.jointSetLimits(j.handle, a, -0.3, 0.3);
  }
  // Swing the arm hard around Z and twist around Y
  arm.setAngvel({ x: 0, y: 4, z: 8 }, true);
  let maxSwing = 0, maxTwist = 0;
  for (let i = 0; i < 240; i++) {
    world.step();
    const r = arm.rotation();
    // swing: angle between body Y axis and world -Y... use body up vector
    const { x, y, z, w } = r;
    const upY = 1 - 2 * (x * x + z * z); // y component of rotated (0,1,0)
    maxSwing = Math.max(maxSwing, Math.acos(Math.max(-1, Math.min(1, upY))));
    maxTwist = Math.max(maxTwist, Math.abs(2 * Math.atan2(y, w)));
  }
  return { useLimits, maxSwingRad: +maxSwing.toFixed(3), maxTwistRad: +maxTwist.toFixed(3),
    jointAxisEnumExported: !!RAPIER.JointAxis };
}
console.log(JSON.stringify(run(false)));
console.log(JSON.stringify(run(true)));
