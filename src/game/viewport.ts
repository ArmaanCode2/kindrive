// Window sizes as the renderer and the camera take them (BUG-015): a minimised or collapsed window can report
// 0 (or nothing usable), which would put Infinity or NaN into the camera's aspect ratio and projection.

/** A size in CSS pixels, at least 1. */
export function viewportPixels(n: number): number {
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** Whether a window of this size can be drawn at all (both sides at least one pixel). */
export function drawableViewport(width: number, height: number): boolean {
  return width >= 1 && height >= 1;
}
