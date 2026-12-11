// The same benchmark scene built in Rapier and in Jolt, so their step costs can be
// compared on the floor laptop before any car handling is built (plan, P1 first task).
//
// Scene: a long road slab, 8 player vehicles with ray-cast wheels and engine force,
// 30 kinematic traffic boxes moving down 3 lanes, and (in the "ragdolls" scenario)
// 8 ragdolls of 13 bodies / 12 jointed limbs flung forward at highway speed.

export type Scenario = 'base' | 'ragdolls';

export interface BenchScene {
  engine: 'rapier' | 'jolt';
  bodies: number;
  step(): void;
  /** Throw the ragdolls again from their start poses, so they stay active instead of settling. */
  relaunch(): void;
  dispose(): void;
}

const DT = 1 / 60;
const TRAFFIC_COUNT = 30;
const CAR_COUNT = 8;
const RAGDOLL_COUNT = 8;

interface Part { name: string; h: [number, number, number]; p: [number, number, number] }
interface Joint {
  kind: 'ball' | 'hinge';
  a: string;
  b: string;
  anchorA: [number, number, number];
  anchorB: [number, number, number];
  axis?: [number, number, number];
  lo?: number;
  hi?: number;
}

// Ragdoll layout shared by both engines (body-local anchors; bodies start unrotated).
const PARTS: Part[] = [
  { name: 'pelvis', h: [0.16, 0.10, 0.10], p: [0, 1.00, 0] },
  { name: 'chest', h: [0.18, 0.18, 0.10], p: [0, 1.35, 0] },
  { name: 'head', h: [0.10, 0.11, 0.10], p: [0, 1.68, 0] },
  { name: 'uarmL', h: [0.13, 0.05, 0.05], p: [-0.33, 1.45, 0] },
  { name: 'uarmR', h: [0.13, 0.05, 0.05], p: [0.33, 1.45, 0] },
  { name: 'larmL', h: [0.12, 0.04, 0.04], p: [-0.58, 1.45, 0] },
  { name: 'larmR', h: [0.12, 0.04, 0.04], p: [0.58, 1.45, 0] },
  { name: 'thighL', h: [0.07, 0.20, 0.07], p: [-0.10, 0.70, 0] },
  { name: 'thighR', h: [0.07, 0.20, 0.07], p: [0.10, 0.70, 0] },
  { name: 'shinL', h: [0.06, 0.20, 0.06], p: [-0.10, 0.30, 0] },
  { name: 'shinR', h: [0.06, 0.20, 0.06], p: [0.10, 0.30, 0] },
  { name: 'footL', h: [0.05, 0.04, 0.11], p: [-0.10, 0.05, 0.05] },
  { name: 'footR', h: [0.05, 0.04, 0.11], p: [0.10, 0.05, 0.05] },
];

const JOINTS: Joint[] = [
  { kind: 'ball', a: 'pelvis', b: 'chest', anchorA: [0, 0.10, 0], anchorB: [0, -0.18, 0] },
  { kind: 'ball', a: 'chest', b: 'head', anchorA: [0, 0.18, 0], anchorB: [0, -0.12, 0] },
  { kind: 'ball', a: 'chest', b: 'uarmL', anchorA: [-0.18, 0.10, 0], anchorB: [0.13, 0, 0] },
  { kind: 'ball', a: 'chest', b: 'uarmR', anchorA: [0.18, 0.10, 0], anchorB: [-0.13, 0, 0] },
  { kind: 'hinge', a: 'uarmL', b: 'larmL', anchorA: [-0.13, 0, 0], anchorB: [0.12, 0, 0], axis: [0, 1, 0], lo: 0, hi: 2.4 },
  { kind: 'hinge', a: 'uarmR', b: 'larmR', anchorA: [0.13, 0, 0], anchorB: [-0.12, 0, 0], axis: [0, 1, 0], lo: -2.4, hi: 0 },
  { kind: 'ball', a: 'pelvis', b: 'thighL', anchorA: [-0.10, -0.10, 0], anchorB: [0, 0.20, 0] },
  { kind: 'ball', a: 'pelvis', b: 'thighR', anchorA: [0.10, -0.10, 0], anchorB: [0, 0.20, 0] },
  { kind: 'hinge', a: 'thighL', b: 'shinL', anchorA: [0, -0.20, 0], anchorB: [0, 0.20, 0], axis: [1, 0, 0], lo: -2.4, hi: 0 },
  { kind: 'hinge', a: 'thighR', b: 'shinR', anchorA: [0, -0.20, 0], anchorB: [0, 0.20, 0], axis: [1, 0, 0], lo: -2.4, hi: 0 },
  { kind: 'hinge', a: 'shinL', b: 'footL', anchorA: [0, -0.20, 0], anchorB: [0, 0.04, -0.05], axis: [1, 0, 0], lo: -0.6, hi: 0.6 },
  { kind: 'hinge', a: 'shinR', b: 'footR', anchorA: [0, -0.20, 0], anchorB: [0, 0.04, -0.05], axis: [1, 0, 0], lo: -0.6, hi: 0.6 },
];

function trafficStart(i: number): { x: number; z: number; speed: number } {
  const lane = i % 3;
  return { x: -4 + lane * 4, z: -1900 + Math.floor(i / 3) * 25, speed: 22 + (i % 5) };
}

function ragdollLaunch(i: number): { o: [number, number, number]; v: [number, number, number] } {
  return { o: [-14 + i * 4, 1.5, -1980], v: [(i % 3 - 1) * 4, 5 + (i % 4), 30] };
}

// ---------------------------------------------------------------- Rapier

export async function buildRapier(scenario: Scenario): Promise<BenchScene> {
  const RAPIER = (await import('@dimforge/rapier3d-compat')).default;
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;

  const G_WORLD = 0x0001, G_CAR = 0x0002, G_TRAFFIC = 0x0004, G_RAGDOLL = 0x0008;
  const groups = (member: number, filter: number) => (member << 16) | filter;

  world.createCollider(
    RAPIER.ColliderDesc.cuboid(30, 0.5, 3000).setTranslation(0, -0.5, 0).setCollisionGroups(groups(G_WORLD, 0xffff)),
  );

  const cars: { vc: InstanceType<typeof RAPIER.DynamicRayCastVehicleController> }[] = [];
  for (let i = 0; i < CAR_COUNT; i++) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(-14 + i * 4, 1.2, -2000));
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.9, 0.4, 2.1).setDensity(160).setCollisionGroups(groups(G_CAR, 0xffff)),
      body,
    );
    const vc = world.createVehicleController(body);
    vc.indexUpAxis = 1;
    vc.setIndexForwardAxis = 2;
    for (const [x, z] of [[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]]) {
      vc.addWheel({ x, y: 0, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.35, 0.35);
    }
    for (let w = 0; w < 4; w++) {
      vc.setWheelSuspensionStiffness(w, 30);
      vc.setWheelFrictionSlip(w, 1.5);
      vc.setWheelMaxSuspensionForce(w, 20000);
    }
    cars.push({ vc });
  }

  const traffic: { body: InstanceType<typeof RAPIER.RigidBody>; x: number; z: number; speed: number }[] = [];
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const { x, z, speed } = trafficStart(i);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 0.8, z));
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.9, 0.75, 2.2).setCollisionGroups(groups(G_TRAFFIC, G_CAR | G_RAGDOLL)),
      body,
    );
    traffic.push({ body, x, z, speed });
  }

  const ragdollParts: { body: InstanceType<typeof RAPIER.RigidBody>; start: [number, number, number]; v: [number, number, number] }[] = [];
  if (scenario === 'ragdolls') {
    const AngX = 3, AngY = 4, AngZ = 5; // JointAxis values (raw API, see research-physics.md §1.1)
    for (let r = 0; r < RAGDOLL_COUNT; r++) {
      const { o, v } = ragdollLaunch(r);
      const parts = new Map<string, InstanceType<typeof RAPIER.RigidBody>>();
      for (const p of PARTS) {
        const b = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic().setTranslation(o[0] + p.p[0], o[1] + p.p[1], o[2] + p.p[2])
            .setLinvel(v[0], v[1], v[2]).setAngularDamping(0.5),
        );
        ragdollParts.push({ body: b, start: [o[0] + p.p[0], o[1] + p.p[1], o[2] + p.p[2]], v });
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(...p.h).setDensity(1000)
            .setCollisionGroups(groups(G_RAGDOLL, G_WORLD | G_CAR | G_TRAFFIC)),
          b,
        );
        parts.set(p.name, b);
      }
      for (const j of JOINTS) {
        const a1 = { x: j.anchorA[0], y: j.anchorA[1], z: j.anchorA[2] };
        const a2 = { x: j.anchorB[0], y: j.anchorB[1], z: j.anchorB[2] };
        if (j.kind === 'ball') {
          const joint = world.createImpulseJoint(RAPIER.JointData.spherical(a1, a2), parts.get(j.a)!, parts.get(j.b)!, true);
          for (const axis of [AngX, AngY, AngZ]) world.impulseJoints.raw.jointSetLimits(joint.handle, axis, -0.6, 0.6);
        } else {
          const ax = j.axis!;
          const jd = RAPIER.JointData.revolute(a1, a2, { x: ax[0], y: ax[1], z: ax[2] });
          jd.limitsEnabled = true;
          jd.limits = [j.lo!, j.hi!];
          world.createImpulseJoint(jd, parts.get(j.a)!, parts.get(j.b)!, true);
        }
      }
    }
  }

  let t = 0;
  return {
    engine: 'rapier',
    bodies: world.bodies.len(),
    step() {
      for (const c of cars) {
        c.vc.setWheelEngineForce(2, 3000);
        c.vc.setWheelEngineForce(3, 3000);
        const steer = 0.02 * Math.sin(t);
        c.vc.setWheelSteering(0, steer);
        c.vc.setWheelSteering(1, steer);
        c.vc.updateVehicle(DT);
      }
      for (const tr of traffic) {
        tr.z += tr.speed * DT;
        tr.body.setNextKinematicTranslation({ x: tr.x, y: 0.8, z: tr.z });
      }
      world.step();
      t += DT;
    },
    relaunch() {
      for (const p of ragdollParts) {
        p.body.setTranslation({ x: p.start[0], y: p.start[1], z: p.start[2] }, true);
        p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        p.body.setLinvel({ x: p.v[0], y: p.v[1], z: p.v[2] }, true);
        p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    },
    dispose() {
      world.free();
    },
  };
}

// ---------------------------------------------------------------- Jolt

export async function buildJolt(scenario: Scenario): Promise<BenchScene> {
  const initJolt = (await import('jolt-physics/wasm-compat')).default;
  // The Jolt bindings are large; this benchmark uses them untyped to stay short.
  const J: any = await initJolt();

  const L_STATIC = 0, L_CAR = 1, L_TRAFFIC = 2, L_RAGDOLL = 3, NUM_LAYERS = 4;
  const pairs = new J.ObjectLayerPairFilterTable(NUM_LAYERS);
  pairs.EnableCollision(L_STATIC, L_CAR);
  pairs.EnableCollision(L_STATIC, L_RAGDOLL);
  pairs.EnableCollision(L_CAR, L_CAR);
  pairs.EnableCollision(L_CAR, L_TRAFFIC);
  pairs.EnableCollision(L_CAR, L_RAGDOLL);
  pairs.EnableCollision(L_TRAFFIC, L_RAGDOLL);
  const bpInterface = new J.BroadPhaseLayerInterfaceTable(NUM_LAYERS, 2);
  bpInterface.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
  for (const l of [L_CAR, L_TRAFFIC, L_RAGDOLL]) bpInterface.MapObjectToBroadPhaseLayer(l, new J.BroadPhaseLayer(1));
  const settings = new J.JoltSettings();
  settings.mObjectLayerPairFilter = pairs;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpInterface, 2, pairs, NUM_LAYERS);
  const jolt = new J.JoltInterface(settings);
  J.destroy(settings);
  const system = jolt.GetPhysicsSystem();
  const bi = system.GetBodyInterface();
  const identity = J.Quat.prototype.sIdentity();

  let bodies = 0;
  const addBox = (h: [number, number, number], pos: [number, number, number], motion: number, layer: number,
    vel?: [number, number, number]) => {
    const convex = Math.min(0.05, Math.min(...h) * 0.5);
    const shape = new J.BoxShape(new J.Vec3(h[0], h[1], h[2]), convex, null);
    const bcs = new J.BodyCreationSettings(shape, new J.RVec3(pos[0], pos[1], pos[2]), identity, motion, layer);
    if (vel) bcs.mLinearVelocity = new J.Vec3(vel[0], vel[1], vel[2]);
    bcs.mAngularDamping = 0.5;
    const body = bi.CreateBody(bcs);
    J.destroy(bcs);
    bi.AddBody(body.GetID(), J.EActivation_Activate);
    bodies++;
    return body;
  };

  addBox([30, 0.5, 3000], [0, -0.5, 0], J.EMotionType_Static, L_STATIC);

  const controllers: any[] = [];
  for (let i = 0; i < CAR_COUNT; i++) {
    const shapeSettings = new J.OffsetCenterOfMassShapeSettings(new J.Vec3(0, -0.4, 0),
      new J.BoxShapeSettings(new J.Vec3(0.9, 0.4, 2.1), 0.05, null));
    const shape = shapeSettings.Create().Get();
    const bcs = new J.BodyCreationSettings(shape, new J.RVec3(-14 + i * 4, 1.2, -2000), identity, J.EMotionType_Dynamic, L_CAR);
    bcs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
    bcs.mMassPropertiesOverride.mMass = 1000;
    const carBody = bi.CreateBody(bcs);
    J.destroy(bcs);
    bi.AddBody(carBody.GetID(), J.EActivation_Activate);
    bodies++;

    const vehicle = new J.VehicleConstraintSettings();
    vehicle.mWheels.clear();
    for (const [x, z, front] of [[-0.8, 1.4, 1], [0.8, 1.4, 1], [-0.8, -1.4, 0], [0.8, -1.4, 0]]) {
      const w = new J.WheelSettingsWV();
      w.mPosition = new J.Vec3(x, 0, z);
      w.mMaxSteerAngle = front ? 0.5 : 0;
      w.mMaxHandBrakeTorque = front ? 0 : 4000;
      w.mRadius = 0.35;
      w.mWidth = 0.2;
      w.mSuspensionMinLength = 0.1;
      w.mSuspensionMaxLength = 0.45;
      vehicle.mWheels.push_back(w);
    }
    const cs = new J.WheeledVehicleControllerSettings();
    cs.mEngine.mMaxTorque = 500;
    cs.mDifferentials.clear();
    const rear = new J.VehicleDifferentialSettings();
    rear.mLeftWheel = 2;
    rear.mRightWheel = 3;
    cs.mDifferentials.push_back(rear);
    vehicle.mController = cs;
    const constraint = new J.VehicleConstraint(carBody, vehicle);
    constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterRay(L_CAR, new J.Vec3(0, 1, 0), 1.0));
    system.AddConstraint(constraint);
    system.AddStepListener(new J.VehicleConstraintStepListener(constraint));
    controllers.push(J.castObject(constraint.GetController(), J.WheeledVehicleController));
  }

  const traffic: { id: any; x: number; z: number; speed: number }[] = [];
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    const { x, z, speed } = trafficStart(i);
    const body = addBox([0.9, 0.75, 2.2], [x, 0.8, z], J.EMotionType_Kinematic, L_TRAFFIC);
    traffic.push({ id: body.GetID(), x, z, speed });
  }

  const ragdollParts: { id: any; start: [number, number, number]; v: [number, number, number] }[] = [];
  if (scenario === 'ragdolls') {
    for (let r = 0; r < RAGDOLL_COUNT; r++) {
      const { o, v } = ragdollLaunch(r);
      const parts = new Map<string, any>();
      const centers = new Map<string, [number, number, number]>();
      for (const p of PARTS) {
        const c: [number, number, number] = [o[0] + p.p[0], o[1] + p.p[1], o[2] + p.p[2]];
        centers.set(p.name, c);
        const body = addBox(p.h, c, J.EMotionType_Dynamic, L_RAGDOLL, v);
        parts.set(p.name, body);
        ragdollParts.push({ id: body.GetID(), start: c, v });
      }
      for (const j of JOINTS) {
        const ca = centers.get(j.a)!;
        const wp = new J.RVec3(ca[0] + j.anchorA[0], ca[1] + j.anchorA[1], ca[2] + j.anchorA[2]);
        let s: any;
        if (j.kind === 'ball') {
          s = new J.SwingTwistConstraintSettings();
          s.mPosition1 = wp;
          s.mPosition2 = wp;
          s.mTwistAxis1 = new J.Vec3(0, 1, 0);
          s.mTwistAxis2 = new J.Vec3(0, 1, 0);
          s.mPlaneAxis1 = new J.Vec3(1, 0, 0);
          s.mPlaneAxis2 = new J.Vec3(1, 0, 0);
          s.mNormalHalfConeAngle = 0.6;
          s.mPlaneHalfConeAngle = 0.6;
          s.mTwistMinAngle = -0.6;
          s.mTwistMaxAngle = 0.6;
        } else {
          const ax = j.axis!;
          const normal = ax[0] !== 0 ? [0, 1, 0] : [1, 0, 0];
          s = new J.HingeConstraintSettings();
          s.mPoint1 = wp;
          s.mPoint2 = wp;
          s.mHingeAxis1 = new J.Vec3(ax[0], ax[1], ax[2]);
          s.mHingeAxis2 = new J.Vec3(ax[0], ax[1], ax[2]);
          s.mNormalAxis1 = new J.Vec3(normal[0], normal[1], normal[2]);
          s.mNormalAxis2 = new J.Vec3(normal[0], normal[1], normal[2]);
          s.mLimitsMin = j.lo!;
          s.mLimitsMax = j.hi!;
        }
        system.AddConstraint(s.Create(parts.get(j.a), parts.get(j.b)));
      }
    }
  }

  const pos = new J.RVec3(0, 0, 0);
  let t = 0;
  return {
    engine: 'jolt',
    bodies,
    step() {
      const steer = 0.02 * Math.sin(t) / 0.5; // same wheel angle as Rapier (max steer 0.5 rad)
      for (const c of controllers) c.SetDriverInput(1, steer, 0, 0);
      for (const tr of traffic) {
        tr.z += tr.speed * DT;
        pos.Set(tr.x, 0.8, tr.z);
        bi.MoveKinematic(tr.id, pos, identity, DT);
      }
      jolt.Step(DT, 1);
      t += DT;
    },
    relaunch() {
      const p = new J.RVec3(0, 0, 0);
      const v = new J.Vec3(0, 0, 0);
      const zero = new J.Vec3(0, 0, 0);
      for (const r of ragdollParts) {
        p.Set(r.start[0], r.start[1], r.start[2]);
        v.Set(r.v[0], r.v[1], r.v[2]);
        bi.SetPositionAndRotation(r.id, p, identity, J.EActivation_Activate);
        bi.SetLinearVelocity(r.id, v);
        bi.SetAngularVelocity(r.id, zero);
      }
      J.destroy(p);
      J.destroy(v);
      J.destroy(zero);
    },
    dispose() {
      J.destroy(jolt);
    },
  };
}
