// The whole picture out of focus, by degrees (the finish of a race, finishShow.ts). It is shrunk step by step, each step half the
// size and softer; the last pass (picture.ts) mixes the two steps on either side of how blurred it is to be. So it goes from sharp to
// very soft without a double picture in between, and costs less than one full-screen pass. Its memory is taken at the first use.
import * as THREE from 'three';
import { DOWN } from './bloom';
import { FULLSCREEN_VERTEX, fullscreenTriangle } from './fullscreen';

export const SOFT_LEVELS = 4;

export class SoftFocus {
  /** Half size, a quarter, an eighth, a sixteenth. */
  readonly levels: THREE.WebGLRenderTarget[] = [];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX, fragmentShader: DOWN, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: { tFrom: { value: null }, uUsed: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } },
  });

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const mesh = new THREE.Mesh(fullscreenTriangle(), this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** `picture`, of which the share `used` is drawn, into the levels: only as many as `depth` (0..SOFT_LEVELS) needs. `width`, `height`: of the canvas. */
  render(picture: THREE.Texture, used: THREE.Vector2, width: number, height: number, depth: number): void {
    const r = this.renderer, u = this.material.uniforms, autoClear = r.autoClear, need = Math.min(SOFT_LEVELS, Math.max(1, Math.ceil(depth))), image = picture.image as { width: number; height: number };
    if (this.levels.length === 0) for (let i = 0; i < SOFT_LEVELS; i++) {
      this.levels.push(new THREE.WebGLRenderTarget(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1)), {
        format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
      }));
    }
    r.autoClear = false;
    for (let i = 0; i < need; i++) {
      const from = i === 0 ? null : this.levels[i - 1];
      u.tFrom.value = from ? from.texture : picture;
      if (from) u.uUsed.value.set(1, 1); else u.uUsed.value.copy(used);
      u.uTexel.value.set(1 / (from ?? image).width, 1 / (from ?? image).height);
      r.setRenderTarget(this.levels[i]);
      r.render(this.scene, this.camera);
    }
    r.autoClear = autoClear;
  }

  /** Gives the memory back; the next `render` takes it again. */
  release(): void {
    for (const l of this.levels) l.dispose();
    this.levels.length = 0;
  }
}
