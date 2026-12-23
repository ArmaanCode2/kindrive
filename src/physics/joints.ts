// Joint limits for the ragdolls. Rapier 0.21's high-level API has limits only on unit joints (revolute,
// prismatic); spherical joints expose motors but no limits setter. The engine supports per-axis angular
// limits on any joint, so they go through the raw joint set (measured in temp/research-physics.md 1.1:
// a hard-spun bar with ±0.3 rad stays within ~0.32 rad). Every ragdoll joint is limited through here.
//
// Angles are measured between the joint's two local frames (setLocalFrame1/2), so build the frames to
// coincide at the rest pose and the limits are relative to that pose. AngX/AngY/AngZ are the frame's
// axes; a revolute joint's free axis is AngX. Limits are box-shaped per axis, not a cone.
import { RAPIER } from './physics';

export type AngularAxis = RAPIER.JointAxis.AngX | RAPIER.JointAxis.AngY | RAPIER.JointAxis.AngZ;
export type Range = readonly [number, number];

type RawAxis = Parameters<RAPIER.World['impulseJoints']['raw']['jointSetLimits']>[1];

/** Limit rotation about one angular axis of a joint to [min, max] radians (relative to the frames' rest alignment). */
export function setAngularLimit(world: RAPIER.World, joint: RAPIER.ImpulseJoint, axis: AngularAxis, min: number, max: number): void {
  if (axis !== RAPIER.JointAxis.AngX && axis !== RAPIER.JointAxis.AngY && axis !== RAPIER.JointAxis.AngZ) {
    throw new RangeError(`not an angular axis: ${axis}`);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) throw new RangeError(`bad joint limits [${min}, ${max}]`);
  world.impulseJoints.raw.jointSetLimits(joint.handle, axis as number as RawAxis, min, max);
}

/** All three angular axes of a spherical joint. */
export function setSphericalLimits(world: RAPIER.World, joint: RAPIER.ImpulseJoint, limits: { x: Range; y: Range; z: Range }): void {
  setAngularLimit(world, joint, RAPIER.JointAxis.AngX, limits.x[0], limits.x[1]);
  setAngularLimit(world, joint, RAPIER.JointAxis.AngY, limits.y[0], limits.y[1]);
  setAngularLimit(world, joint, RAPIER.JointAxis.AngZ, limits.z[0], limits.z[1]);
}

/**
 * A motor on one angular axis that pulls toward the angle `target` from the frames' rest alignment (`stiffness`, 1/s2) and
 * brakes the turning (`damping`, 1/s; 2 x the root of the stiffness stops there without swinging past). Through the raw joint set as well: in 0.21 createImpulseJoint does not return a
 * SphericalImpulseJoint for a ball joint, whatever the typings say, so there is no object with the motor methods
 * (tests/physics/joints.test.ts shows it).
 */
export function setAngularMotor(world: RAPIER.World, joint: RAPIER.ImpulseJoint, axis: AngularAxis, stiffness: number, damping: number, target = 0): void {
  world.impulseJoints.raw.jointConfigureMotorPosition(joint.handle, axis as number as RawAxis, target, stiffness, damping);
}
