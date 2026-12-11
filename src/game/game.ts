// The game loop: input -> Simulation.step() at a fixed 60 Hz -> interpolation -> world streaming ->
// cameras -> render. Also owns the quality tier (applied live), the start-up benchmark, the resolution
// governor and the F3 performance overlay. All physics lives in Simulation, which never imports three.js.
import * as THREE from 'three';
import { FixedStepper } from '../core/fixedStep';
import { FramePacer } from '../core/framePacer';
import { smoothSteer } from '../input/steering';
import { InputManager } from '../input/input';
import { PHYSICS_DT } from '../physics/physics';
import { CameraRig } from '../render/cameras';
import { Cockpit } from '../render/cockpit';
import { Governor, percentile } from '../render/governor';
import { GpuTimer } from '../render/gpuTimer';
import { RearMirror } from '../render/mirror';
import { PlayerCarView } from '../render/playerCarView';
import { TIERS, type Tier, type TierName } from '../render/quality';
import { createRoadTexture } from '../render/roadTexture';
import { applyTierToScene, createScene, DECOR_LAYER, followWithSun, type RenderContext } from '../render/scene';
import { carsInRange, MODELS, type TrafficCar } from '../traffic/conveyor';
import { TrafficRenderer } from '../traffic/trafficRenderer';
import { Hud } from '../ui/hud';
import { PerfOverlay } from '../ui/perfOverlay';
import type { DriveControls } from '../vehicle/playerCar';
import { ChunkManager } from '../world/chunks';
import { BODY_ORIGIN_HEIGHT, Simulation, START_Z } from './simulation';

/** Frame cap: 120/144 Hz laptop panels would otherwise double the GPU load. */
const MAX_FPS = 60;
const HINT = 'W/S drive · A/D steer · Space handbrake · C camera · R restart · hold right mouse to look · F3 stats · F4 quality';

export type TierSource = 'auto' | 'manual';

interface Benchmark { until: number; switchAt: number; works: number[]; resolve: (p90: number) => void }

export class Game {
  readonly sim: Simulation;
  readonly ctx: RenderContext;
  readonly chunks: ChunkManager;
  readonly carView: PlayerCarView;
  readonly rig: CameraRig;
  readonly input: InputManager;
  readonly hud: Hud;
  readonly stepper = new FixedStepper(PHYSICS_DT, 3);
  readonly trafficView: TrafficRenderer;
  readonly mirror: RearMirror;
  readonly cockpit: Cockpit;
  readonly governor: Governor;
  readonly gpuTimer: GpuTimer;
  readonly perf: PerfOverlay;
  tier: Tier;
  tierSource: TierSource = 'auto';
  /** Called when the player cycles the quality override with F4. */
  onTierOverride: (choice: TierName | 'auto') => void = () => {};

  private readonly roadTexture: THREE.Texture;
  private readonly controls: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private steerTarget = 0;
  private lastFrame = 0;
  private readonly pacer = new FramePacer(MAX_FPS);
  private benchmark: Benchmark | null = null;
  private viewport = { width: 1, height: 1 };
  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly vel = new THREE.Vector3();
  private readonly trafficCars: TrafficCar[] = [];
  private readonly tPos = new THREE.Vector3();
  private readonly tRot = new THREE.Quaternion();
  private readonly tPt = { x: 0, y: 0, z: 0 };
  private readonly tTan = { x: 0, z: 0 };
  private readonly boxOffset = new THREE.Vector3();
  // Rolling performance samples (one second's worth), read by the overlay.
  private readonly intervals: number[] = [];
  private readonly cpuTimes: number[] = [];
  private readonly physicsTimes: number[] = [];
  private readonly perfStats = { fps: 0, intervalP90: 0, cpuP90: 0, physicsMedian: 0, physicsP99: 0 };
  private perfWindowStart = 0;
  private frameCalls = 0;
  private frameTris = 0;

  constructor(readonly renderer: THREE.WebGLRenderer, seed: number, tierName: TierName, readonly gpuName: string) {
    this.tier = TIERS[tierName];
    this.sim = new Simulation(seed);
    this.ctx = createScene(renderer, this.tier);
    renderer.info.autoReset = false; // count draw calls across all passes (shadow, mirror, world, cockpit)
    const shadows = this.tier.shadowMapSize > 0;
    this.roadTexture = createRoadTexture(this.tier.anisotropy);
    const roadMat = new THREE.MeshLambertMaterial({ map: this.roadTexture });
    const decorMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.chunks = new ChunkManager(this.sim.road, this.sim.physics, this.ctx.scene, roadMat, decorMat, shadows);
    this.chunks.setAhead(this.tier.drawDistance);

    this.carView = new PlayerCarView(new THREE.MeshLambertMaterial({ vertexColors: true }), shadows);
    this.ctx.scene.add(this.carView.root);
    this.trafficView = new TrafficRenderer(
      this.ctx.scene, new THREE.MeshLambertMaterial({ vertexColors: true }), TIERS.high.maxTraffic, shadows,
    );

    this.rig = new CameraRig(1, this.tier.drawDistance + 60);
    this.rig.camera.layers.enable(DECOR_LAYER);
    this.mirror = new RearMirror(this.tier);
    this.cockpit = new Cockpit(this.tier.anisotropy, this.mirror.texture);
    this.cockpit.setAmbient(new THREE.Color(0.93, 0.95, 1.0));

    this.gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
    this.governor = new Governor(this.tier, this.gpuTimer.available);
    this.input = new InputManager(renderer.domElement);
    this.hud = new Hud(document.getElementById('hud')!);
    this.hud.hint(HINT);
    this.perf = new PerfOverlay(document.getElementById('overlay')!);
    this.chunks.update(this.sim.worldZ());
  }

  // Shortcuts kept for debugging from the console and browser checks.
  get car() { return this.sim.car; }
  get traffic() { return this.sim.traffic; }
  get physics() { return this.sim.physics; }
  worldZ(): number { return this.sim.worldZ(); }

  resize(width: number, height: number): void {
    this.viewport = { width, height };
    const ratio = Math.min(window.devicePixelRatio || 1, this.tier.maxPixelRatio) * this.governor.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.rig.camera.aspect = width / height;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Switch quality tier live: fog, draw distance, shadows, texture filtering, mirror, resolution. */
  applyTier(name: TierName, source: TierSource): void {
    const shadowsBefore = this.tier.shadowMapSize > 0;
    this.tier = TIERS[name];
    this.tierSource = source;
    const shadows = this.tier.shadowMapSize > 0;
    applyTierToScene(this.ctx, this.tier);
    this.chunks.setAhead(this.tier.drawDistance);
    this.chunks.update(this.sim.worldZ());
    this.chunks.setShadows(shadows);
    this.carView.setShadows(shadows);
    this.trafficView.setShadows(shadows);
    this.roadTexture.anisotropy = this.tier.anisotropy;
    this.roadTexture.needsUpdate = true;
    this.rig.camera.far = this.tier.drawDistance + 60;
    this.mirror.setTier(this.tier);
    this.cockpit.setMirrorTexture(this.mirror.texture);
    this.governor.setTier(this.tier);
    if (shadowsBefore !== shadows) {
      // Shadow receiving is compiled into shaders; recompile once.
      this.ctx.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
      });
    }
    this.resize(this.viewport.width, this.viewport.height);
  }

  /**
   * Render the real scene for `seconds` (half chase view, half cockpit) with the car idle, and resolve
   * with the p90 frame work in ms. Input is ignored meanwhile.
   */
  runBenchmark(seconds: number): Promise<number> {
    return new Promise((resolve) => {
      const now = performance.now();
      this.benchmark = { until: now + seconds * 1000, switchAt: now + seconds * 500, works: [], resolve };
      this.rig.mode = 'chase';
    });
  }

  /** Start a new run: new traffic seed, car back at the start, clock at zero. */
  restartRun(): void {
    this.sim.restart();
    this.chunks.rebase();
    this.chunks.update(this.sim.worldZ());
    this.stepper.reset();
  }

  /** One animation-frame callback. `now` is the rAF timestamp in ms. */
  frame(now: number): void {
    if (!this.pacer.shouldRender(now)) return;
    const intervalMs = this.lastFrame ? now - this.lastFrame : 1000 / 60;
    const frameSeconds = this.lastFrame ? intervalMs / 1000 : 0;
    this.lastFrame = now;
    const cpuStart = performance.now();
    this.renderer.info.reset();

    const inp = this.input.poll();
    const benchmarking = this.benchmark !== null;
    if (!benchmarking) {
      if (inp.restart) this.restartRun();
      if (inp.cameraNext) this.rig.next();
      if (inp.togglePerf) this.perf.toggle();
      if (inp.cycleTier) this.cycleTierOverride();
      this.steerTarget = inp.steer;
      this.controls.throttle = inp.throttle;
      this.controls.brake = inp.brake;
      this.controls.handbrake = inp.handbrake;
    } else {
      this.controls.throttle = this.controls.brake = 0;
      this.steerTarget = 0;
      if (now > this.benchmark!.switchAt && this.rig.mode !== 'cockpit') this.rig.mode = 'cockpit';
    }

    const sim = this.sim;
    const plan = this.stepper.advance(frameSeconds);
    for (let i = 0; i < plan.steps; i++) {
      this.controls.steer = inp.analog && !benchmarking
        ? this.steerTarget
        : smoothSteer(this.controls.steer, this.steerTarget, PHYSICS_DT, sim.car.speed);
      sim.step(this.controls);
      this.physicsTimes.push(sim.lastStepMs);
    }
    const shift = sim.rebaseIfNeeded();
    if (shift !== 0) {
      this.rig.shiftZ(-shift);
      this.chunks.rebase();
    }

    // Interpolate the car between the last two physics states.
    const car = sim.car;
    const a = plan.alpha;
    const p0 = car.prevPos, p1 = car.currPos;
    this.pos.set(p0.x + (p1.x - p0.x) * a, p0.y + (p1.y - p0.y) * a, p0.z + (p1.z - p0.z) * a);
    this.qa.set(car.prevRot.x, car.prevRot.y, car.prevRot.z, car.prevRot.w);
    this.qb.set(car.currRot.x, car.currRot.y, car.currRot.z, car.currRot.w);
    this.rot.slerpQuaternions(this.qa, this.qb, a);
    const v = car.body.linvel();
    this.vel.set(v.x, v.y, v.z);

    this.chunks.update(sim.worldZ());
    this.carView.update(this.pos, this.rot, car);
    this.carView.setVisible(this.rig.mode !== 'cockpit');
    this.rig.look(inp.lookX, inp.lookY, inp.looking && !benchmarking, frameSeconds);
    this.rig.update(this.pos, this.rot, this.vel, car.speed, frameSeconds);
    this.ctx.sky.position.copy(this.rig.camera.position);
    followWithSun(this.ctx, this.pos);
    this.drawTraffic(sim.runTime - PHYSICS_DT + a * PHYSICS_DT, a);

    const distanceKm = (sim.worldZ() - START_Z) / 1000;
    this.gpuTimer.begin();
    if (this.rig.mode === 'cockpit') {
      // Mirror first (render target), then the world, then the interior in its own depth range.
      this.mirror.update(this.renderer, this.ctx.scene, this.pos, this.rot);
      this.cockpit.update(this.pos, this.rot, this.rig.camera, { steer: this.controls.steer, speedKmh: car.speed * 3.6, distanceKm, now });
      this.renderer.render(this.ctx.scene, this.rig.camera);
      this.renderer.autoClear = false;
      this.cockpit.render(this.renderer);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.ctx.scene, this.rig.camera);
    }
    this.gpuTimer.end();
    this.frameCalls = this.renderer.info.render.calls;
    this.frameTris = this.renderer.info.render.triangles;
    this.hud.update(now, car.speed, this.rig.mode, distanceKm);

    const cpuMs = performance.now() - cpuStart;
    const workMs = Math.max(cpuMs, this.gpuTimer.lastMs);
    this.trackPerformance(now, intervalMs, cpuMs);
    if (this.benchmark) {
      this.benchmark.works.push(workMs);
      if (now >= this.benchmark.until) {
        const b = this.benchmark;
        this.benchmark = null;
        this.rig.mode = 'chase';
        b.resolve(percentile(b.works.slice(10), 0.9)); // skip the first frames (shader compiles)
      }
      return;
    }
    if (this.governor.sample(now, intervalMs, workMs)) this.resize(this.viewport.width, this.viewport.height);
    if (this.governor.suggestLowerTier && this.tierSource === 'auto' && this.tier.name !== 'low') {
      this.applyTier(this.tier.name === 'high' ? 'mid' : 'low', 'auto');
    }
    this.hud.hint(this.governor.energySaverHint
      ? 'The browser is limiting the frame rate (Energy Saver or battery saver). Plug in or turn it off for smoother play.'
      : HINT);
  }

  /** Values for browser checks and the overlay. */
  stats(): { drawCalls: number; triangles: number; fps: number; intervalP90: number; cpuP90: number; physicsMedian: number; physicsP99: number } {
    return { drawCalls: this.frameCalls, triangles: this.frameTris, ...this.perfStats };
  }

  private cycleTierOverride(): void {
    const order: (TierName | 'auto')[] = ['auto', 'low', 'mid', 'high'];
    const current: TierName | 'auto' = this.tierSource === 'auto' ? 'auto' : this.tier.name;
    this.onTierOverride(order[(order.indexOf(current) + 1) % order.length]);
  }

  private trackPerformance(now: number, intervalMs: number, cpuMs: number): void {
    this.intervals.push(intervalMs);
    this.cpuTimes.push(cpuMs);
    if (!this.perfWindowStart) this.perfWindowStart = now;
    if (now - this.perfWindowStart >= 1000) {
      const s = this.perfStats;
      s.fps = (this.intervals.length * 1000) / (now - this.perfWindowStart);
      s.intervalP90 = percentile(this.intervals, 0.9);
      s.cpuP90 = percentile(this.cpuTimes, 0.9);
      s.physicsMedian = percentile(this.physicsTimes, 0.5);
      s.physicsP99 = percentile(this.physicsTimes, 0.99);
      this.intervals.length = this.cpuTimes.length = this.physicsTimes.length = 0;
      this.perfWindowStart = now;
    }
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.perf.update(now, {
      ...this.perfStats,
      gpuMs: this.gpuTimer.lastMs,
      drawCalls: this.frameCalls,
      triangles: this.frameTris,
      textures: this.renderer.info.memory.textures,
      geometries: this.renderer.info.memory.geometries,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : -1,
      renderScale: this.governor.scale,
      pixelRatio: this.renderer.getPixelRatio(),
      tier: this.tier.name,
      tierSource: this.tierSource,
      traffic: this.trafficView.drawn(),
      bodies: this.sim.traffic.activeCount(),
      gpuName: this.gpuName,
    });
  }

  /**
   * Draw scheduled traffic at the interpolated render time (so it lines up with the interpolated car),
   * and hit cars from their interpolated physics poses.
   */
  private drawTraffic(tRender: number, alpha: number): void {
    const sim = this.sim;
    const view = this.trafficView;
    view.begin();
    const camWorldZ = this.rig.camera.position.z + sim.physics.originZ;
    const n = carsInRange(sim.trafficSeed, Math.max(0, tRender), camWorldZ - 80, camWorldZ + this.tier.drawDistance, this.trafficCars);
    const cam = this.rig.camera.position;
    let drawn = 0;
    for (let i = 0; i < n && drawn < this.tier.maxTraffic; i++) {
      const car = this.trafficCars[i];
      if (sim.traffic.isDetached(car.id)) continue;
      sim.road.pointAt(car.z, car.offset, this.tPt);
      sim.road.tangent(car.z, this.tTan);
      const yaw = Math.atan2(this.tTan.x, this.tTan.z) + (car.velocity < 0 ? Math.PI : 0);
      this.tPos.set(this.tPt.x, this.tPt.y, sim.physics.localZ(this.tPt.z));
      this.tRot.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
      view.add(car.model, car.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam));
      drawn++;
    }
    for (const e of sim.traffic.entries.values()) {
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
    // Player car blob shadow (shown only when shadow maps are off).
    this.tPos.copy(this.pos).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(this.rot));
    view.addBlob(this.tPos, this.rot, 4.4, 1.8);
    view.end();
  }
}
