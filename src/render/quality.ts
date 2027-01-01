// Quality tiers. Low targets an Intel UHD 620 at 30 fps and 720 internal pixel rows; Mid and High the
// Iris Xe class and up at 60 fps. The player's graphics settings adjust a tier: view distance and
// shadows through tierWithOptions (below); the render-scale and frame-rate caps live in the Governor and
// FramePacer, which keep them across tier changes.
import type { PictureChoices, ViewDistance } from '../game/settings';
import type { ReflectionLevel } from './reflection';

export type TierName = 'low' | 'mid' | 'high';

export interface Tier {
  name: TierName;
  /** Frame rate the tier paces to and the governor defends. */
  targetFps: number;
  /** Internal render height (pixel rows) at render scale 1, before capping at the screen's native height. */
  targetHeight: number;
  /** Starting, maximum and minimum render scale (fraction of targetHeight). */
  renderScale: number;
  maxRenderScale: number;
  minRenderScale: number;
  /** Cap on devicePixelRatio (Windows laptops at 125-150% scaling report 1.25-1.5). */
  maxPixelRatio: number;
  /** Visible distance ahead; fog hides the edge. */
  drawDistance: number;
  /** Directional shadow map size, 0 = blob shadows only. */
  shadowMapSize: number;
  /** Its shaders can do what only High does: the sun's shadows far beyond that map (farShadows.ts), and the world in the paint of cars (liveMirror.ts). */
  rich: boolean;
  /** Texture anisotropy for the road. */
  anisotropy: number;
  /** Traffic nearer than this is drawn in full detail, metres. */
  carDetail: number;
  /** Traffic cars drawn near the player (render only). */
  maxTraffic: number;
  /** Rear-view mirror: 0 = static texture, else live render every N frames. */
  mirrorEveryNFrames: number;
  /** HDR targets and a last pass for the picture (picture.ts), or straight to the canvas. */
  hdr: boolean;
  /** Anti-aliasing samples per pixel, with `hdr`. */
  samples: number;
  /** Glow around lights, with `hdr`. */
  bloom: boolean;
  /** Shade in corners from the depth of the picture, with `hdr` (depthShade.ts). */
  depthShade: boolean;
  /** What the wet road mirrors besides the sky: nothing, the lights, or the scene (reflection.ts). */
  reflection: ReflectionLevel;
  /** Places tried for a tree or bush in every 100 m of land. */
  plants: number;
  /** Rain streaks in a downpour, and puffs of spray and smoke at once. */
  rainDrops: number;
  puffs: number;
}

export const TIERS: Record<TierName, Tier> = {
  low: {
    name: 'low', targetFps: 30, targetHeight: 720, renderScale: 1, maxRenderScale: 1, minRenderScale: 0.75, maxPixelRatio: 1,
    drawDistance: 250, shadowMapSize: 0, rich: false, anisotropy: 1, carDetail: 45, maxTraffic: 60, mirrorEveryNFrames: 0,
    hdr: false, samples: 0, bloom: false, depthShade: false, reflection: 'off', plants: 40, rainDrops: 500, puffs: 90,
  },
  mid: {
    name: 'mid', targetFps: 60, targetHeight: 1080, renderScale: 0.85, maxRenderScale: 1, minRenderScale: 0.6, maxPixelRatio: 1.5,
    drawDistance: 420, shadowMapSize: 1024, rich: false, anisotropy: 4, carDetail: 80, maxTraffic: 110, mirrorEveryNFrames: 3,
    hdr: true, samples: 2, bloom: true, depthShade: false, reflection: 'lights', plants: 90, rainDrops: 1500, puffs: 240,
  },
  high: {
    name: 'high', targetFps: 60, targetHeight: 1440, renderScale: 1, maxRenderScale: 1, minRenderScale: 0.7, maxPixelRatio: 1.5,
    drawDistance: 600, shadowMapSize: 2048, rich: true, anisotropy: 8, carDetail: 130, maxTraffic: 140, mirrorEveryNFrames: 1,
    hdr: true, samples: 4, bloom: true, depthShade: true, reflection: 'scene', plants: 150, rainDrops: 3600, puffs: 520,
  },
};

/**
 * Device pixel ratio to render with: aims for `targetHeight * scale` internal rows, never above the
 * screen's native resolution or the tier's pixel-ratio cap.
 */
export function pixelRatioFor(cssHeight: number, devicePixelRatio: number, tier: Tier, scale: number): number {
  const cap = Math.min(devicePixelRatio || 1, tier.maxPixelRatio);
  const wanted = (tier.targetHeight * scale) / Math.max(1, cssHeight);
  return Math.max(0.25, Math.min(cap * scale, wanted));
}

export function nextLowerTier(name: TierName): TierName | null {
  return name === 'high' ? 'mid' : name === 'mid' ? 'low' : null;
}

/**
 * The farthest the road can be drawn: ChunkManager.setAhead streams at most MOST_AHEAD (7) chunks
 * of 100 m ahead. Fog closes at the draw distance, so a longer distance would show the road ending.
 */
export const MAX_DRAW_DISTANCE = 700;

/** View-distance setting as a fraction of the tier's own distance ('normal' = unchanged). */
export const VIEW_DISTANCE_FACTOR: Record<ViewDistance, number> = { near: 0.7, normal: 1, far: 1.35 };

/** Draw distance in metres for a tier and the view-distance setting (fog starts at 35% of it). */
export function viewDistanceMetres(tier: Tier, view: ViewDistance): number {
  if (view === 'normal') return tier.drawDistance;
  return Math.min(MAX_DRAW_DISTANCE, Math.round(tier.drawDistance * VIEW_DISTANCE_FACTOR[view]));
}

/**
 * A lower tier that can be put on in the middle of a drive: everything of it except what is compiled into the shaders
 * or sent to the graphics card anew (that would freeze the picture on just the machine that is too slow already). The
 * rest follows when the next run starts.
 */
export function withShadersOf(next: Tier, now: Tier): Tier {
  return { ...next, hdr: now.hdr, bloom: now.bloom, shadowMapSize: now.shadowMapSize, rich: now.rich, anisotropy: now.anisotropy };
}

/** What a tier can show in a browser that cannot draw into HDR pictures: no mirrored picture in the road, a painted rear-view mirror. */
export function withoutHdr(tier: Tier): Tier {
  return { ...tier, hdr: false, samples: 0, bloom: false, depthShade: false, reflection: 'off', mirrorEveryNFrames: 0 };
}

/** Share of the rain, spray and smoke left by the setting 'less'. */
const LESS_WEATHER = 0.35;

/** Shadow maps: the setting can switch them off; it never adds them to a tier without them (Low). */
export function shadowsOn(tier: Tier, setting: boolean): boolean {
  return setting && tier.shadowMapSize > 0;
}

/**
 * A tier with the player's view distance and shadow settings applied. Game.applyTier can use it in
 * place of TIERS[name], so fog, camera far plane, world streaming, traffic range and shadows all follow.
 * Default options give back an identical tier.
 */
export function tierWithOptions(base: Tier, options: { shadows: boolean; viewDistance: ViewDistance } & Partial<PictureChoices>): Tier {
  const less = options.weather === 'less' ? LESS_WEATHER : 1;
  return {
    ...base,
    drawDistance: viewDistanceMetres(base, options.viewDistance),
    shadowMapSize: shadowsOn(base, options.shadows) ? base.shadowMapSize : 0,
    reflection: options.reflections === false ? 'off' : base.reflection,
    bloom: base.bloom && options.glow !== false,
    samples: options.smoothEdges === false ? 0 : base.samples,
    rainDrops: Math.round(base.rainDrops * less),
    puffs: Math.round(base.puffs * less),
  };
}
