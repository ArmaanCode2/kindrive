// Quality tiers. Low targets an Intel UHD 620 at 30 fps / ~720p; Mid and High the Iris Xe class and up.
export type TierName = 'low' | 'mid' | 'high';

export interface Tier {
  name: TierName;
  /** Frame-rate target the governor defends. */
  targetFps: number;
  /** Starting and maximum render scale (fraction of CSS pixels, before the device-pixel-ratio cap). */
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
  /** Rear-view mirror: 'static' texture, or live render every N frames. */
  mirrorEveryNFrames: number;
}

export const TIERS: Record<TierName, Tier> = {
  low: {
    name: 'low', targetFps: 30, renderScale: 0.67, maxRenderScale: 0.85, minRenderScale: 0.5, maxPixelRatio: 1,
    drawDistance: 250, shadowMapSize: 0, anisotropy: 1, maxTraffic: 60, mirrorEveryNFrames: 0,
  },
  mid: {
    name: 'mid', targetFps: 60, renderScale: 0.85, maxRenderScale: 1, minRenderScale: 0.6, maxPixelRatio: 1,
    drawDistance: 420, shadowMapSize: 1024, anisotropy: 4, maxTraffic: 90, mirrorEveryNFrames: 3,
  },
  high: {
    name: 'high', targetFps: 60, renderScale: 1, maxRenderScale: 1, minRenderScale: 0.7, maxPixelRatio: 1.5,
    drawDistance: 600, shadowMapSize: 2048, anisotropy: 8, maxTraffic: 120, mirrorEveryNFrames: 1,
  },
};

export function nextLowerTier(name: TierName): TierName | null {
  return name === 'high' ? 'mid' : name === 'mid' ? 'low' : null;
}
