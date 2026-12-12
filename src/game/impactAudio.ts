// A short synthesized impact (P4): a burst of noise through a low-pass filter with a fast attack and a
// decay, louder, longer and brighter for a crash than for a hard hit. WebAudio only, no sound files. It
// shares the horn's AudioContext. prepare() builds the noise buffer and one filter -> gain chain into the
// speakers once per context, at audio unlock and at the crash-effect warm-up, never on an impact. An impact
// then makes only what WebAudio requires: one one-shot buffer source, connected to the chain, whose filter
// and gain envelopes it re-schedules (a new impact restarts the envelope). Volume: settings master x effects.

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
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private readonly shape: ImpactShape = { level: 0, seconds: 0, cutoff: 0 };

  /** `context`: the shared, unlocked AudioContext (null while there is none). */
  constructor(private readonly context: () => AudioContext | null) {}

  /** Build the noise buffer and the filter -> gain chain for the current context (once per context). */
  prepare(): void {
    const ctx = this.context();
    if (!ctx || ctx === this.ctx) return;
    try {
      const n = Math.floor(ctx.sampleRate * NOISE_SECONDS);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 0x2545f491;
      for (let i = 0; i < n; i++) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; // xorshift
        data[i] = ((seed >>> 0) / 4294967296 * 2 - 1) * Math.exp(-i / (n * 0.35));
      }
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      filter.connect(gain);
      gain.connect(ctx.destination);
      this.noise = buffer;
      this.filter = filter;
      this.gain = gain;
      this.ctx = ctx;
    } catch {
      this.ctx = null; // a browser without these nodes stays silent
    }
  }

  /** One impact at `gain` (0..1, distance already applied). Silent until the context runs. */
  play(dv: number, crash: boolean, gain = 1): void {
    const ctx = this.context();
    if (!ctx || ctx.state !== 'running') return;
    const s = impactShape(dv, crash, this.shape);
    const level = PEAK * this.volume * s.level * Math.max(0, Math.min(1, gain));
    if (level <= 0.0005) return;
    if (ctx !== this.ctx) this.prepare(); // a context made after the warm-up (normally prepared at unlock)
    const filter = this.filter, out = this.gain, noise = this.noise;
    if (!filter || !out || !noise) return;
    try {
      const t = ctx.currentTime;
      const f = filter.frequency;
      f.cancelScheduledValues(t);
      f.setValueAtTime(s.cutoff, t);
      f.exponentialRampToValueAtTime(Math.max(120, s.cutoff * 0.2), t + s.seconds);
      const g = out.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(level, t + 0.006);
      g.exponentialRampToValueAtTime(0.0005, t + s.seconds);
      // The one node an impact needs: buffer sources play once. A finished one is let go by the browser.
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.connect(filter);
      src.start(t);
      src.stop(t + s.seconds + 0.02);
    } catch {
      // A browser without these nodes stays silent.
    }
  }
}
