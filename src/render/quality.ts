// Quality tiers. Low targets an Intel UHD 620 at 30 fps and 720 internal pixel rows; Mid and High the
// Iris Xe class and up at 60 fps.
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
  /** Texture anisotropy for the road. */
  anisotropy: number;
  /** Traffic cars drawn near the player (render only). */
  maxTraffic: number;
  /** Rear-view mirror: 0 = static texture, else live render every N frames. */
  mirrorEveryNFrames: number;
}

export const TIERS: Record<TierName, Tier> = {
  low: {
    name: 'low', targetFps: 30, targetHeight: 720, renderScale: 1, maxRenderScale: 1, minRenderScale: 0.75, maxPixelRatio: 1,
    drawDistance: 250, shadowMapSize: 0, anisotropy: 1, maxTraffic: 60, mirrorEveryNFrames: 0,
  },
  mid: {
    name: 'mid', targetFps: 60, targetHeight: 1080, renderScale: 0.85, maxRenderScale: 1, minRenderScale: 0.6, maxPixelRatio: 1,
    drawDistance: 420, shadowMapSize: 1024, anisotropy: 4, maxTraffic: 90, mirrorEveryNFrames: 3,
  },
  high: {
    name: 'high', targetFps: 60, targetHeight: 1440, renderScale: 1, maxRenderScale: 1, minRenderScale: 0.7, maxPixelRatio: 1.5,
    drawDistance: 600, shadowMapSize: 1024, anisotropy: 8, maxTraffic: 120, mirrorEveryNFrames: 1,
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
