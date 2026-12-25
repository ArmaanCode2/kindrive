// Rear-view mirror. Low tier: a static painted texture (no extra render pass). Mid: a 256x72 render
// target refreshed every 3rd frame. High: every frame. The mirror camera renders layer 0 only
// (road, traffic, barriers); trees, lamps and the sky dome live on the decor layer and are skipped.
import * as THREE from 'three';
import type { Tier } from './quality';
import { WORLD } from './worldShading';

const EYE = new THREE.Vector3(0.0, 0.72, 0.15);

export class RearMirror {
  private readonly target = new THREE.WebGLRenderTarget(256, 72, { depthBuffer: true, stencilBuffer: false });
  private readonly staticTexture = staticMirrorTexture();
  private readonly camera = new THREE.PerspectiveCamera(32, 256 / 72, 0.5, 260);
  private frame = 0;
  private everyN = 0;
  /** Drawn half as often: the frame rate needs it (governor.ts). */
  spare = false;

  constructor(tier: Tier) {
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.camera.layers.set(0);
    this.setTier(tier);
  }

  get live(): boolean {
    return this.everyN > 0;
  }

  /** The texture the cockpit mirror should show for the current tier. */
  get texture(): THREE.Texture {
    return this.live ? this.target.texture : this.staticTexture;
  }

  setTier(tier: Tier): void {
    this.everyN = tier.mirrorEveryNFrames;
  }

  /** Render the view behind the car into the mirror texture when due. Returns true if it rendered. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, carPos: THREE.Vector3, carRot: THREE.Quaternion): boolean {
    if (!this.live) return false;
    this.frame++;
    if (this.frame % (this.spare ? 2 * this.everyN : this.everyN) !== 0) return false;
    // A camera looks down its -Z; the car faces +Z, so an unrotated camera in car space looks backward.
    this.camera.position.copy(EYE).applyQuaternion(carRot).add(carPos);
    this.camera.quaternion.copy(carRot);
    const shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // reuse this frame's shadow map instead of re-rendering it
    const before = renderer.getRenderTarget(), wetMirror = WORLD.kdMirrorOn.value;
    WORLD.kdMirrorOn.value = 0; // that picture shows what is ahead; wet road behind us mirrors the plain sky
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(before);
    WORLD.kdMirrorOn.value = wetMirror;
    renderer.shadowMap.autoUpdate = shadowAuto;
    return true;
  }
}

function staticMirrorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 36;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 36);
  grad.addColorStop(0, '#9fbedd');
  grad.addColorStop(0.5, '#c6d7e6');
  grad.addColorStop(0.56, '#5c6066');
  grad.addColorStop(1, '#2f3236');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 36);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
