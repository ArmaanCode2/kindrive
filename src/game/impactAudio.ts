// A short synthesized impact (P4): a burst of noise through a low-pass filter with a fast attack and a
// decay, louder, longer and brighter for a crash than for a hard hit. WebAudio only, no sound files. It
// shares the horn's AudioContext (unlocked on the first key press or click). One noise buffer is made per
// context and reused; each impact makes three nodes (an event, not a per-frame path) that disconnect
// themselves when it ends. Volume: settings master x effects.

/** Peak gain at volume 1 and level 1. */
const PEAK = 0.55;
const NOISE_SECONDS = 1;

/** Shape of one impact: level 0..1 (loudness before volume), length in seconds, filter cutoff in Hz. */
export interface ImpactShape {
  level: number;
  seconds: number;
  cutoff: number;
}

/**
 * A hard hit of `dv` m/s (4..9) is a thud, louder with Δv; a crash is the full bang. Writes into `out`.
 */
export function impactShape(dv: number, crash: boolean, out: ImpactShape): ImpactShape {
  if (crash) {
    out.level = 1;
    out.seconds = 0.65;
    out.cutoff = 2600;
    return out;
  }
  const k = Math.max(0, Math.min(1, ((Number.isFinite(dv) ? dv : 0) - 4) / 5));
  out.level = 0.35 + 0.4 * k;
  out.seconds = 0.25 + 0.15 * k;
  out.cutoff = 900 + 900 * k;
  return out;
}

export class ImpactAudio {
  /** Settings: audio master x effects, 0..1. */
  volume = 0.8;
  private noise: AudioBuffer | null = null;
  private noiseCtx: AudioContext | null = null;
  private readonly shape: ImpactShape = { level: 0, seconds: 0, cutoff: 0 };

  /** `context`: the shared, already unlocked AudioContext (null while there is none). */
  constructor(private readonly context: () => AudioContext | null) {}

  /** One impact at `gain` (0..1, distance already applied). Silent until the context runs. */
  play(dv: number, crash: boolean, gain = 1): void {
    const ctx = this.context();
    if (!ctx || ctx.state !== 'running') return;
    const s = impactShape(dv, crash, this.shape);
    const level = PEAK * this.volume * s.level * Math.max(0, Math.min(1, gain));
    if (level <= 0.0005) return;
    const buffer = this.noiseFor(ctx);
    if (!buffer) return;
    try {
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(s.cutoff, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, s.cutoff * 0.2), t + s.seconds);
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(level, t + 0.006);
      out.gain.exponentialRampToValueAtTime(0.0005, t + s.seconds);
      src.connect(filter);
      filter.connect(out);
      out.connect(ctx.destination);
      src.start(t);
      src.stop(t + s.seconds + 0.02);
      src.onended = () => {
        src.disconnect();
        filter.disconnect();
        out.disconnect();
      };
    } catch {
      // A browser without these nodes stays silent.
    }
  }

  /** White noise with a quick falloff, made once per context. */
  private noiseFor(ctx: AudioContext): AudioBuffer | null {
    if (this.noise && this.noiseCtx === ctx) return this.noise;
    try {
      const n = Math.floor(ctx.sampleRate * NOISE_SECONDS);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 0x2545f491;
      for (let i = 0; i < n; i++) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; // xorshift: no Math.random in a hot loop
        data[i] = ((seed >>> 0) / 4294967296 * 2 - 1) * Math.exp(-i / (n * 0.35));
      }
      this.noise = buffer;
      this.noiseCtx = ctx;
      return buffer;
    } catch {
      return null;
    }
  }
}
