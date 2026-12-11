// The game loop: input -> Simulation.step() at a fixed 60 Hz -> interpolation of the simulation's
// snapshot -> world streaming -> cameras -> render. Also owns the quality tier (applied live), the
// start-up benchmark, the resolution governor and the F3 performance overlay. The renderer reads only
// `sim.snapshot` (plain numbers); all physics lives in Simulation, which never imports three.js.
//
// Modes: 'menu' (the start menu is up; the car idles while traffic flows behind it), 'solo' (R restarts
// at once) and 'multi', where a MultiplayerSession (multiplayer.ts) runs the shared run around the
// physics steps and the other players' cars are drawn from its remote poses, with no physics bodies.
import * as THREE from 'three';
import { FixedStepper } from '../core/fixedStep';
import { FramePacer } from '../core/framePacer';
import { InputManager } from '../input/input';
import { MAX_PLAYERS } from '../net/protocol';
import { PHYSICS_DT } from '../physics/physics';
import { CameraRig } from '../render/cameras';
import { Cockpit } from '../render/cockpit';
import { Governor, percentile } from '../render/governor';
import { GpuTimer } from '../render/gpuTimer';
import { RearMirror } from '../render/mirror';
import { slotColor } from '../render/playerColors';
import { PlayerCarView } from '../render/playerCarView';
import { pixelRatioFor, TIERS, type Tier, type TierName } from '../render/quality';
import { createRoadTexture } from '../render/roadTexture';
import { applyTierToScene, createScene, DECOR_LAYER, followWithSun, type RenderContext } from '../render/scene';
import { carsInRange, DENSEST_SKIP, MODELS, setTrafficDensityOverride, type TrafficCar } from '../traffic/conveyor';
import { laneQuaternion } from '../traffic/lanePose';
import { TrafficRenderer } from '../traffic/trafficRenderer';
import { Hud } from '../ui/hud';
import { PerfOverlay } from '../ui/perfOverlay';
import { RunHud } from '../ui/runHud';
import { ChunkManager } from '../world/chunks';
import { countdownLabel } from './carState';
import type { MultiplayerSession, RunHost } from './multiplayer';
import { BODY_ORIGIN_HEIGHT, MAX_STEPS_PER_FRAME, Simulation, START_Z, type SimInput } from './simulation';

const HINT = 'W/S drive · A/D steer · Space handbrake · C camera · R restart · hold right mouse to look · F3 stats · F4 quality';
const MULTI_HINT = 'W/S drive · A/D steer · Space handbrake · C camera · R vote to restart · hold right mouse to look · F3 stats';
/** Faded other-player cars: stale connection or ghost. */
const FADED_OPACITY = 0.35;
const ENERGY_HINT = 'The browser is limiting the frame rate (Energy Saver or battery saver). Plug in or turn it off for smoother play.';
/** Traffic drawn behind the camera: enough for the live mirror on Mid/High, minimal otherwise. */
const BEHIND_WITH_MIRROR = 200;
const BEHIND_WITHOUT_MIRROR = 80;

export type TierSource = 'auto' | 'manual';
export type GameMode = 'menu' | 'solo' | 'multi';

interface Benchmark { until: number; switchAt: number; works: number[]; resolve: (p90: number) => void }

export class Game {
  readonly sim: Simulation;
  readonly ctx: RenderContext;
  readonly chunks: ChunkManager;
  readonly carView: PlayerCarView;
  readonly rig: CameraRig;
  readonly input: InputManager;
  readonly hud: Hud;
  /** Catch-up of up to MAX_STEPS_PER_FRAME steps keeps the shared run clock without snaps down to 12 fps. */
  readonly stepper = new FixedStepper(PHYSICS_DT, MAX_STEPS_PER_FRAME);
  readonly trafficView: TrafficRenderer;
  readonly mirror: RearMirror;
  readonly cockpit: Cockpit;
  readonly governor: Governor;
  readonly gpuTimer: GpuTimer;
  readonly perf: PerfOverlay;
  tier: Tier;
  tierSource: TierSource = 'auto';
  /** Debug: pin the internal render height (e.g. 720 for the P1 exit check); disables the governor. */
  fixedInternalHeight: number | null = null;
  /** Debug: densest traffic everywhere (?traffic=dense). */
  denseTraffic = false;
  /** Called when the player cycles the quality override with F4. */
  onTierOverride: (choice: TierName | 'auto') => void = () => {};
  readonly runHud: RunHud;
  /** What a MultiplayerSession drives: the simulation plus the renderer's resets of a new run. */
  readonly runHost: RunHost;
  private modeName: GameMode = 'menu';
  private session: MultiplayerSession | null = null;
  /** Other players' cars by slot, created the first time a slot is seen. */
  private readonly remoteViews: (PlayerCarView | null)[] = [];
  private readonly carMaterial: THREE.Material;
  private readonly fadedMaterial: THREE.Material;
  private readonly rPos = new THREE.Vector3();
  private readonly rRot = new THREE.Quaternion();

  private readonly roadTexture: THREE.Texture;
  private readonly simInput: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: false };
  private lastFrame = 0;
  private readonly pacer: FramePacer;
  private benchmark: Benchmark | null = null;
  private viewport = { width: 1, height: 1 };
  private hintText = '';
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
    this.pacer = new FramePacer(this.tier.targetFps);
    this.sim = new Simulation(seed);
    this.ctx = createScene(renderer, this.tier);
    renderer.info.autoReset = false; // count draw calls across all passes (shadow, mirror, world, cockpit)
    const shadows = this.tier.shadowMapSize > 0;
    this.roadTexture = createRoadTexture(this.tier.anisotropy);
    const roadMat = new THREE.MeshLambertMaterial({ map: this.roadTexture });
    const decorMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.chunks = new ChunkManager(this.sim.road, this.sim.physics, this.ctx.scene, roadMat, decorMat, shadows);
    this.chunks.setAhead(this.tier.drawDistance);

    this.carMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.fadedMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: FADED_OPACITY, depthWrite: false,
    });
    this.carView = new PlayerCarView(this.carMaterial, shadows, slotColor(0), this.fadedMaterial);
    this.ctx.scene.add(this.carView.root);
    for (let i = 0; i < MAX_PLAYERS; i++) this.remoteViews.push(null);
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
    this.setHint(HINT);
    this.perf = new PerfOverlay(document.getElementById('overlay')!);
    this.runHud = new RunHud(document.getElementById('run')!);
    this.chunks.update(this.sim.worldZ());
    const sim = this.sim;
    this.runHost = {
      snapshot: sim.snapshot,
      startRun: (seed, slot) => this.startRun(seed, slot),
      setClockFrozen: (frozen) => sim.setClockFrozen(frozen),
      syncRunTime: (seconds) => sim.syncRunTime(seconds),
      setPaused: (paused, pausedForSeconds) => sim.setPaused(paused, pausedForSeconds),
    };
  }

  get mode(): GameMode { return this.modeName; }

  /** Solo drive: a fresh run from the first slot; R restarts at once. */
  startSolo(): void {
    this.leaveSession();
    this.modeName = 'solo';
    this.restartRun();
  }

  /** Back to the start menu: the car idles at the start while traffic flows. */
  showMenu(): void {
    this.leaveSession();
    this.modeName = 'menu';
    this.restartRun();
  }

  /** Hand the run to a multiplayer session (it calls back through `runHost`). */
  enterMultiplayer(session: MultiplayerSession): void {
    this.leaveSession();
    this.modeName = 'multi';
    this.session = session;
    // Shared traffic must match every other player's: no debug density override in a room.
    if (!this.benchmark) setTrafficDensityOverride(null);
  }

  /** Start a shared run on a spawn slot (multiplayer): like restartRun, with the room's seed. */
  startRun(seed: number, slot: number): void {
    this.sim.restartRun(seed, slot);
    this.carView.setBodyColor(slotColor(slot));
    this.afterRestart();
  }

  private leaveSession(): void {
    if (!this.session) return;
    this.session = null;
    for (const v of this.remoteViews) v?.setVisible(false);
    this.sim.setClockFrozen(false);
    this.sim.setPaused(false);
    this.runHud.render(null);
    if (this.denseTraffic && !this.benchmark) setTrafficDensityOverride(DENSEST_SKIP);
  }

  // Shortcuts kept for debugging from the console and browser checks.
  get car() { return this.sim.car; }
  get traffic() { return this.sim.traffic; }
  get physics() { return this.sim.physics; }
  worldZ(): number { return this.sim.worldZ(); }

  resize(width: number, height: number): void {
    this.viewport = { width, height };
    const dpr = window.devicePixelRatio || 1;
    const ratio = this.fixedInternalHeight
      ? Math.min(dpr, this.fixedInternalHeight / Math.max(1, height))
      : pixelRatioFor(height, dpr, this.tier, this.governor.scale);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.rig.camera.aspect = width / height;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Switch quality tier live: fog, draw distance, shadows, texture filtering, mirror, resolution, pacing. */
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
    for (const v of this.remoteViews) v?.setShadows(shadows);
    this.trafficView.setShadows(shadows);
    this.roadTexture.anisotropy = this.tier.anisotropy;
    this.roadTexture.needsUpdate = true;
    this.rig.camera.far = this.tier.drawDistance + 60;
    this.mirror.setTier(this.tier);
    this.cockpit.setMirrorTexture(this.mirror.texture);
    this.governor.setTier(this.tier);
    this.pacer.setMaxFps(this.tier.targetFps);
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
   * Render the real scene for `seconds` with the car idle (half chase view, half cockpit) and the
   * densest traffic, then restart the run. Resolves with the p90 frame work in ms. Input is ignored.
   */
  runBenchmark(seconds: number): Promise<number> {
    return new Promise((resolve) => {
      const now = performance.now();
      setTrafficDensityOverride(DENSEST_SKIP);
      this.benchmark = { until: now + seconds * 1000, switchAt: now + seconds * 500, works: [], resolve };
      this.rig.mode = 'chase';
    });
  }

  /** Solo: start a new run: new traffic seed, car back at the start, clock at zero. */
  restartRun(): void {
    this.sim.restart();
    this.carView.setBodyColor(slotColor(0));
    this.afterRestart();
  }

  /** The renderer's side of a new run: world chunks, physics stepper and camera smoothing. */
  private afterRestart(): void {
    this.chunks.rebase();
    this.chunks.update(this.sim.worldZ());
    this.stepper.reset();
    this.rig.reset();
  }

  /** One animation-frame callback. `now` is the rAF timestamp in ms. */
  frame(now: number): void {
    if (!this.pacer.shouldRender(now)) return;
    const intervalMs = this.lastFrame ? now - this.lastFrame : 1000 / this.tier.targetFps;
    const frameSeconds = this.lastFrame ? intervalMs / 1000 : 0;
    this.lastFrame = now;
    const cpuStart = performance.now();
    this.renderer.info.reset();

    const inp = this.input.poll();
    const benchmarking = this.benchmark !== null;
    const session = this.session;
    const si = this.simInput;
    if (!benchmarking) {
      if (inp.restart) {
        if (this.modeName === 'solo') this.restartRun();
        else if (session) session.toggleRestart();
      }
      if (inp.cameraNext) this.rig.next();
      if (inp.togglePerf) this.perf.toggle();
      if (inp.cycleTier) this.cycleTierOverride();
    } else if (now > this.benchmark!.switchAt && this.rig.mode !== 'cockpit') {
      this.rig.mode = 'cockpit';
    }
    // Controls reach the car in solo, and in multiplayer while we have a car in the run.
    if (!benchmarking && (this.modeName === 'solo' || (session !== null && session.driving))) {
      si.throttle = inp.throttle;
      si.brake = inp.brake;
      si.steer = inp.steer;
      si.handbrake = inp.handbrake;
      si.analog = inp.analog;
    } else {
      si.throttle = si.brake = si.steer = 0;
      si.handbrake = si.analog = false;
    }

    const sim = this.sim;
    if (session) session.beforeSteps(!benchmarking);
    const plan = this.stepper.advance(frameSeconds);
    for (let i = 0; i < plan.steps; i++) {
      sim.step(si);
      this.physicsTimes.push(sim.lastStepMs);
    }
    if (plan.steps === 0) sim.maintain();
    const shift = sim.takeShift();
    if (shift !== 0) {
      this.rig.shiftZ(-shift);
      this.chunks.rebase();
    }
    // Render time: between the last two physics states, like the car (traffic and remote cars use it).
    const tRender = sim.snapshot.runTime - PHYSICS_DT + plan.alpha * PHYSICS_DT;
    if (session) {
      session.afterSteps(tRender);
      this.runHud.setCountdown(session.driving ? countdownLabel(session.runMs()) : '');
    }

    // Interpolate the car between the last two physics states (from the snapshot only).
    const snap = sim.snapshot;
    const a = plan.alpha;
    const p0 = snap.carPrev, p1 = snap.carCurr;
    this.pos.set(p0.x + (p1.x - p0.x) * a, p0.y + (p1.y - p0.y) * a, p0.z + (p1.z - p0.z) * a);
    this.qa.set(p0.qx, p0.qy, p0.qz, p0.qw);
    this.qb.set(p1.qx, p1.qy, p1.qz, p1.qw);
    this.rot.slerpQuaternions(this.qa, this.qb, a);
    this.vel.set(snap.velocity.x, snap.velocity.y, snap.velocity.z);
    const worldZ = p1.z + snap.originZ;

    this.chunks.update(worldZ);
    this.carView.update(this.pos, this.rot, snap.wheels);
    this.carView.setVisible(this.rig.mode !== 'cockpit');
    // Own car drawn as a ghost while it is one in a run (paused, or just resumed); not while parked in a lobby.
    this.carView.setFaded(snap.ghost && session !== null && session.driving);
    this.updateRemoteCars(frameSeconds);
    this.rig.look(inp.lookX, inp.lookY, inp.looking && !benchmarking, frameSeconds);
    this.rig.update(this.pos, this.rot, this.vel, snap.speed, frameSeconds);
    this.ctx.sky.position.copy(this.rig.camera.position);
    followWithSun(this.ctx, this.pos);
    this.drawTraffic(tRender, a);

    const distanceKm = (worldZ - START_Z) / 1000;
    this.gpuTimer.begin();
    if (this.rig.mode === 'cockpit') {
      // Mirror first (render target), then the world, then the interior in its own depth range.
      this.mirror.update(this.renderer, this.ctx.scene, this.pos, this.rot);
      this.cockpit.update(this.pos, this.rot, this.rig.camera, { steer: snap.steer, speedKmh: snap.speed * 3.6, distanceKm, now });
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
    this.hud.update(now, snap.speed, this.rig.mode, distanceKm);

    const cpuMs = performance.now() - cpuStart;
    const workMs = Math.max(cpuMs, this.gpuTimer.lastMs);
    this.trackPerformance(now, intervalMs, cpuMs);
    if (this.benchmark) {
      this.benchmark.works.push(workMs);
      if (now >= this.benchmark.until) {
        const b = this.benchmark;
        this.benchmark = null;
        setTrafficDensityOverride(this.denseTraffic && this.modeName !== 'multi' ? DENSEST_SKIP : null);
        // In a room the session applies the run itself (it waits for the benchmark to finish).
        if (this.modeName !== 'multi') this.restartRun();
        this.rig.mode = 'chase';
        b.resolve(percentile(b.works.slice(10), 0.9)); // skip the first frames (shader compiles)
      }
      return;
    }
    if (this.fixedInternalHeight === null && this.governor.sample(now, intervalMs, workMs)) {
      this.resize(this.viewport.width, this.viewport.height);
    }
    if (this.governor.suggestLowerTier && this.tierSource === 'auto' && this.tier.name !== 'low') {
      this.applyTier(this.tier.name === 'high' ? 'mid' : 'low', 'auto');
    }
    this.setHint(this.governor.energySaverHint ? ENERGY_HINT : this.modeName === 'multi' ? MULTI_HINT : HINT);
  }

  /** Other players' cars from the session's remote poses (world z -> render z). No physics bodies. */
  private updateRemoteCars(dt: number): void {
    const session = this.session;
    const originZ = this.sim.snapshot.originZ;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      let view = this.remoteViews[slot];
      const r = session ? session.remotes[slot] : null;
      if (!r || !r.visible) {
        if (view) view.setVisible(false);
        continue;
      }
      if (!view) {
        view = new PlayerCarView(this.carMaterial, this.tier.shadowMapSize > 0, slotColor(slot), this.fadedMaterial);
        this.remoteViews[slot] = view;
        this.ctx.scene.add(view.root);
      }
      const p = r.pose;
      this.rPos.set(p.px, p.py, p.pz - originZ);
      this.rRot.set(p.qx, p.qy, p.qz, p.qw).normalize();
      // Forward speed along the car's +Z axis, for the wheels.
      const q = this.rRot;
      const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      view.updateRemote(this.rPos, this.rRot, p.steer, p.vx * fx + p.vy * fy + p.vz * fz, dt);
      view.setFaded(r.faded);
      view.setVisible(true);
    }
  }

  /** Values for browser checks and the overlay. */
  stats(): { drawCalls: number; triangles: number; fps: number; intervalP90: number; cpuP90: number; physicsMedian: number; physicsP99: number } {
    return { drawCalls: this.frameCalls, triangles: this.frameTris, ...this.perfStats };
  }

  /** The HUD hint is DOM text: write it only when it changes. */
  private setHint(text: string): void {
    if (text === this.hintText) return;
    this.hintText = text;
    this.hud.hint(text);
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
    if (!this.perf.visible) return;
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
   * and wrecks from their interpolated physics poses, all from the simulation snapshot.
   */
  private drawTraffic(tRender: number, alpha: number): void {
    const snap = this.sim.snapshot;
    const road = this.sim.road;
    const view = this.trafficView;
    view.begin();
    const camWorldZ = this.rig.camera.position.z + snap.originZ;
    const behind = this.mirror.live && this.rig.mode === 'cockpit' ? BEHIND_WITH_MIRROR : BEHIND_WITHOUT_MIRROR;
    const n = carsInRange(this.sim.trafficSeed, Math.max(0, tRender), camWorldZ - behind, camWorldZ + this.tier.drawDistance, this.trafficCars);
    const cam = this.rig.camera.position;
    let drawn = 0;
    for (let i = 0; i < n && drawn < this.tier.maxTraffic; i++) {
      const car = this.trafficCars[i];
      if (snap.removedIds.has(car.id)) continue;
      road.pointAt(car.z, car.offset, this.tPt);
      road.tangent(car.z, this.tTan);
      this.tPos.set(this.tPt.x, this.tPt.y, this.tPt.z - snap.originZ);
      laneQuaternion(this.tTan.x, this.tTan.z, road.elevationSlope(car.z), car.velocity < 0, this.tRot);
      view.add(car.model, car.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam));
      drawn++;
    }
    for (let i = 0; i < snap.wreckCount; i++) {
      const w = snap.wrecks[i];
      const spec = MODELS[w.model];
      this.qa.set(w.prev.qx, w.prev.qy, w.prev.qz, w.prev.qw);
      this.qb.set(w.curr.qx, w.curr.qy, w.curr.qz, w.curr.qw);
      this.tRot.slerpQuaternions(this.qa, this.qb, alpha);
      // The physics box is centred above the road; the model's origin is at road level.
      this.boxOffset.set(0, -(spec.height / 2 + 0.08), 0).applyQuaternion(this.tRot);
      this.tPos.set(
        w.prev.x + (w.curr.x - w.prev.x) * alpha,
        w.prev.y + (w.curr.y - w.prev.y) * alpha,
        w.prev.z + (w.curr.z - w.prev.z) * alpha,
      ).add(this.boxOffset);
      view.add(w.model, w.colorIndex, this.tPos, this.tRot, this.tPos.distanceTo(cam));
    }
    // Player car blob shadow (shown only when shadow maps are off).
    this.tPos.copy(this.pos).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(this.rot));
    view.addBlob(this.tPos, this.rot, 4.4, 1.8);
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      const r = this.remoteViews[slot];
      if (!r || !r.root.visible) continue;
      const q = r.root.quaternion;
      this.tPos.copy(r.root.position).add(this.boxOffset.set(0, -BODY_ORIGIN_HEIGHT, 0).applyQuaternion(q));
      view.addBlob(this.tPos, q, 4.4, 1.8);
    }
    view.end();
  }
}
