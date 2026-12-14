// BUG-015: a 0-pixel (or broken) window size must never reach the camera's aspect ratio (Infinity or NaN
// in the projection matrix): sizes are clamped to at least one pixel, and a 0-size frame is not drawn.
import { describe, expect, it } from 'vitest';
import { drawableViewport, viewportPixels } from '../../src/game/viewport';

describe('viewport', () => {
  it('clamps sizes to at least one pixel', () => {
    expect(viewportPixels(1280)).toBe(1280);
    expect(viewportPixels(0)).toBe(1);
    expect(viewportPixels(-5)).toBe(1);
    expect(viewportPixels(Number.NaN)).toBe(1);
    expect(viewportPixels(Number.POSITIVE_INFINITY)).toBe(1);
    expect(1280 / viewportPixels(0)).toBe(1280); // a finite aspect ratio
  });

  it('draws only a window with both sides at least one pixel', () => {
    expect(drawableViewport(800, 600)).toBe(true);
    expect(drawableViewport(0, 600)).toBe(false);
    expect(drawableViewport(800, 0)).toBe(false);
    expect(drawableViewport(Number.NaN, 600)).toBe(false);
  });
});
