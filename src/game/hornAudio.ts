// A short synthesized car horn (P3), WebAudio only, no sound files: two detuned square waves a major
// third apart (the classic dual-tone horn) through a low-pass filter, with a quick attack and release.
// Browsers start an AudioContext suspended until the page gets a user gesture, so the context is
// created (or resumed) on the first key press or click anywhere. Nodes are made per honk (an event, not
// a per-frame path) and disconnect themselves when it ends.

const TONES = [404, 509];
const LENGTH_S = 0.42;
/** Peak gain at volume 1, before distance. */
const PEAK = 0.22;

export class HornAudio {
  /** Settings: audio master x effects, 0..1. */
  volume = 0.8;
  /** Called once the shared audio context exists (the impact sound builds its noise buffer then). */
  onUnlock: () => void = () => {};
  private ctx: AudioContext | null = null;

  constructor() {
    const unlock = () => this.unlock();
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('pointerdown', unlock, true);
  }

  /** The shared audio context once unlocked (the impact sound plays through it too). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Create or resume the audio context (must run inside a user gesture to be allowed to play). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.onUnlock();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null; // no audio in this browser: honks stay silent
    }
  }

  /** One honk at `gain` (0..1, distance already applied). Silent until the context is unlocked. */
  play(gain: number): void {
    const ctx = this.ctx;
    const level = PEAK * this.volume * Math.max(0, Math.min(1, gain));
    if (!ctx || ctx.state !== 'running' || level <= 0.0005) return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(level, t + 0.015);
    out.gain.setValueAtTime(level, t + LENGTH_S - 0.06);
    out.gain.linearRampToValueAtTime(0, t + LENGTH_S);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1900;
    filter.Q.value = 0.8;
    filter.connect(out);
    out.connect(ctx.destination);
    for (const f of TONES) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + LENGTH_S + 0.02);
      osc.onended = () => osc.disconnect();
    }
    setTimeout(() => { filter.disconnect(); out.disconnect(); }, (LENGTH_S + 0.2) * 1000);
  }
}

/** Gain for a horn `distance` metres from the listener: full up close, fading with distance. */
export function hornGain(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  return 1 / (1 + Math.max(0, distance - 8) / 30);
}
