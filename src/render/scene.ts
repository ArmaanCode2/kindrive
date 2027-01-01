// Renderer, sky, fog and lights.
import * as THREE from 'three';
import type { Conditions } from '../world/conditions';
import { fogEnds, type Light } from './atmosphere';
import type { Tier } from './quality';
import { Sky } from './sky';
import { setFogColor } from './tone';
import { SUN_BOX, THROWN_FROM } from './worldShading';

/** Trees, lamp posts and the sky dome: drawn by the main camera, skipped by the mirror camera. */
export const DECOR_LAYER = 1;
/** What only the sun sees: a car whose seat the camera is in is not drawn, but throws its shadow. */
export const SHADOW_LAYER = 4;
/** What the sun's far maps see (farShadows.ts): what stands still in the nearer and in the wide one, and the cars. */
export const FAR_LAYER = 5, WIDE_LAYER = 6, CARS_LAYER = 7;
/** And what a car mirrors of the world round it (liveMirror.ts). */
export const LIVE_LAYER = 8;

export interface RenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** Light from the sky and the ground. */
  ambient: THREE.HemisphereLight;
  sky: Sky;
  /** How much the far maps of the sun's shadows are there, 0..1 (farShadows.ts). */
  far: number;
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
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 1, tier.drawDistance);
  const ambient = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  // three.js lights only what a camera on the same layers sees: without this the wet road's mirror would be unlit.
  ambient.layers.enableAll();
  sun.layers.enableAll();
  // The shadow map takes what the main camera sees, and those.
  sun.shadow.camera.layers.enable(DECOR_LAYER);
  sun.shadow.camera.layers.enable(SHADOW_LAYER);
  scene.add(ambient, sun, sun.target);
  const sky = new Sky();
  sky.mesh.layers.set(DECOR_LAYER);
  scene.add(sky.mesh);
  const ctx = { renderer, scene, sun, ambient, sky, far: 0 };
  applyTierToScene(ctx, tier);
  return ctx;
}

/** The sun's shadow map sees what stands so far from the car toward the sun. */
const SUN_DISTANCE = 420;
/** So high the sun has to stand for shadows (the sine of it), and from there on they are whole. Without the far maps a lower sun would throw them out of the near one's square. */
const SHADOW_LOW = 0.05, SHADOW_FULL = 0.14, LONG_LOW = 0.01, LONG_FULL = 0.05;
/**
 * With the far maps a low sun throws its shadows as if it stood this high (the sine of it): not three times as long as a thing is high, and no longer. As long as they really are,
 * every hill and every house would take the evening's light off the whole road, and what comes into sight far ahead would darken the land before our car all at once.
 */
export { THROWN_FROM };
/** So much of a low sun gets through them all the same: where a mountain or a street of houses takes it off the whole road, some of the hour's colour is left. */
const LOW_THROUGH = 0.2;
/** The way the shadows come from, for the light and how much of the far maps there is. */
export function thrownFrom(l: Readonly<Light>, far: number, out: THREE.Vector3): THREE.Vector3 {
  const y = Math.max(l.dirY, THROWN_FROM * far), flat = Math.hypot(l.dirX, l.dirZ) || 1, wide = Math.sqrt(Math.max(0, 1 - y * y)) / flat;
  return out.set(l.dirX * wide, y, l.dirZ * wide).normalize();
}
/** Light weaker than FAINT (a storm at night has 0.03, fog at night 0.07) throws no shadow anybody sees; from there to CLEAR it comes by degrees. */
const FAINT = 0.08, CLEAR = 0.15;
/** The square with the shadows lies so far ahead of the car, metres: that is where one looks. 0: round the car. */
export const SHADOW_AHEAD = 10;

/** Light the scene for this frame: sun or moon, sky, fog. `drawDistance`: the tier's. */
export function applyLight(ctx: RenderContext, l: Readonly<Light>, c: Readonly<Conditions>, drawDistance: number, hdr: boolean, plain = false): void {
  const { scene, sun, ambient } = ctx;
  sun.color.setRGB(l.sun[0], l.sun[1], l.sun[2], THREE.LinearSRGBColorSpace);
  sun.intensity = l.sunPower;
  const low = SHADOW_LOW + (LONG_LOW - SHADOW_LOW) * (ctx.far || 0), full = SHADOW_FULL + (LONG_FULL - SHADOW_FULL) * (ctx.far || 0), high = (l.dirY - low) / (full - low), strong = (l.sunPower - FAINT) / (CLEAR - FAINT);
  sun.shadow.intensity = Math.min(1, Math.max(0, high)) * Math.min(1, Math.max(0, strong)) * (1 - LOW_THROUGH * (ctx.far || 0) * Math.min(1, Math.max(0, (THROWN_FROM - l.dirY) / 0.18)));
  // Shadows nobody can see are not drawn: a whole pass over cars and trees less, at night under clouds and with a low sun.
  sun.shadow.autoUpdate = sun.shadow.intensity > 0 || sun.shadow.map === null;
  ambient.color.setRGB(l.above[0], l.above[1], l.above[2], THREE.LinearSRGBColorSpace);
  ambient.groundColor.setRGB(l.below[0], l.below[1], l.below[2], THREE.LinearSRGBColorSpace);
  ambient.intensity = l.ambient;
  const fog = scene.fog as THREE.Fog;
  fogEnds(fog, l, c.fog, drawDistance, plain);
  setFogColor(fog, l.haze[0], l.haze[1], l.haze[2], hdr);
  // What the rear-view mirror sees above the road (it does not draw the dome).
  (scene.background as THREE.Color).setRGB(l.skyLow[0], l.skyLow[1], l.skyLow[2], THREE.LinearSRGBColorSpace);
  ctx.renderer.toneMappingExposure = l.exposure;
  ctx.sky.update(l.clouds, l.stars, c.fog, c.flash, c.strike);
}

/** At night the smaller half of the trees and bushes ends from here on, metres: a wood keeps its outline, which the tall ones make, and gets lighter. */
const SMALL_SEEN = 200;
/** How far they are drawn. It comes in from far away while it gets dark, over some minutes of a run. (Where the land ends soon after that, on Low, it would save nothing.) */
export const smallPlantsSeen = (l: Readonly<Light>, drawDistance: number): number => drawDistance < 1.5 * SMALL_SEEN ? Number.POSITIVE_INFINITY : SMALL_SEEN / l.lamps;

export function applyTierToScene(ctx: RenderContext, tier: Tier): void {
  ctx.sky.mesh.scale.setScalar(tier.drawDistance * 0.9);
  const shadows = tier.shadowMapSize > 0;
  ctx.renderer.shadowMap.enabled = shadows;
  ctx.renderer.shadowMap.type = THREE.PCFShadowMap;
  ctx.sun.castShadow = shadows;
  if (shadows) {
    ctx.sun.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);
    const cam = ctx.sun.shadow.camera;
    cam.left = cam.bottom = -SUN_BOX.half;
    cam.right = cam.top = SUN_BOX.half;
    cam.near = SUN_BOX.near;
    cam.far = SUN_BOX.far;
    cam.updateProjectionMatrix();
  }
  // Another size, or none at all: the old one's memory goes back.
  ctx.sun.shadow.map?.dispose();
  ctx.sun.shadow.map = null;
}

const middle = new THREE.Vector3(), across = new THREE.Vector3(), upward = new THREE.Vector3(), toSun = new THREE.Vector3();
/**
 * Keep the shadow camera near the car the camera follows (it covers ~40 m), some way on in the direction `look` of the view, on the sun's side.
 * It moves by whole pixels of the shadow map: else every edge would crawl while the car drives.
 */
export function followWithSun(ctx: RenderContext, focus: THREE.Vector3, look: THREE.Vector3, l: Readonly<Light>): void {
  const size = ctx.sun.shadow.mapSize.x, flat = Math.hypot(look.x, look.z);
  middle.copy(focus);
  if (flat > 0.01) { middle.x += (look.x / flat) * SHADOW_AHEAD; middle.z += (look.z / flat) * SHADOW_AHEAD; }
  // The axes of that camera, as three's lookAt makes them.
  thrownFrom(l, ctx.far || 0, toSun);
  across.set(0, 1, 0).cross(toSun);
  if (across.lengthSq() > 1e-6) {
    across.normalize();
    upward.crossVectors(toSun, across);
    const pixel = (2 * SUN_BOX.half) / size, a = middle.dot(across), b = middle.dot(upward);
    middle.addScaledVector(across, Math.round(a / pixel) * pixel - a).addScaledVector(upward, Math.round(b / pixel) * pixel - b);
  }
  ctx.sun.target.position.copy(middle);
  ctx.sun.position.copy(middle).addScaledVector(toSun, SUN_DISTANCE);
}
