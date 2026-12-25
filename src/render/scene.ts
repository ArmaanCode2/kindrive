// Renderer, sky, fog and lights.
import * as THREE from 'three';
import type { Conditions } from '../world/conditions';
import type { Light } from './atmosphere';
import type { Tier } from './quality';
import { Sky } from './sky';
import { setFogColor } from './tone';
import { SUN_BOX } from './worldShading';

/** Trees, lamp posts and the sky dome: drawn by the main camera, skipped by the mirror camera. */
export const DECOR_LAYER = 1;
/** What only the sun sees: a car whose seat the camera is in is not drawn, but throws its shadow. */
export const SHADOW_LAYER = 4;

export interface RenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** Light from the sky and the ground. */
  ambient: THREE.HemisphereLight;
  sky: Sky;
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
  const ctx = { renderer, scene, sun, ambient, sky };
  applyTierToScene(ctx, tier);
  return ctx;
}

/** Shadows are cast around the car, this far from it: a sun lower than SHADOW_LOW would throw them out of that square. */
const SUN_DISTANCE = 90;
const SHADOW_LOW = 0.05;
const SHADOW_FULL = 0.14;
/** Light weaker than FAINT (a storm at night has 0.03) throws no shadow anybody sees; from CLEAR on it is full. */
const FAINT = 0.05, CLEAR = 0.12;

/** Light the scene for this frame: sun or moon, sky, fog. `drawDistance`: the tier's. */
export function applyLight(ctx: RenderContext, l: Readonly<Light>, c: Readonly<Conditions>, drawDistance: number, hdr: boolean): void {
  const { scene, sun, ambient } = ctx;
  sun.color.setRGB(l.sun[0], l.sun[1], l.sun[2], THREE.LinearSRGBColorSpace);
  sun.intensity = l.sunPower;
  const high = (l.dirY - SHADOW_LOW) / (SHADOW_FULL - SHADOW_LOW), strong = (l.sunPower - FAINT) / (CLEAR - FAINT);
  sun.shadow.intensity = Math.min(1, Math.max(0, high)) * Math.min(1, Math.max(0, strong));
  // Shadows nobody can see are not drawn: a whole pass over cars and trees less, at night under clouds and with a low sun.
  sun.shadow.autoUpdate = sun.shadow.intensity > 0 || sun.shadow.map === null;
  ambient.color.setRGB(l.above[0], l.above[1], l.above[2], THREE.LinearSRGBColorSpace);
  ambient.groundColor.setRGB(l.below[0], l.below[1], l.below[2], THREE.LinearSRGBColorSpace);
  ambient.intensity = l.ambient;
  const fog = scene.fog as THREE.Fog;
  fog.near = drawDistance * l.fogNear;
  fog.far = drawDistance * l.fogFar;
  setFogColor(fog, l.haze[0], l.haze[1], l.haze[2], hdr);
  // What the rear-view mirror sees above the road (it does not draw the dome).
  (scene.background as THREE.Color).setRGB(l.skyLow[0], l.skyLow[1], l.skyLow[2], THREE.LinearSRGBColorSpace);
  ctx.renderer.toneMappingExposure = l.exposure;
  ctx.sky.update(c.cloud, l.stars, c.fog, c.flash, c.strike);
}

/** Up to this much fog the land keeps some of its own darkness in the distance (lightOf, `haze`); and what is added to where the fog closes, for a camera that looks across the road. */
const SHAPES = 0.55, ACROSS = 0.15;
/**
 * How far off a plant can still be told, metres: at night nothing is drawn of those beyond (chunks.setSeen). In thick fog and in a storm that is where
 * the fog closes. The clearer it is the further: under a clear sky a tree stands out against the lighter horizon to the end of the land, as it does when
 * lightning lights it up. By day all of them are drawn.
 */
export function plantsSeen(l: Readonly<Light>, c: Readonly<Conditions>, drawDistance: number): number {
  if (l.lamps === 0 || c.flash > 0) return Number.POSITIVE_INFINITY;
  const t = Math.min(1, c.fog / SHAPES), stands = 1 - t * t * (3 - 2 * t);
  return drawDistance * l.fogFar * (1 + ACROSS + stands) / l.lamps;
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

/** Keep the shadow camera centred on the car the camera follows (covers ~40 m), on the sun's side. */
export function followWithSun(ctx: RenderContext, focus: THREE.Vector3, l: Readonly<Light>): void {
  ctx.sun.target.position.copy(focus);
  ctx.sun.position.set(focus.x + l.dirX * SUN_DISTANCE, focus.y + l.dirY * SUN_DISTANCE, focus.z + l.dirZ * SUN_DISTANCE);
}
