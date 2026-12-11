// The game loop: input -> fixed 60 Hz physics -> interpolation -> world streaming -> cameras -> render.
import * as THREE from 'three';
import { FixedStepper } from '../core/fixedStep';
import { hashInts } from '../core/prng';
import { carsInRange, MODELS, type TrafficCar } from '../traffic/conveyor';
import { TrafficPhysics } from '../traffic/trafficPhysics';
import { TrafficRenderer } from '../traffic/trafficRenderer';
import { smoothSteer } from '../input/steering';
import { InputManager } from '../input/input';
import { PHYSICS_DT, PhysicsWorld } from '../physics/physics';
import { CameraRig } from '../render/cameras';
import { Cockpit } from '../render/cockpit';
import { RearMirror } from '../render/mirror';
import { PlayerCarView, BODY_ORIGIN_HEIGHT } from '../render/playerCarView';
import { TIERS, type Tier } from '../render/quality';
import { createRoadTexture } from '../render/roadTexture';
import { createScene, DECOR_LAYER, followWithSun, type RenderContext } from '../render/scene';
import { Hud } from '../ui/hud';
import { PlayerCar, type DriveControls } from '../vehicle/playerCar';
import { ChunkManager } from '../world/chunks';
import { Road, ROAD } from '../world/road';

/** Rebase the floating origin whenever the car is this far from it. */
const REBASE_DISTANCE = 1000;
const START_Z = 20;
const START_LANE = 1;

export class Game {
  readonly physics = new PhysicsWorld();
  readonly road: Road;
  readonly ctx: RenderContext;
  readonly chunks: ChunkManager;
  readonly car: PlayerCar;
  readonly carView: PlayerCarView;
  readonly rig: CameraRig;
  readonly input: InputManager;
  readonly hud: Hud;
  readonly stepper = new FixedStepper(PHYSICS_DT, 3);
  readonly traffic: TrafficPhysics;
  readonly trafficView: TrafficRenderer;
  readonly mirror: RearMirror;
  readonly cockpit: Cockpit;
  tier: Tier;
  /** Seconds since the run started (the clock shared traffic is evaluated on). */
  runTime = 0;
  private runCount = 0;
  private trafficSeed: number;
  private readonly trafficCars: TrafficCar[] = [];
  private readonly tPos = new THREE.Vector3();
  private readonly tRot = new THREE.Quaternion();
  private readonly tPt = { x: 0, y: 0, z: 0 };
  private readonly tTan = { x: 0, z: 0 };
  private readonly boxOffset = new THREE.Vector3();

  private readonly controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private steerTarget = 0;
  private lastFrame = 0;
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly vel = new THREE.Vector3();
  /** Physics step times (ms) since the last read, for the performance overlay. */
  readonly physicsTimes: number[] = [];

  constructor(readonly renderer: THREE.WebGLRenderer, seed: number, tierName: keyof typeof TIERS = 'mid') {
    this.tier = TIERS[tierName];
    this.road = new Road(seed);
    this.ctx = createScene(renderer, this.tier);
    const shadows = this.tier.shadowMapSize > 0;
    const roadMat = new THREE.MeshLambertMaterial({ map: createRoadTexture(this.tier.anisotropy) });
    const decorMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.chunks = new ChunkManager(this.road, this.physics, this.ctx.scene, roadMat, decorMat, shadows);
    this.chunks.setAhead(this.tier.drawDistance);

    const { pos, rot } = this.startPose();
    this.car = new PlayerCar(this.physics, pos, rot);
    this.carView = new PlayerCarView(new THREE.MeshLambertMaterial({ vertexColors: true }), shadows);
    this.ctx.scene.add(this.carView.root);

    this.traffic = new TrafficPhysics(this.physics, this.road);
    this.trafficView = new TrafficRenderer(
      this.ctx.scene, new THREE.MeshLambertMaterial({ vertexColors: true }), this.tier.maxTraffic, shadows,
    );
    this.trafficSeed = hashInts(seed, 0);

    this.rig = new CameraRig(1, this.tier.drawDistance + 60);
    this.rig.camera.layers.enable(DECOR_LAYER);
    this.mirror = new RearMirror(this.tier.mirrorEveryNFrames);
    this.cockpit = new Cockpit(this.tier.anisotropy, this.mirror.texture);
    this.cockpit.setAmbient(new THREE.Color(0.93, 0.95, 1.0));
    this.input = new InputManager(renderer.domElement);
    this.hud = new Hud(document.getElementById('hud')!);
    this.chunks.update(this.worldZ());
  }

  /** Car's world z (physics z plus the floating origin). */
  worldZ(): number {
    return this.car.currPos.z + this.physics.originZ;
  }

  resize(width: number, height: number, renderScale: number): void {
    const ratio = Math.min(window.devicePixelRatio || 1, this.tier.maxPixelRatio) * renderScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.rig.camera.aspect = width / height;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Start a new run: new traffic seed, car back at the start, clock at zero. */
  restartRun(): void {
    this.traffic.clear();
    this.physics.originZ = 0;
    const { pos, rot } = this.startPose();
    this.car.resetTo(pos, rot);
    this.chunks.rebase();
    this.chunks.update(this.worldZ());
    this.stepper.reset();
    this.runTime = 0;
    this.runCount++;
    this.trafficSeed = hashInts(this.road.seed, this.runCount);
  }

  /** One rendered frame. `now` is the rAF timestamp in ms. */
  frame(now: number): void {
    const frameSeconds = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;

    const inp = this.input.poll();
    if (inp.restart) this.restartRun();
    if (inp.cameraNext) this.rig.next();
    this.steerTarget = inp.steer;
    this.controls.throttle = inp.throttle;
    this.controls.brake = inp.brake;
    this.controls.handbrake = inp.handbrake;

    const plan = this.stepper.advance(frameSeconds);
    for (let i = 0; i < plan.steps; i++) {
      this.controls.steer = inp.analog
        ? this.steerTarget
        : smoothSteer(this.controls.steer, this.steerTarget, PHYSICS_DT, this.car.speed);
      const t0 = performance.now();
      const p = this.car.body.translation();
      this.traffic.preStep(this.trafficSeed, this.runTime + PHYSICS_DT, PHYSICS_DT, this.worldZ(), p, this.car.body.linvel(), 2.2);
      this.car.prePhysics(this.controls, PHYSICS_DT);
      this.physics.step();
      this.car.postPhysics();
      this.traffic.postStep(this.car.chassis);
      this.runTime += PHYSICS_DT;
      this.physicsTimes.push(performance.now() - t0);
    }
    this.maybeRebase();

    // Interpolate the car between the last two physics states.
    const a = plan.alpha;
    const p0 = this.car.prevPos, p1 = this.car.currPos;
    this.pos.set(p0.x + (p1.x - p0.x) * a, p0.y + (p1.y - p0.y) * a, p0.z + (p1.z - p0.z) * a);
    this.qa.set(this.car.prevRot.x, this.car.prevRot.y, this.car.prevRot.z, this.car.prevRot.w);
    this.qb.set(this.car.currRot.x, this.car.currRot.y, this.car.currRot.z, this.car.currRot.w);
    this.rot.slerpQuaternions(this.qa, this.qb, a);
    const v = this.car.body.linvel();
    this.vel.set(v.x, v.y, v.z);

    this.chunks.update(this.worldZ());
    this.carView.update(this.pos, this.rot, this.car);
    this.carView.setVisible(this.rig.mode !== 'cockpit');
    this.rig.look(inp.lookX, inp.lookY, inp.looking, frameSeconds);
    this.rig.update(this.pos, this.rot, this.vel, this.car.speed, frameSeconds);
    this.ctx.sky.position.copy(this.rig.camera.position);
    followWithSun(this.ctx, this.pos);
    this.drawTraffic(this.runTime - PHYSICS_DT + a * PHYSICS_DT, a);

    const distanceKm = (this.worldZ() - START_Z) / 1000;
    if (this.rig.mode === 'cockpit') {
      // Mirror first (render target), then the world, then the interior in its own depth range.
      this.mirror.update(this.renderer, this.ctx.scene, this.pos, this.rot);
      this.cockpit.update(this.pos, this.rot, this.rig.camera, { steer: this.controls.steer, speedKmh: this.car.speed * 3.6, distanceKm, now });
      this.renderer.render(this.ctx.scene, this.rig.camera);
      this.renderer.autoClear = false;
      this.cockpit.render(this.renderer);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.ctx.scene, this.rig.camera);
    }
    this.hud.update(now, this.car.speed, this.rig.mode, distanceKm);
  }

  /**
   * Draw scheduled traffic at the interpolated render time (so it lines up with the interpolated car),
   * and hit cars from their physics poses.
   */
  private drawTraffic(tRender: number, alpha: number): void {
    const view = this.trafficView;
    view.begin();
    const camWorldZ = this.rig.camera.position.z + this.physics.originZ;
    const n = carsInRange(this.trafficSeed, Math.max(0, tRender), camWorldZ - 80, camWorldZ + this.tier.drawDistance, this.trafficCars);
    const cam = this.rig.camera.position;
    let drawn = 0;
    for (let i = 0; i < n && drawn < this.tier.maxTraffic; i++) {
      const car = this.trafficCars[i];
      if (this.traffic.isDetached(car.id)) continue;
      this.road.pointAt(car.z, car.offset, this.tPt);
      this.road.tangent(car.z, this.tTan);
      const yaw = Math.atan2(this.tTan.x, this.tTan.z) + (car.velocity < 0 ? Math.PI : 0);
      this.tPos.set(this.tPt.x, this.tPt.y, this.physics.localZ(this.tPt.z));
      this.tRot.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
      view.add(car.model, car.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam));
      drawn++;
    }
    for (const e of this.traffic.entries.values()) {
      if (e.mode !== 'hit') continue;
      const spec = MODELS[e.model];
      this.qa.set(e.prev.qx, e.prev.qy, e.prev.qz, e.prev.qw);
      this.qb.set(e.curr.qx, e.curr.qy, e.curr.qz, e.curr.qw);
      this.tRot.slerpQuaternions(this.qa, this.qb, alpha);
      // The physics box is centred above the road; the model's origin is at road level.
      this.boxOffset.set(0, -(spec.height / 2 + 0.08), 0).applyQuaternion(this.tRot);
      this.tPos.set(
        e.prev.x + (e.curr.x - e.prev.x) * alpha,
        e.prev.y + (e.curr.y - e.prev.y) * alpha,
        e.prev.z + (e.curr.z - e.prev.z) * alpha,
      ).add(this.boxOffset);
      view.add(e.model, e.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam));
    }
    // Player car blob shadow (Low tier only; ignored when shadow maps are on).
    this.tPos.copy(this.pos).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(this.rot));
    view.addBlob(this.tPos, this.rot, 4.4, 1.8);
    view.end();
  }

  private maybeRebase(): void {
    if (Math.abs(this.car.currPos.z) < REBASE_DISTANCE) return;
    const shift = Math.trunc(this.car.currPos.z / REBASE_DISTANCE) * REBASE_DISTANCE;
    this.physics.originZ += shift;
    this.car.shiftZ(-shift);
    this.rig.shiftZ(-shift);
    this.traffic.shiftZ(-shift);
    this.chunks.rebase();
  }

  private startPose(): { pos: { x: number; y: number; z: number }; rot: { x: number; y: number; z: number; w: number } } {
    const p = this.road.pointAt(START_Z, ROAD.laneOffset(START_LANE, -1));
    const t = this.road.tangent(START_Z);
    const yaw = Math.atan2(t.x, t.z);
    return {
      pos: { x: p.x, y: p.y + BODY_ORIGIN_HEIGHT + 0.15, z: this.physics.localZ(p.z) },
      rot: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    };
  }
}
