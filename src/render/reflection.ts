// The mirrored picture for wet roads (P7): the scene seen from below the road, drawn small. Mid mirrors the sky and
// the lights (a handful of draws), High also cars, lamp posts and trees. The road is bent and the mirror is flat: it is
// laid along the road under the camera, which is exact near by, where a reflection is looked at.
import * as THREE from 'three';
import { SHADOW_LAYER } from './scene';
import { WORLD } from './worldShading';

/** Objects on this layer are mirrored on High. */
export const MIRRORED_LAYER = 3;
/** Sky and glows: mirrored on Mid too. */
export const LIGHTS_LAYER = 2;
/** `o` and all that is on it is mirrored in a wet road; what is there for the sun's shadow map only is not. */
export const mirrored = (o: THREE.Object3D): void => o.traverse((c) => { if (c.layers.mask !== 1 << SHADOW_LAYER) c.layers.enable(MIRRORED_LAYER); });

export type ReflectionLevel = 'off' | 'lights' | 'scene';
const SIZE: Record<Exclude<ReflectionLevel, 'off'>, [number, number]> = { lights: [512, 288], scene: [1024, 576] };

/** How many places the card takes together where the road smears the picture. */
const SMEAR = 8;

export class Reflection {
  private target: THREE.WebGLRenderTarget | null = null;
  private level: ReflectionLevel = 'off';
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly n = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly nothing: THREE.DataTexture;

  constructor() {
    this.nothing = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.nothing.needsUpdate = true;
    WORLD.kdMirror.value = this.nothing;
  }

  setLevel(level: ReflectionLevel): void {
    if (level === this.level) return;
    this.level = level;
    this.target?.dispose();
    this.target = null;
    WORLD.kdMirror.value = this.nothing;
    WORLD.kdMirrorOn.value = 0;
    this.camera.layers.set(LIGHTS_LAYER);
    if (level === 'scene') this.camera.layers.enable(MIRRORED_LAYER);
    if (level === 'off') return;
    const [w, h] = SIZE[level];
    this.target = new THREE.WebGLRenderTarget(w, h, { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: true,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: SMEAR }); // (the road smears it along the view)
    WORLD.kdMirror.value = this.target.texture;
  }

  /**
   * Draw the mirrored picture for a road surface through `roadY` under the camera, rising by `slope` along +Z. Skipped
   * (and the road mirrors a plain sky) while the road is dry. Returns true if it drew.
   */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, main: THREE.PerspectiveCamera, roadY: number, slope: number, wet: number): boolean {
    const t = this.target;
    if (!t || wet < 0.04 || main.position.y < roadY + 0.2) {
      WORLD.kdMirrorOn.value = 0;
      return false;
    }
    const c = this.camera, n = this.n.set(0, 1, -slope).normalize(), q = this.q.set(main.position.x, roadY, main.position.z);
    // Mirror the camera's place, what it looks at and its up.
    c.up.set(0, 1, 0).applyQuaternion(main.quaternion).reflect(n);
    this.look.set(0, 0, -1).applyQuaternion(main.quaternion).add(main.position).sub(q).reflect(n).add(q);
    c.position.copy(main.position).sub(q).reflect(n).add(q);
    c.lookAt(this.look);
    c.near = main.near; c.far = main.far;
    c.projectionMatrix.copy(main.projectionMatrix);
    c.projectionMatrixInverse.copy(main.projectionMatrixInverse);
    c.updateMatrixWorld();
    WORLD.kdSmear.value = Math.min(1, renderer.capabilities.getMaxAnisotropy() / SMEAR); // (a card that cannot takes one place only: a short look, or a lamp would be a blob)
    WORLD.kdMirrorView.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const before = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    WORLD.kdMirrorOn.value = 0; // the road is not in its own mirror
    renderer.setRenderTarget(t);
    renderer.render(scene, c);
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = auto;
    WORLD.kdMirrorOn.value = 1;
    return true;
  }
}
