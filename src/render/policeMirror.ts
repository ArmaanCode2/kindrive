// On Low the mirrors of the cabin are painted pictures without cars (mirror.ts). A police car behind must be seen all the same: its
// lamps are put on the glass as two spots of light, where a real mirror would show them. One draw, and only while there is one.
import * as THREE from 'three';
import { DOOR_MIRROR, MIRROR_SIZE } from './cabinKit';

/** The camera a real mirror picture is drawn with (mirror.ts): its place in the car, and half its height and width at 1 m. */
const EYE = { x: 0, y: 0.72, z: 0.15 }, TALL = Math.tan((16 * Math.PI) / 180), WIDE = (TALL * 256) / 72;
const SPOTS = 32;

export class MirrorLamps {
  private mesh: THREE.InstancedMesh | null = null;
  private readonly m = new THREE.Matrix4(); private readonly p = new THREE.Vector3(); private readonly q = new THREE.Quaternion(); private readonly s = new THREE.Vector3(); private readonly back = new THREE.Quaternion();

  /** Made before it is needed, so that the first police car behind us does not hold up the picture. */
  ready(renderer: THREE.WebGLRenderer, cabin: THREE.Scene, camera: THREE.Camera, parent: THREE.Object3D): void {
    const mesh = (this.mesh ??= this.make(parent)); mesh.count = 1; mesh.visible = true;
    renderer.compile(cabin, camera);
    mesh.count = 0; mesh.visible = false;
  }

  private make(parent: THREE.Object3D): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateY(Math.PI), new THREE.ShaderMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: 'varying vec2 vAt; varying vec3 vTint; void main() { vAt = uv * 2.0 - 1.0; vTint = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'varying vec2 vAt; varying vec3 vTint; void main() { float k = max( 1.0 - length( vAt ), 0.0 ); gl_FragColor = vec4( vTint * ( 0.35 * k * k + 1.5 * smoothstep( 0.55, 0.9, k ) ), 1.0 ); }',
    }), SPOTS);
    mesh.setColorAt(0, new THREE.Color(0)); mesh.frustumCulled = false; mesh.renderOrder = 4; parent.add(mesh);
    return mesh;
  }

  /** `bars`: where each light bar is and its light now (x y z, r g b), `far`: how far each is (infinite: none), `own`: that of the car we sit in at `pos` and `rot`. */
  show(mirrors: readonly THREE.Mesh[] | null, bars: Float32Array, far: Float32Array, own: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
    let n = 0;
    if (mirrors) {
      this.back.copy(rot).invert();
      for (let i = 0; i < far.length; i++) {
        if (i === own || !(far[i] < 260)) continue;
        const o = i * 6, p = this.p.set(bars[o], bars[o + 1], bars[o + 2]).sub(pos).applyQuaternion(this.back), deep = EYE.z - p.z;
        if (deep < 2) continue;
        const u = (p.x - EYE.x) / (deep * WIDE), v = (p.y - EYE.y) / (deep * TALL), half = 0.5 / (deep * WIDE);
        // Red on its left, which is on the right as it comes toward us from behind: as in any mirror.
        for (const side of SIDES) {
          const power = side > 0 ? bars[o + 3] * 0.5 : bars[o + 5] * 0.4; if (power < 0.1) continue;
          for (let k = 0; k < mirrors.length && n < SPOTS; k++) n = this.put(n, mirrors[k], k, u + side * half * 0.6, v, power, side, deep);
        }
      }
    }
    if (n > 0 || this.mesh) {
      const mesh = (this.mesh ??= this.make(mirrors![0].parent!));
      mesh.count = n; mesh.visible = n > 0;
      if (n > 0) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** One spot on one of the mirrors: the inner one shows all of the picture, those on the doors their side of it (cockpit.ts). */
  private put(n: number, mirror: THREE.Mesh, k: number, u: number, v: number, power: number, side: number, deep: number): number {
    const door = k === 0 ? 0 : k === 1 ? 1 : -1, x = door === 0 ? u : (u / 2 - door * 0.27) / 0.2, y = door === 0 ? v : ((v / 2 + 0.5 - 0.12) / 0.8) * 2 - 1;
    if (Math.abs(x) > 0.97 || Math.abs(y) > 0.95) return n;
    const mesh = (this.mesh ??= this.make(mirror.parent!)), size = door === 0 ? MIRROR_SIZE : DOOR_MIRROR, wide = Math.min(0.05, 0.02 + 0.25 / deep);
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, door === 0 ? 0 : -door * DOOR_MIRROR.turn);
    this.p.set((x * size.width) / 2, (y * size.height) / 2, -0.0015).applyQuaternion(this.q).add(mirror.position);
    mesh.setMatrixAt(n, this.m.compose(this.p, this.q, this.s.set(wide, wide, 1)));
    const c = mesh.instanceColor!.array as Float32Array, o = n * 3;
    if (side > 0) { c[o] = power; c[o + 1] = power * 0.06; c[o + 2] = power * 0.05; } else { c[o] = power * 0.1; c[o + 1] = power * 0.25; c[o + 2] = power; }
    return n + 1;
  }
}
const SIDES = [1, -1] as const;
