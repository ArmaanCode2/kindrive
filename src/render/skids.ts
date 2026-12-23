// Rubber on the road (P7): dark strips behind sliding tyres. One mesh of a fixed number of quads, used round and round:
// the oldest mark goes when a new one needs its place. Marks lie in world coordinates (relative to where the last
// clear() was), so the floating origin only moves the mesh.
import * as THREE from 'three';

export const MAX_MARKS = 900;
/** Beyond this from where the numbers count, metres, everything is moved: far out they get too coarse for 2 cm. */
const FAR = 3000;
/** A wheel's strip gets a new piece after this many metres, and is broken off when it jumps further than MAX_PIECE. */
const PIECE = 0.45;
const MAX_PIECE = 4;
const HALF_WIDTH = 0.12;

const VERTEX = /* glsl */`
attribute float dark;
uniform float fogNear, fogFar;
varying float vDark, vAcross;
void main() {
	vAcross = gl_VertexID % 2 == 0 ? 1.0 : -1.0;
	vec4 mv = modelViewMatrix * vec4( position, 1.0 );
	vDark = dark * ( 1.0 - smoothstep( fogNear, fogFar, -mv.z ) );
	gl_Position = projectionMatrix * mv;
}`;
/** Soft at both edges, lighter between them, where a tyre presses less. */
const FRAGMENT = 'varying float vDark, vAcross; void main() { float e = abs( vAcross ); gl_FragColor = vec4( vec3( 0.012 ), vDark * smoothstep( 1.0, 0.7, e ) * ( 0.7 + 0.3 * smoothstep( 0.0, 0.6, e ) ) ); }';

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(MAX_MARKS * 4 * 3), 3);
  private readonly dark = new THREE.BufferAttribute(new Float32Array(MAX_MARKS * 4), 1);
  private readonly uniforms = { fogNear: { value: 1 }, fogFar: { value: 100 } };
  private next = 0;
  private used = 0;
  private baseZ = 0;
  /** Per track (a wheel of a car): the last point (world), the last edge, how dark it was, and whether it is open. */
  private readonly tracks: Float32Array;
  private readonly open: Uint8Array;

  constructor(scene: THREE.Scene, trackCount: number) {
    this.tracks = new Float32Array(trackCount * 10);
    this.open = new Uint8Array(trackCount);
    const g = new THREE.BufferGeometry(), index = new Uint16Array(MAX_MARKS * 6);
    for (let i = 0; i < MAX_MARKS; i++) index.set([0, 2, 1, 1, 2, 3].map((k) => i * 4 + k), i * 6);
    g.setAttribute('position', this.position);
    g.setAttribute('dark', this.dark);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.dark.setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.userData.warm = true;
    scene.add(this.mesh);
  }

  /** Forget everything (a new run); marks are kept close to `baseZ` in numbers. */
  clear(baseZ: number): void {
    this.baseZ = Math.round(baseZ);
    this.next = this.used = 0;
    this.open.fill(0);
    (this.dark.array as Float32Array).fill(0);
    this.dark.needsUpdate = true;
    this.mesh.visible = false;
  }

  /** Wheel `track` touches the road at (x, y, world z) and slides by `dark` 0..1 (0: it rolls, the strip ends). */
  mark(track: number, x: number, y: number, z: number, dark: number): void {
    if (dark <= 0.02) { this.open[track] = 0; return; }
    if (Math.abs(z - this.baseZ) > FAR) this.moveBase(Math.round(z));
    const t = this.tracks, o = track * 10, lz = z - this.baseZ;
    if (!this.open[track]) {
      this.open[track] = 1;
      t[o] = x; t[o + 1] = y; t[o + 2] = lz; t[o + 9] = 0; // starts invisible; its edge is known with the next point
      t[o + 3] = Number.NaN;
      return;
    }
    const dx = x - t[o], dz = lz - t[o + 2], d = Math.hypot(dx, dz);
    if (d < PIECE) return;
    if (d > MAX_PIECE) { this.open[track] = 0; return; }
    const nx = (dz / d) * HALF_WIDTH, nz = (-dx / d) * HALF_WIDTH;
    if (Number.isNaN(t[o + 3])) { t[o + 3] = t[o] + nx; t[o + 4] = t[o + 1]; t[o + 5] = t[o + 2] + nz; t[o + 6] = t[o] - nx; t[o + 7] = t[o + 1]; t[o + 8] = t[o + 2] - nz; }
    const i = this.next, p = this.position.array as Float32Array, a = this.dark.array as Float32Array, v = i * 12;
    this.next = (i + 1) % MAX_MARKS;
    this.used = Math.max(this.used, i + 1);
    for (let k = 0; k < 6; k++) p[v + k] = t[o + 3 + k];
    p[v + 6] = x + nx; p[v + 7] = y; p[v + 8] = lz + nz; p[v + 9] = x - nx; p[v + 10] = y; p[v + 11] = lz - nz;
    a[i * 4] = a[i * 4 + 1] = t[o + 9]; a[i * 4 + 2] = a[i * 4 + 3] = dark;
    for (let k = 0; k < 6; k++) t[o + 3 + k] = p[v + 6 + k];
    t[o] = x; t[o + 1] = y; t[o + 2] = lz; t[o + 9] = dark;
    this.position.addUpdateRange(v, 12); this.position.needsUpdate = true;
    this.dark.addUpdateRange(i * 4, 4); this.dark.needsUpdate = true;
  }

  /** Count from another place; every mark stays where it is. */
  private moveBase(z: number): void {
    const by = this.baseZ - z, p = this.position.array as Float32Array, t = this.tracks;
    this.baseZ = z;
    for (let i = 2; i < p.length; i += 3) p[i] += by;
    for (let i = 0; i < t.length; i += 10) { t[i + 2] += by; t[i + 5] += by; t[i + 8] += by; }
    this.position.clearUpdateRanges();
    this.position.addUpdateRange(0, p.length);
    this.position.needsUpdate = true;
  }

  update(originZ: number, fog: THREE.Fog): void {
    this.mesh.visible = this.used > 0;
    this.mesh.geometry.setDrawRange(0, this.used * 6);
    this.mesh.position.z = this.baseZ - originZ;
    this.uniforms.fogNear.value = fog.near;
    this.uniforms.fogFar.value = fog.far;
  }

  /** Pieces on the road now. */
  get count(): number {
    return this.used;
  }
}
