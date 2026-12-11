// Renderer, sky, fog and lights.
import * as THREE from 'three';
import type { Tier } from './quality';

export const SKY_TOP = new THREE.Color(0x5d8fd1);
export const SKY_HORIZON = new THREE.Color(0xc9dcec);
export const FOG_COLOR = new THREE.Color(0xc4d6e6);
/** Trees, lamp posts and the sky dome: drawn by the main camera, skipped by the mirror camera. */
export const DECOR_LAYER = 1;

export interface RenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  sky: THREE.Mesh;
}

/**
 * Create the WebGL renderer. failIfMajorPerformanceCaveat makes context creation fail when
 * the browser would fall back to software rendering, so the caller can show a clear message.
 */
export function createRenderer(container: HTMLElement): THREE.WebGLRenderer | null {
  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
      stencil: false,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    return renderer;
  } catch {
    return null;
  }
}

export function createScene(renderer: THREE.WebGLRenderer, tier: Tier): RenderContext {
  const scene = new THREE.Scene();
  scene.background = FOG_COLOR.clone();
  scene.fog = new THREE.Fog(FOG_COLOR, tier.drawDistance * 0.35, tier.drawDistance);

  scene.add(new THREE.HemisphereLight(0xdcebff, 0x55503f, 1.6));
  const sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
  sun.position.set(-40, 80, 30);
  scene.add(sun, sun.target);

  // Gradient sky dome: one draw, no texture, ignores fog, follows the camera.
  const skyGeo = new THREE.SphereGeometry(1, 16, 10);
  const colors: number[] = [];
  const pos = skyGeo.getAttribute('position');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i));
    c.copy(SKY_HORIZON).lerp(SKY_TOP, Math.sqrt(t));
    colors.push(c.r, c.g, c.b);
  }
  skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  sky.layers.set(DECOR_LAYER);
  scene.add(sky);

  applyTierToScene({ renderer, scene, sun, sky }, tier);
  return { renderer, scene, sun, sky };
}

export function applyTierToScene(ctx: RenderContext, tier: Tier): void {
  const fog = ctx.scene.fog as THREE.Fog;
  fog.near = tier.drawDistance * 0.35;
  fog.far = tier.drawDistance;
  ctx.sky.scale.setScalar(tier.drawDistance * 0.95);
  const shadows = tier.shadowMapSize > 0;
  ctx.renderer.shadowMap.enabled = shadows;
  ctx.renderer.shadowMap.type = THREE.PCFShadowMap;
  ctx.sun.castShadow = shadows;
  if (shadows) {
    ctx.sun.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);
    const cam = ctx.sun.shadow.camera;
    cam.left = -22;
    cam.right = 22;
    cam.top = 22;
    cam.bottom = -22;
    cam.near = 1;
    cam.far = 200;
    cam.updateProjectionMatrix();
    ctx.sun.shadow.map?.dispose();
    ctx.sun.shadow.map = null;
  }
}

/** Keep the shadow camera centred on the car the camera follows (covers ~40 m). */
export function followWithSun(ctx: RenderContext, focus: THREE.Vector3): void {
  ctx.sun.target.position.copy(focus);
  ctx.sun.position.set(focus.x - 40, focus.y + 80, focus.z + 30);
}
