// The player's car: one Rapier rigid body on four suspension rays (DynamicRayCastVehicleController, a port of
// Bullet's btRaycastVehicle). The controller only does the springs: its own grip is switched off, and every force
// between tyre and road comes from here (P6): tyre.ts per wheel, drivetrain.ts for engine and gears, plus springs
// between the wheels of an axle, air drag and downforce, and the driver's assists. The forces act where the tyres
// touch the road, below the centre of mass, so braking loads the front wheels and a bend the outer ones by itself.
// The car faces +Z with +Y up, so its left is +X. Positive steer = left.
//
// Wheel speeds, gear and revs are state of their own: whoever sets the body's velocity calls syncWheels() after it.
import { GROUP, groups, RAPIER, type PhysicsWorld } from '../physics/physics';
import { DEFAULT_CAR, specOf, type CarId, type CarSpec, type Tune } from './cars';
import { Drivetrain } from './drivetrain';
import { ASSISTS_ON, fastness, FEEL, feel, FULL_LOCK, MAX_REVERSE_SPEED, steerLimit, steerLock, type Assists } from './handling';
import { ORIGIN, SHAPES } from './shapes';
import { DRAFT } from './slipstream';
import { frictionAt, Wheel } from './tyre';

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

// What is the same for every car; how far its wheels stand apart belongs to its category (cars.ts), its size to the car (shapes.ts).
export const CAR_DIMENSIONS = {
  /** Gears and springs are tuned for this one; a drawn wheel has its own size and turns as fast as that asks for. */
  wheelRadius: 0.34,
  suspensionRest: 0.3,
  /** Height of the body origin above the wheel contact patch at rest (approximate). */
  rideHeight: 0.58,
};

/** Which way each wheel is from the middle: front left, front right, rear left, rear right. */
const WHEELS: readonly { x: 1 | -1; z: 1 | -1 }[] = [{ x: 1, z: 1 }, { x: -1, z: 1 }, { x: 1, z: -1 }, { x: -1, z: -1 }];

const AIR_LEVEL_TORQUE = 6000;
const AIR_LEVEL_DAMP = 2500;
export const GRAVITY = 9.81;
/** Suspension length at rest: the same for every car, whatever its springs (BODY_ORIGIN_HEIGHT depends on it). */
const REST_LENGTH = CAR_DIMENSIONS.suspensionRest - GRAVITY / (4 * 34);
/** A heavily loaded tyre grips this much less per newton (share per standing load). */
export const LOAD_SENSITIVITY = 0.1;
/** Tyre load counts up to this many times the standing one (a hard landing is not endless grip). */
const MAX_LOAD = 3;
/** Resistance of a rolling tyre, share of its load. */
export const ROLLING = 0.012;
const PEAK_SLIP = 0.1;
/** The rear tyres grip best at a smaller slip angle than the front ones: the tail follows sooner. */
const REAR_STIFFER = 0.8;
const WHEEL_INERTIA = 1.2;
export const HANDBRAKE_TORQUE = 2600;
/** A wreck's wheels: locked, whatever happens. */
const WRECK_BRAKE = 20000;
/** Most torque that ties the two driven wheels together, N m. */
const MAX_LOCK = 400;
/** Stability control: yaw above what the wheels ask for is held back this hard (1/s), up to this much (rad/s2). */
const YAW_HOLD = 26;
const YAW_HOLD_MAX = 11;
const YAW_ROOM = 0.012;
/** And yaw that is still missing is helped along (FEEL.help, 1/s), up to this much (rad/s2). */
const YAW_HELP_MAX = 3.2;
/** For this long after the handbrake the tail may stay out, s; and how far, rad (fading in over the second one). */
const SLIDE_ALLOWED = 0.7;
const SLIDE_ANGLE = 0.4;
const SLIDE_FADE = 0.25;

/** The steering help fades in between these speeds, m/s. */
const HELP_FROM = 2;
const HELP_FULL = 5;
/** The car's `bite` comes in between these speeds, m/s: slower than that the tyres hold it still, and more than that would shake it. */
const BITE_FROM = 4;
const BITE_FULL = 12;
/** Faster than this sideways the car is spinning, not parking: S brakes then, m/s. */
const SPINNING = 5;

const WHEEL_RAYS = groups(GROUP.CAR, GROUP.WORLD);
const UP = { x: 0, y: 1, z: 0 };

/** The box a car is to others (it has no weight of its own: weighCar). */
export function carBox(id: CarId): RAPIER.ColliderDesc {
  const s = SHAPES[id];
  return RAPIER.ColliderDesc.cuboid(s.width / 2, (s.high - s.low) / 2, s.length / 2).setTranslation(0, (s.high + s.low) / 2 - ORIGIN, 0).setDensity(0).setFriction(0.4);
}

/** That box becomes the one of another car. */
export function reshape(box: RAPIER.Collider, id: CarId): void {
  const s = SHAPES[id];
  box.setHalfExtents({ x: s.width / 2, y: (s.high - s.low) / 2, z: s.length / 2 });
  box.setTranslationWrtParent({ x: 0, y: (s.high + s.low) / 2 - ORIGIN, z: 0 });
}

/** Give a body the mass of a car. `inertia` takes its moments about the car's axes. */
export function weighCar(body: RAPIER.RigidBody, spec: CarSpec, inertia: Vec3): void {
  const m = spec.mass, [l, w, h] = spec.bulk;
  inertia.x = (m / 12) * (h * h + l * l); inertia.y = (m / 12) * (w * w + l * l); inertia.z = (m / 12) * (w * w + h * h);
  body.setAdditionalMassProperties(m, { x: 0, y: spec.comY, z: spec.comZ }, inertia, { x: 0, y: 0, z: 0, w: 1 }, true);
}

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
  /** Pass the Bomb: it was thrown up by the bang, and nothing but its weight brings it down: as high at 250 km/h as at a standstill, and as on the friends' pages (render/ghostWreck.ts). */
  thrown = false;
  /** The car that is driven and how it drives (its category's, or the one of a police chase); changed with setCar. */
  id: CarId = DEFAULT_CAR;
  spec: CarSpec = specOf(DEFAULT_CAR);
  readonly assists: Assists = { ...ASSISTS_ON };
  readonly drivetrain = new Drivetrain(this.spec.engine, CAR_DIMENSIONS.wheelRadius);
  /** Front left, front right, rear left, rear right. */
  readonly wheels: readonly Wheel[] = WHEELS.map(() => new Wheel(CAR_DIMENSIONS.wheelRadius));

  /** ABS and traction control for the display: switched on (1, 2), holding a wheel in the last step (4, 8). */
  get helps(): number {
    let h = (this.assists.abs ? 1 : 0) | (this.assists.traction ? 2 : 0);
    for (let i = 0; i < 4; i++) { const w = this.wheels[i]; if (w.absWorks) h |= 4; if (w.tractionWorks) h |= 8; }
    return h;
  }
  /** Angle of the front wheels, rad (positive: left). */
  steerAngle = 0;
  /** How long the turning the driver asks for takes to build up, times that of FEEL (handling.ts): 1 as measured there, less for whoever wants a quicker car (input/steering.ts). It changes neither the grip nor how tight a bend the car can take. */
  turnIn = 1;
  /**
   * How hard the car can corner, times what its tyres hold: 1 as they are. The part above 1 pushes at the height of the centre of mass, so the car
   * leans no more than before and a tall one stays on its wheels. Braking and pulling away are not touched.
   */
  bite = 1;
  /** Grip of the road, 1 = dry (P7: wet). */
  roadGrip = 1;
  /** Police chase: the engine is this many times as strong and the car goes this much faster at the most (boost.ts); what the tyres still hold and how fast they still pull, m/s (spikes.ts). */
  power = 1;
  faster = 1;
  tyreGrip = 1;
  limp = Number.POSITIVE_INFINITY;
  // Scratch objects for Rapier getters, so the 60 Hz step does not allocate.
  private readonly sv = { x: 0, y: 0, z: 0 };
  private readonly sw = { x: 0, y: 0, z: 0 };
  private readonly sp = { x: 0, y: 0, z: 0 };
  private readonly sf = { x: 0, y: 0, z: 0 };
  private readonly sn = new RAPIER.Vector3(0, 1, 0);
  private readonly inertia = { x: 1, y: 1, z: 1 };
  /** Seconds since the handbrake was let go. */
  private sinceHandbrake = 10;
  /** How much of the calm air behind another car we are in, 0..1 (slipstream.ts). */
  draft = 0;
  /** The turning the driver asks for, as it builds up, rad/s (stability control). */
  private askedYaw = 0;
  private readonly length = new Float64Array(4);
  private readonly contact = new Uint8Array(4);
  private readonly sq = { x: 0, y: 0, z: 0, w: 1 };
  private ghost = false;
  /** Friends' cars are solid for this one (game/bumpCars.ts); off: it drives through them. */
  private bumps = false;

  constructor(private readonly physics: PhysicsWorld, spawn: Vec3, rotation: Quat = { x: 0, y: 0, z: 0, w: 1 }) {
    const L = CAR_DIMENSIONS;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y, spawn.z)
      .setRotation(rotation)
      .setCcdEnabled(true)
      .setLinearDamping(0) // the air's drag is a force of its own
      .setAngularDamping(0.1);
    this.body = physics.world.createRigidBody(desc);
    this.chassis = physics.world.createCollider(
      carBox(this.id)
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
      vc.addWheel({ x: wh.x * this.spec.track, y: 0, z: wh.z * this.spec.axle }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, L.suspensionRest, L.wheelRadius);
    }
    for (let i = 0; i < WHEELS.length; i++) {
      vc.setWheelMaxSuspensionTravel(i, 0.25);
      vc.setWheelMaxSuspensionForce(i, 40000);
      // The controller's own grip: off.
      vc.setWheelFrictionSlip(i, 0);
      vc.setWheelSideFrictionStiffness(i, 0);
      vc.setWheelEngineForce(i, 0);
      vc.setWheelBrake(i, 0);
    }
    this.vehicle = vc;
    this.setCar(this.id);
    this.snapshot();
    this.copyToPrev();
  }

  /** Turn this car into one of the others: the body, its colliders and its place stay. Call it between runs. */
  setCar(id: CarId, tune: Tune = 'own'): void {
    const spec = specOf(id, tune);
    if (id !== this.id) reshape(this.chassis, id);
    this.id = id;
    this.spec = spec;
    this.drivetrain.spec = spec.engine;
    weighCar(this.body, spec, this.inertia);
    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelChassisConnectionPointCs(i, { x: WHEELS[i].x * spec.track, y: 0, z: WHEELS[i].z * spec.axle });
      this.vehicle.setWheelSuspensionStiffness(i, spec.spring);
      this.vehicle.setWheelSuspensionCompression(i, spec.bump);
      this.vehicle.setWheelSuspensionRelaxation(i, spec.rebound);
      this.vehicle.setWheelSuspensionRestLength(i, REST_LENGTH + GRAVITY / (4 * spec.spring));
      this.wheels[i].peakX = PEAK_SLIP;
      this.wheels[i].peakY = i < 2 ? spec.peakSide : spec.peakSide * REAR_STIFFER;
    }
    this.syncWheels();
  }

  /** Another engine in the car that is driven, also in the middle of a run (police chase: a runner joins the police). */
  retune(tune: Tune): void {
    this.spec = specOf(this.id, tune);
    this.drivetrain.spec = this.spec.engine;
  }

  /** The body's velocity was set from outside: the wheels roll along at it, in a gear that fits. */
  syncWheels(): void {
    this.askedYaw = 0;
    const v = this.body.linvel(this.sv), q = this.body.rotation(this.sq);
    const forward = v.x * 2 * (q.x * q.z + q.w * q.y) + v.y * 2 * (q.y * q.z - q.w * q.x) + v.z * (1 - 2 * (q.x * q.x + q.y * q.y));
    this.speed = forward;
    for (const w of this.wheels) w.roll(forward);
    this.drivetrain.settle(forward);
  }

  /** Apply the controls and every force on the car, then let the world step. Call once per physics step. */
  prePhysics(c: DriveControls, dt: number): void {
    const body = this.body, vc = this.vehicle, spec = this.spec, locked = this.locked, as = this.assists;
    body.resetForces(true);
    body.resetTorques(true);

    const v = body.linvel(this.sv), w = body.angvel(this.sw), q = body.rotation(this.sq), p = body.translation(this.sp);
    // The car's axes: f forward, l left, u up.
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const lx = 1 - 2 * (q.y * q.y + q.z * q.z), ly = 2 * (q.x * q.y + q.w * q.z), lz = 2 * (q.x * q.z - q.w * q.y);
    const ux = 2 * (q.x * q.y - q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z + q.w * q.x);
    const forward = v.x * fx + v.y * fy + v.z * fz;
    const lateral = v.x * lx + v.y * ly + v.z * lz;
    const yaw = w.x * ux + w.y * uy + w.z * uz;
    this.speed = forward;
    this.steerInput = locked ? 0 : c.steer;

    // Steering. With the help on, the wheels never turn further than the tyres can use, seen from where the front
    // of the car is really going: so in a slide they follow it (that is countersteering).
    const a = spec.axle - spec.comZ;
    const bite = locked ? 1 : 1 + (this.bite - 1) * Math.min(1, Math.max(0, (forward - BITE_FROM) / (BITE_FULL - BITE_FROM)));
    let steer = locked ? 0 : c.steer * steerLock(forward, bite);
    if (as.steering && !locked && forward > HELP_FROM) {
      const slide = Math.atan2(lateral + yaw * a, forward), limit = steerLimit(forward, spec.peakSide);
      const helped = Math.min(FULL_LOCK, Math.max(-FULL_LOCK, Math.min(slide + limit, Math.max(slide - limit, steer))));
      steer += (helped - steer) * Math.min(1, (forward - HELP_FROM) / (HELP_FULL - HELP_FROM));
    }
    this.steerAngle = steer;

    // Pedals. S at a standstill means reverse, up to its top speed; rolling backwards well above that, or sliding
    // sideways, it brakes.
    // The gap between the two keeps brake and engine from fighting there.
    let throttle = 0, brake = 0, reverse = false;
    if (!locked) {
      if (c.brake > 0.05 && forward < 1 && c.throttle < 0.05 && Math.abs(lateral) < SPINNING) {
        if (forward < -MAX_REVERSE_SPEED - 1) brake = c.brake;
        else {
          reverse = true;
          throttle = 0.55 * c.brake * Math.min(1, Math.max(0, forward + MAX_REVERSE_SPEED));
        }
      } else {
        throttle = Math.min(1, Math.max(0, c.throttle)) * Math.min(1, Math.max(0, Math.min(spec.topSpeed * this.faster + DRAFT.top * this.draft, this.limp) - forward));
        brake = Math.min(1, Math.max(0, c.brake));
      }
    }
    // Rolling backwards with the throttle down: stop first, then pull away.
    if (throttle > 0 && !reverse && forward < -1.5) { brake = throttle; throttle = 0; }
    const park = !locked && c.throttle < 0.05 && c.brake < 0.05 && Math.abs(forward) < 0.6; // hold still at rest
    const handbrake = c.handbrake && !locked;
    this.sinceHandbrake = handbrake ? 0 : this.sinceHandbrake + dt;

    const wheels = this.wheels, d0 = spec.driven === 'front' ? 0 : 2, d1 = d0 + 1, drive = this.drivetrain;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    drive.step(throttle, reverse, forward, (wheels[d0].omega + wheels[d1].omega) / 2, dt, speed, brake);
    const pull = drive.torque > 0 ? drive.torque * this.power : drive.torque, grip = this.roadGrip * this.tyreGrip;
    const tie = Math.max(-MAX_LOCK, Math.min(MAX_LOCK, spec.lock * (wheels[d0].omega - wheels[d1].omega)));

    vc.updateVehicle(dt, undefined, WHEEL_RAYS);

    // Weight on each tyre: its spring, plus the bar that ties it to the wheel across.
    let total = 0, grounded = 0;
    for (let i = 0; i < 4; i++) {
      const on = vc.wheelIsInContact(i);
      this.length[i] = vc.wheelSuspensionLength(i) ?? CAR_DIMENSIONS.suspensionRest;
      this.contact[i] = on ? 1 : 0;
      if (on) grounded++;
    }
    let tx = 0, ty = 0, tz = 0; // torque about the centre of mass
    let rx = 0, ry = 0, rz = 0; // force
    for (let axle = 0; axle < 2; axle++) {
      const L = 2 * axle, R = L + 1;
      const bar = this.contact[L] && this.contact[R] ? (axle === 0 ? spec.rollFront : spec.rollRear) * (this.length[R] - this.length[L]) : 0;
      const limit = (MAX_LOAD * spec.mass * GRAVITY) / 4;
      for (let i = L; i <= R; i++) {
        const force = this.contact[i] ? (vc.wheelSuspensionForce(i) ?? 0) + (i === L ? bar : -bar) : 0;
        wheels[i].load = Math.min(limit, Math.max(0, force));
        total += wheels[i].load;
      }
      // The bar pushes the body up at the more compressed side and down at the other: a torque about its length.
      const roll = -bar * 2 * spec.track;
      tx -= roll * fx; ty -= roll * fy; tz -= roll * fz;
    }

    const cx = p.x + ux * spec.comY + fx * spec.comZ, cy = p.y + uy * spec.comY + fy * spec.comZ, cz = p.z + uz * spec.comY + fz * spec.comZ;
    const sin = Math.sin(steer), cos = Math.cos(steer);
    const standing = (spec.mass * GRAVITY) / 4;
    for (let i = 0; i < 4; i++) {
      const wh = wheels[i], front = i < 2, driven = i === d0 || i === d1;
      wh.drive = driven ? pull / 2 + (i === d0 ? -tie : tie) : 0;
      wh.inertia = WHEEL_INERTIA + (driven ? drive.inertia / 2 : 0);
      const pedal = (brake * spec.brakes * (front ? spec.brakeFront : 1 - spec.brakeFront)) / 2;
      wh.brake = (locked || park ? WRECK_BRAKE : pedal + (handbrake && !front ? HANDBRAKE_TORQUE : 0)) + ROLLING * wh.load * wh.radius;
      wh.abs = as.abs && !locked && !park && !(handbrake && !front);
      wh.traction = as.traction && !locked && !(handbrake && !front);
      wh.friction = frictionAt(wh.load, standing, front ? spec.gripFront : spec.gripRear, LOAD_SENSITIVITY) * grip;
      wh.mass = total > 0 ? (spec.mass * wh.load) / total : 0;
      if (!this.contact[i] || !(wh.load > 0)) {
        wh.load = wh.vx = wh.vy = wh.gx = wh.gy = 0;
        wh.solve(dt);
        continue;
      }
      // The contact point, from the centre of mass, and how the body moves there.
      const atX = WHEELS[i].x * spec.track, atZ = WHEELS[i].z * spec.axle, drop = this.length[i] + CAR_DIMENSIONS.wheelRadius;
      const ox = p.x + lx * atX + fx * atZ - ux * drop - cx, oy = p.y + ly * atX + fy * atZ - uy * drop - cy, oz = p.z + lz * atX + fz * atZ - uz * drop - cz;
      const px = v.x + w.y * oz - w.z * oy, py = v.y + w.z * ox - w.x * oz, pz = v.z + w.x * oy - w.y * ox;
      // Along and across the wheel, in the plane of the road.
      const n = vc.wheelContactNormal(i, this.sn) ?? UP;
      let ax = front ? fx * cos + lx * sin : fx, ay = front ? fy * cos + ly * sin : fy, az = front ? fz * cos + lz * sin : fz;
      const out = ax * n.x + ay * n.y + az * n.z;
      ax -= out * n.x; ay -= out * n.y; az -= out * n.z;
      const len = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
      ax /= len; ay /= len; az /= len;
      const bx = n.y * az - n.z * ay, by = n.z * ax - n.x * az, bz = n.x * ay - n.y * ax;
      wh.vx = px * ax + py * ay + pz * az;
      wh.vy = px * bx + py * by + pz * bz;
      // What a force along either direction has to move there: the car's mass, less because it also turns the car
      // (r x d, in the car's axes, over its inertia). With the whole mass the tyres would push a slow car past a stop.
      const J = this.inertia, m = spec.mass;
      let jx = oy * az - oz * ay, jy = oz * ax - ox * az, jz = ox * ay - oy * ax;
      let jl = jx * lx + jy * ly + jz * lz, ju = jx * ux + jy * uy + jz * uz, jf = jx * fx + jy * fy + jz * fz;
      wh.giveX = 1 / (1 + m * ((jl * jl) / J.x + (ju * ju) / J.y + (jf * jf) / J.z));
      jx = oy * bz - oz * by; jy = oz * bx - ox * bz; jz = ox * by - oy * bx;
      jl = jx * lx + jy * ly + jz * lz; ju = jx * ux + jy * uy + jz * uz; jf = jx * fx + jy * fy + jz * fz;
      wh.giveY = 1 / (1 + m * ((jl * jl) / J.x + (ju * ju) / J.y + (jf * jf) / J.z));
      wh.gx = -GRAVITY * ay;
      wh.gy = -GRAVITY * by;
      wh.solve(dt);
      const Fx = wh.fx * ax + wh.fy * bx, Fy = wh.fx * ay + wh.fy * by, Fz = wh.fx * az + wh.fy * bz;
      rx += Fx; ry += Fy; rz += Fz;
      tx += oy * Fz - oz * Fy; ty += oz * Fx - ox * Fz; tz += ox * Fy - oy * Fx;
      if (bite !== 1) {
        const more = (bite - 1) * wh.fy, Bx = more * bx, By = more * by, Bz = more * bz, h = ox * ux + oy * uy + oz * uz, qx = ox - h * ux, qy = oy - h * uy, qz = oz - h * uz;
        rx += Bx; ry += By; rz += Bz;
        tx += qy * Bz - qz * By; ty += qz * Bx - qx * Bz; tz += qx * By - qy * Bx;
      }
    }

    // Air: drag against the motion, downforce on the axles.
    const down = this.thrown && grounded === 0 ? 0 : spec.downforce * forward * forward, drag = spec.drag * (1 - DRAFT.drag * this.draft) * speed;
    rx -= drag * v.x + ux * down; ry -= drag * v.y + uy * down; rz -= drag * v.z + uz * down;
    // Its centre, ahead of the centre of mass by `lead`: torque = (f x lead) x (-u x down) = +l x lead x down.
    const lead = ((2 * spec.downFront - 1) * spec.axle - spec.comZ) * down;
    tx += lx * lead; ty += ly * lead; tz += lz * lead;

    if (grounded === 0) {
      // Airborne: gently level the car (Makeev's in-flight stabilisation). Axis = up x worldUp = (-uz, 0, ux).
      this.airborneSeconds += dt;
      tx += -uz * AIR_LEVEL_TORQUE - w.x * AIR_LEVEL_DAMP;
      tz += ux * AIR_LEVEL_TORQUE - w.z * AIR_LEVEL_DAMP;
    } else {
      this.airborneSeconds = 0;
      if (as.stability && !locked && forward > 5 && this.sinceHandbrake <= SLIDE_ALLOWED) {
        // The handbrake has the tail out: that is what the player wants, up to here. Then the turning is held back.
        this.askedYaw = yaw;
        const angle = Math.atan2(Math.abs(lateral), forward), t = Math.min(1, Math.max(0, (angle - SLIDE_ANGLE) / SLIDE_FADE));
        if (t > 0 && yaw * lateral < 0) {
          const hold = -Math.sign(yaw) * Math.min(2 * YAW_HOLD_MAX, YAW_HOLD * t * Math.abs(yaw)) * this.inertia.y;
          tx += ux * hold; ty += uy * hold; tz += uz * hold;
        }
      } else if (!(as.stability && !locked && forward > 5)) this.askedYaw = yaw;
      else {
        // What the front wheels ask for, but not more than the grip allows at this speed.
        const most = (0.9 * bite * grip * spec.gripFront * (GRAVITY + down / spec.mass)) / forward;
        const wanted = Math.max(-most, Math.min(most, (forward * steer) / (2 * spec.axle))), fast = fastness(forward);
        const builds = wanted * this.askedYaw >= 0 && Math.abs(wanted) > Math.abs(this.askedYaw);
        this.askedYaw += (wanted - this.askedYaw) * Math.min(1, dt / Math.max(dt, builds ? feel(FEEL.build, fast) * this.turnIn : feel(FEEL.fade, fast)));
        const asked = this.askedYaw;
        const over = yaw - asked, extra = Math.abs(over) - YAW_ROOM;
        if (extra > 0 && (yaw * over > 0)) {
          const hold = -Math.sign(over) * Math.min(YAW_HOLD_MAX, YAW_HOLD * extra) * this.inertia.y;
          tx += ux * hold; ty += uy * hold; tz += uz * hold;
        } else if (over * asked < 0 && grounded > 2 && Math.abs(lateral) < 0.2 * forward) {
          // (Not while sliding, nor on two wheels: help there would be a spin.)
          const help = Math.max(-YAW_HELP_MAX, Math.min(YAW_HELP_MAX, -feel(FEEL.help, fast) * over)) * grip * this.inertia.y;
          tx += ux * help; ty += uy * help; tz += uz * help;
        }
      }
    }
    this.sf.x = rx; this.sf.y = ry; this.sf.z = rz;
    if (Number.isFinite(rx + ry + rz + tx + ty + tz)) {
      body.addForce(this.sf, true);
      this.sf.x = tx; this.sf.y = ty; this.sf.z = tz;
      body.addTorque(this.sf, true);
    }
  }

  /** Ghost: the chassis stops colliding with traffic (paused or just-resumed multiplayer drivers). */
  setGhost(ghost: boolean): void {
    this.ghost = ghost;
    this.setFilter();
  }

  /** Whether friends' cars can touch this one. A ghost they never touch. */
  setBumps(on: boolean): void {
    this.bumps = on;
    this.setFilter();
  }

  private setFilter(): void {
    const solid = this.ghost ? 0 : GROUP.TRAFFIC | (this.bumps ? GROUP.FRIEND : 0);
    this.chassis.setCollisionGroups(groups(GROUP.CAR, GROUP.WORLD | GROUP.RAGDOLL | solid));
  }

  /** Record the new physics state for render interpolation. Call once after each physics step. */
  postPhysics(): void {
    this.copyToPrev();
    this.snapshot();
    const v = this.body.linvel(this.sv), q = this.currRot;
    this.speed = v.x * 2 * (q.x * q.z + q.w * q.y) + v.y * 2 * (q.y * q.z - q.w * q.x) + v.z * (1 - 2 * (q.x * q.x + q.y * q.y));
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
    this.syncWheels();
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
