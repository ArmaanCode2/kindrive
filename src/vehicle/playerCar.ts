// The player's car: one Rapier rigid body with four suspension raycasts
// (DynamicRayCastVehicleController, a port of Bullet's btRaycastVehicle), plus the arcade layer.
// The car faces +Z with +Y up, so its left is +X. Positive steer = left.
import { GROUP, groups, RAPIER, type PhysicsWorld } from '../physics/physics';
import {
  HANDLING, downforce, engineForce, handbrakeGrip, maxSteerAngle, rearGripScale, yawRateLimit,
} from './handling';

export interface DriveControls {
  /** 0..1 */
  throttle: number;
  /** 0..1; also reverses when nearly stopped */
  brake: number;
  /** -1..1, positive = left */
  steer: number;
  handbrake: boolean;
}

export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

// Chassis-space layout.
export const CAR_DIMENSIONS = {
  halfWidth: 0.9,
  halfLength: 2.2,
  wheelBaseHalf: 1.36,
  trackHalf: 0.78,
  wheelRadius: 0.34,
  suspensionRest: 0.3,
  /** Height of the body origin above the wheel contact patch at rest (approximate). */
  rideHeight: 0.58,
};

const WHEELS: { x: number; z: number; front: boolean }[] = [
  { x: CAR_DIMENSIONS.trackHalf, z: CAR_DIMENSIONS.wheelBaseHalf, front: true }, // 0 front-left
  { x: -CAR_DIMENSIONS.trackHalf, z: CAR_DIMENSIONS.wheelBaseHalf, front: true }, // 1 front-right
  { x: CAR_DIMENSIONS.trackHalf, z: -CAR_DIMENSIONS.wheelBaseHalf, front: false }, // 2 rear-left
  { x: -CAR_DIMENSIONS.trackHalf, z: -CAR_DIMENSIONS.wheelBaseHalf, front: false }, // 3 rear-right
];

const ANTI_ROLL = 26000; // N per metre of left/right suspension difference
const AXLES: readonly (readonly [number, number])[] = [[0, 1], [2, 3]];
const AIR_LEVEL_TORQUE = 6000;
const AIR_LEVEL_DAMP = 2500;
// Tyre friction coefficient. Tuned with tests/_probe-style runs to about 1.0-1.1 g of cornering grip.
const FRICTION_SLIP = 1.0;

export class PlayerCar {
  readonly body: RAPIER.RigidBody;
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  /** The chassis collider; contact-force events on it report hits. */
  readonly chassis: RAPIER.Collider;
  /** Forward speed in m/s (negative when reversing). */
  speed = 0;
  /** Interpolation states, in physics/render coordinates. */
  readonly prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly currPos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly prevRot: Quat = { x: 0, y: 0, z: 0, w: 1 };
  readonly currRot: Quat = { x: 0, y: 0, z: 0, w: 1 };
  /** Smoothed steering wheel position (-1..1) for the cockpit animation. */
  steerInput = 0;
  airborneSeconds = 0;
  /**
   * Wreck (P4, after a hard crash): controls are ignored, every wheel is braked at full force with no
   * engine (brake input alone would mean reverse at low speed), and the arcade yaw clamp is off so the
   * wreck spins freely. The body stays dynamic.
   */
  locked = false;
  private handbrakeReleasedFor = 10;
  // Scratch objects for Rapier getters, so the 60 Hz step does not allocate.
  private readonly sv = { x: 0, y: 0, z: 0 };
  private readonly sw = { x: 0, y: 0, z: 0 };
  private readonly sq = { x: 0, y: 0, z: 0, w: 1 };

  constructor(private readonly physics: PhysicsWorld, spawn: Vec3, rotation: Quat = { x: 0, y: 0, z: 0, w: 1 }) {
    const L = CAR_DIMENSIONS;
    // Mass and inertia are set explicitly: a 1200 kg box-like car with its centre of mass low
    // (0.3 m above the road) so weaving at speed does not tip it.
    const m = HANDLING.mass;
    const w = 1.8, h = 1.2, l = 4.3;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y, spawn.z)
      .setRotation(rotation)
      .setAdditionalMassProperties(
        m,
        { x: 0, y: -0.28, z: 0.05 },
        { x: (m / 12) * (h * h + l * l), y: (m / 12) * (w * w + l * l), z: (m / 12) * (w * w + h * h) },
        { x: 0, y: 0, z: 0, w: 1 },
      )
      .setCcdEnabled(true)
      .setLinearDamping(0.02)
      .setAngularDamping(0.3);
    this.body = physics.world.createRigidBody(desc);
    this.chassis = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(L.halfWidth, 0.36, L.halfLength)
        .setTranslation(0, 0.22, 0)
        .setDensity(0)
        .setFriction(0.4)
        // Real impacts with traffic report through contact-force events above the threshold. Light grazes
        // don't, so a traffic car isn't wrecked on the driver's screen alone (riders and spectators draw
        // traffic from the schedule until P4 shares hits).
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(2000)
        .setCollisionGroups(groups(GROUP.CAR, GROUP.WORLD | GROUP.TRAFFIC | GROUP.RAGDOLL)),
      this.body,
    );

    const vc = physics.world.createVehicleController(this.body);
    vc.indexUpAxis = 1;
    vc.setIndexForwardAxis = 2;
    for (const wh of WHEELS) {
      vc.addWheel({ x: wh.x, y: 0, z: wh.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, L.suspensionRest, L.wheelRadius);
    }
    for (let i = 0; i < WHEELS.length; i++) {
      vc.setWheelSuspensionStiffness(i, 34);
      vc.setWheelSuspensionCompression(i, 2.6);
      vc.setWheelSuspensionRelaxation(i, 3.4);
      vc.setWheelMaxSuspensionTravel(i, 0.25);
      vc.setWheelMaxSuspensionForce(i, 40000);
      vc.setWheelFrictionSlip(i, FRICTION_SLIP);
      vc.setWheelSideFrictionStiffness(i, 1);
    }
    this.vehicle = vc;
    this.snapshot();
    this.copyToPrev();
  }

  /** Apply controls and the arcade layer, then let the controller cast its wheels. Call once per physics step. */
  prePhysics(c: DriveControls, dt: number): void {
    const body = this.body;
    const vc = this.vehicle;
    body.resetForces(true);
    body.resetTorques(true);

    const v = body.linvel(this.sv);
    const q = body.rotation(this.sq);
    // Local axes from the rotation.
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const lx = 1 - 2 * (q.y * q.y + q.z * q.z), ly = 2 * (q.x * q.y + q.w * q.z), lz = 2 * (q.x * q.z - q.w * q.y);
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    const forward = v.x * fx + v.y * fy + v.z * fz;
    const lateral = v.x * lx + v.y * ly + v.z * lz;
    this.speed = forward;
    const locked = this.locked;
    this.steerInput = locked ? 0 : c.steer;

    // Steering: the lock narrows with speed.
    const steerAngle = locked ? 0 : c.steer * maxSteerAngle(forward);
    vc.setWheelSteering(0, steerAngle);
    vc.setWheelSteering(1, steerAngle);

    // Throttle, brake and reverse.
    let drive = 0;
    let brake = 0;
    if (locked) {
      brake = HANDLING.maxBrake;
    } else if (c.brake > 0.05 && forward < 1.0 && c.throttle < 0.05) {
      // Reverse, up to its top speed; rolling backwards well above it (after a spin), the same key brakes.
      // The gap between the two keeps brake and engine from fighting at the top speed.
      if (forward > -HANDLING.maxReverseSpeed) drive = -0.45 * HANDLING.maxEngineForce * c.brake;
      else if (forward < -HANDLING.maxReverseSpeed - 1) brake = c.brake * HANDLING.maxBrake;
    } else {
      drive = engineForce(forward, c.throttle);
      brake = c.brake * HANDLING.maxBrake;
    }
    if (!locked && c.throttle < 0.05 && c.brake < 0.05 && Math.abs(forward) < 0.6) brake = 4; // hold still at rest
    vc.setWheelEngineForce(2, drive / 2);
    vc.setWheelEngineForce(3, drive / 2);
    for (let i = 0; i < 4; i++) vc.setWheelBrake(i, brake);

    // Rear grip from slip angle and handbrake.
    const handbrake = c.handbrake && !locked;
    if (handbrake) this.handbrakeReleasedFor = 0;
    else this.handbrakeReleasedFor += dt;
    const slip = Math.abs(forward) > 2 ? Math.atan2(Math.abs(lateral), Math.abs(forward)) : 0;
    const rearGrip = rearGripScale(slip) * handbrakeGrip(handbrake, this.handbrakeReleasedFor);
    vc.setWheelSideFrictionStiffness(2, rearGrip);
    vc.setWheelSideFrictionStiffness(3, rearGrip);
    if (handbrake) {
      vc.setWheelBrake(2, Math.max(brake, HANDLING.maxBrake * 0.5));
      vc.setWheelBrake(3, Math.max(brake, HANDLING.maxBrake * 0.5));
    }

    // Downforce along the car's down axis.
    const df = downforce(forward);
    body.addForce({ x: -ux * df, y: -uy * df, z: -uz * df }, true);

    vc.updateVehicle(dt, undefined, groups(GROUP.CAR, GROUP.WORLD));

    // Anti-roll per axle: push up the more compressed side, down the extended side.
    for (const [left, right] of AXLES) {
      if (!vc.wheelIsInContact(left) || !vc.wheelIsInContact(right)) continue;
      const diff = (vc.wheelSuspensionLength(right) ?? 0) - (vc.wheelSuspensionLength(left) ?? 0);
      const f = ANTI_ROLL * diff;
      const hl = vc.wheelHardPoint(left);
      const hr = vc.wheelHardPoint(right);
      if (!hl || !hr) continue;
      body.addForceAtPoint({ x: ux * f, y: uy * f, z: uz * f }, hl, true);
      body.addForceAtPoint({ x: -ux * f, y: -uy * f, z: -uz * f }, hr, true);
    }

    // Airborne: gently level the car (Makeev's in-flight stabilisation).
    let grounded = 0;
    for (let i = 0; i < 4; i++) if (vc.wheelIsInContact(i)) grounded++;
    if (grounded === 0) {
      this.airborneSeconds += dt;
      const w = body.angvel(this.sw);
      // Torque toward world up: axis = up x worldUp = (-uz, 0, ux) when worldUp = +Y.
      body.addTorque({
        x: -uz * AIR_LEVEL_TORQUE - w.x * AIR_LEVEL_DAMP,
        y: 0,
        z: ux * AIR_LEVEL_TORQUE - w.z * AIR_LEVEL_DAMP,
      }, true);
    } else {
      this.airborneSeconds = 0;
    }

    // Yaw-rate clamp keeps keyboard lane changes from snapping into spins.
    const w = body.angvel(this.sw);
    const yaw = w.x * ux + w.y * uy + w.z * uz;
    const limit = yawRateLimit(forward);
    if (!locked && Math.abs(yaw) > limit && grounded > 0) {
      const excess = yaw - Math.sign(yaw) * limit;
      body.setAngvel({ x: w.x - excess * ux, y: w.y - excess * uy, z: w.z - excess * uz }, true);
    }
  }

  /** Ghost: the chassis stops colliding with traffic (paused or just-resumed multiplayer drivers). */
  setGhost(ghost: boolean): void {
    const filter = ghost ? GROUP.WORLD | GROUP.RAGDOLL : GROUP.WORLD | GROUP.TRAFFIC | GROUP.RAGDOLL;
    this.chassis.setCollisionGroups(groups(GROUP.CAR, filter));
  }

  /** Record the new physics state for render interpolation. Call once after each physics step. */
  postPhysics(): void {
    this.copyToPrev();
    this.snapshot();
  }

  /** Teleport along z for a floating-origin shift; velocity and interpolation history are kept. */
  shiftZ(dz: number): void {
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true);
    this.prevPos.z += dz;
    this.currPos.z += dz;
  }

  /** Place the car at a pose with zero velocity (start of a run). */
  resetTo(pos: Vec3, rot: Quat): void {
    this.body.setTranslation(pos, true);
    this.body.setRotation(rot, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = 0;
    this.snapshot();
    this.copyToPrev();
  }

  dispose(): void {
    this.physics.world.removeVehicleController(this.vehicle);
    this.physics.world.removeRigidBody(this.body);
  }

  private snapshot(): void {
    const t = this.body.translation(this.sv);
    const r = this.body.rotation(this.sq);
    this.currPos.x = t.x; this.currPos.y = t.y; this.currPos.z = t.z;
    this.currRot.x = r.x; this.currRot.y = r.y; this.currRot.z = r.z; this.currRot.w = r.w;
  }

  private copyToPrev(): void {
    this.prevPos.x = this.currPos.x; this.prevPos.y = this.currPos.y; this.prevPos.z = this.currPos.z;
    this.prevRot.x = this.currRot.x; this.prevRot.y = this.currRot.y;
    this.prevRot.z = this.currRot.z; this.prevRot.w = this.currRot.w;
  }
}
