// Three camera modes: cockpit, close chase and wide chase. Cameras follow the interpolated car pose
// (never the raw physics pose) so the view does not judder between physics steps.
import * as THREE from 'three';

export type CameraMode = 'cockpit' | 'chase' | 'wide';
export const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'wide'];

interface ChaseSetup { distance: number; height: number; lookAhead: number; lookHeight: number; fov: number; stiffness: number }

const CHASE: Record<'chase' | 'wide', ChaseSetup> = {
  chase: { distance: 6.2, height: 2.0, lookAhead: 4, lookHeight: 1.0, fov: 64, stiffness: 9 },
  wide: { distance: 11.5, height: 4.4, lookAhead: 6, lookHeight: 1.0, fov: 68, stiffness: 6 },
};

/** Driver's eye in car-local coordinates (left-hand drive: driver sits on the +X side). */
export const DRIVER_EYE = new THREE.Vector3(0.37, 0.62, -0.12);

export class CameraRig {
  mode: CameraMode = 'chase';
  readonly camera: THREE.PerspectiveCamera;
  /** Cockpit eye in car-local coordinates: the driver's, or a passenger seat's (P3). */
  readonly eye = DRIVER_EYE.clone();
  /** Degrees added to every view's field of view (settings). */
  fovOffset = 0;
  /**
   * Cockpit view only: a head direction the free-look is added to (a spectator follows the watched
   * driver's head). Yaw positive = left, pitch positive = up, radians.
   */
  baseYaw = 0;
  basePitch = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly smoothed = new THREE.Vector3();
  private initialised = false;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpF = new THREE.Vector3();
  private readonly tmpTarget = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly lookQ = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly headSway = new THREE.Vector3();
  private readonly prevVel = new THREE.Vector3();
  private readonly accel = new THREE.Vector3();

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.5, far);
  }

  /** Forget smoothing state (new run), so the chase camera does not sweep across the map. */
  reset(): void {
    this.initialised = false;
    this.headSway.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.lookYaw = this.lookPitch = 0;
  }

  /** Follow a floating-origin shift so the smoothed chase position does not lag across it. */
  shiftZ(dz: number): void {
    this.smoothed.z += dz;
    this.camera.position.z += dz;
  }

  next(): void {
    this.setMode(CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length]);
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.initialised = false;
  }

  /** Free-look angles (yaw positive = left, pitch positive = up), radians. */
  get yaw(): number { return this.lookYaw; }
  get pitch(): number { return this.lookPitch; }

  /** Accumulate free-look; when not looking, ease back to straight ahead. */
  look(dx: number, dy: number, active: boolean, dt: number): void {
    if (active) {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx, -2.6, 2.6);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy, -0.9, 0.6);
    } else {
      const k = 1 - Math.exp(-6 * dt);
      this.lookYaw += (0 - this.lookYaw) * k;
      this.lookPitch += (0 - this.lookPitch) * k;
    }
  }

  /**
   * Place the camera for this frame.
   * pos/rot: interpolated car pose (render coordinates); vel: car velocity; dt: frame time.
   */
  update(pos: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, speed: number, dt: number): void {
    const cam = this.camera;
    if (this.mode === 'cockpit') {
      const pitch = THREE.MathUtils.clamp(this.basePitch + this.lookPitch, -1.4, 1.4);
      this.euler.set(pitch, this.baseYaw + this.lookYaw, 0);
      this.lookQ.setFromEuler(this.euler);
      // Head sway from low-passed acceleration (small, comfort-limited).
      this.accel.copy(vel).sub(this.prevVel).divideScalar(Math.max(dt, 1e-3));
      this.prevVel.copy(vel);
      const k = 1 - Math.exp(-4 * dt);
      this.tmpV.copy(this.accel).multiplyScalar(-0.0035).clampLength(0, 0.05);
      this.headSway.lerp(this.tmpV, k);
      cam.position.copy(this.eye).applyQuaternion(rot).add(pos).add(this.headSway);
      cam.quaternion.copy(rot).multiply(this.tmpQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI)).multiply(this.lookQ);
      cam.fov = 72 + this.fovOffset;
      cam.updateProjectionMatrix();
      return;
    }

    const setup = CHASE[this.mode];
    // Follow behind the car's horizontal heading, rotated by free-look around the car.
    this.tmpF.set(0, 0, 1).applyQuaternion(rot);
    this.tmpF.y = 0;
    if (this.tmpF.lengthSq() < 1e-6) this.tmpF.set(0, 0, 1);
    this.tmpF.normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.lookYaw);
    const desired = this.tmpV.copy(pos)
      .addScaledVector(this.tmpF, -setup.distance)
      .add(this.tmpTarget.set(0, setup.height - this.lookPitch * 3, 0));
    if (!this.initialised) {
      this.smoothed.copy(desired);
      this.initialised = true;
    } else {
      this.smoothed.lerp(desired, 1 - Math.exp(-setup.stiffness * dt));
    }
    cam.position.copy(this.smoothed);
    this.tmpTarget.copy(pos).addScaledVector(this.tmpF, setup.lookAhead);
    this.tmpTarget.y += setup.lookHeight;
    cam.lookAt(this.tmpTarget);
    cam.fov = setup.fov + this.fovOffset + Math.min(12, Math.max(0, speed - 15) * 0.22);
    cam.updateProjectionMatrix();
  }
}
