// Starting tier from the GPU name, then confirmed by a short benchmark of the real scene.
// The name alone cannot decide: Firefox and Safari hide or bucket it, and an Iris Xe on
// single-channel RAM reports itself as "UHD Graphics".
import { TIERS, type TierName } from './quality';

export function gpuTierHint(renderer: string): TierName {
  const r = renderer.toLowerCase();
  if (!r) return 'mid';
  if (/swiftshader|llvmpipe|software|microsoft basic render/.test(r)) return 'low';
  if (/nvidia|geforce|rtx|gtx|quadro|radeon rx|radeon pro|apple m\d/.test(r)) return 'high';
  if (/iris|radeon\(tm\) graphics|radeon graphics|vega|arc\b|680m|780m/.test(r)) return 'mid';
  if (/uhd graphics|hd graphics|intel\(r\) graphics|gma/.test(r)) return 'low';
  return 'mid';
}

/** Read the unmasked GPU name if the browser exposes it, else the generic renderer string. */
export function readGpuName(gl: WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return typeof name === 'string' ? name : '';
}

/**
 * Pick the tier after the benchmark. Drop one tier when the p90 frame work misses the start tier's
 * budget; go from Mid to High only when work is under 40% of the 60 fps budget.
 */
export function chooseTierFromBenchmark(start: TierName, p90WorkMs: number): TierName {
  const budget = 1000 / TIERS[start].targetFps;
  if (p90WorkMs > budget) return start === 'high' ? 'mid' : 'low';
  if (start === 'mid' && p90WorkMs < budget * 0.4) return 'high';
  return start;
}
