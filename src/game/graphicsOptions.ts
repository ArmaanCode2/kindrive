// Graphics settings folded into the quality tier (P3). The game keeps the player's choices (shadows,
// view distance, render-scale cap, frame-rate cap) and derives the tier it actually runs from them, so
// everything that reads the tier (fog, streaming, pacing, the resolution governor) follows the settings,
// and a tier change (F4, governor step-down) keeps them. Default settings give back the tier unchanged.
import type { ViewDistance } from './settings';
import type { Tier } from '../render/quality';

export interface GraphicsOptions {
  /** Off: no shadow maps on any tier. On: the tier's own (Low has none). */
  shadows: boolean;
  viewDistance: ViewDistance;
  /** Upper limit for the render scale, 0.5..1. */
  renderScaleCap: number;
  /** Frame-rate cap; 0 = the tier's target. */
  fpsCap: 0 | 30 | 60;
}

export const DEFAULT_GRAPHICS_OPTIONS: GraphicsOptions = { shadows: true, viewDistance: 'normal', renderScaleCap: 1, fpsCap: 0 };

/** Draw distance (and fog) as a share of the tier's. Road streaming is capped by the chunk pool. */
export const VIEW_DISTANCE_FACTOR: Record<ViewDistance, number> = { near: 0.65, normal: 1, far: 1.35 };

export function effectiveTier(base: Tier, o: GraphicsOptions): Tier {
  const cap = Math.min(1, Math.max(0.5, Number.isFinite(o.renderScaleCap) ? o.renderScaleCap : 1));
  return {
    ...base,
    targetFps: o.fpsCap === 0 ? base.targetFps : o.fpsCap,
    drawDistance: Math.round(base.drawDistance * (VIEW_DISTANCE_FACTOR[o.viewDistance] ?? 1)),
    shadowMapSize: o.shadows ? base.shadowMapSize : 0,
    renderScale: Math.min(base.renderScale, cap),
    maxRenderScale: Math.min(base.maxRenderScale, cap),
    minRenderScale: Math.min(base.minRenderScale, cap),
  };
}
