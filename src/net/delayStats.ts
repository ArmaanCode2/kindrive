// How late other players' positions arrive (P5): per player, over one run, for the console. Typed arrays only; add()
// allocates nothing.
import { MAX_PLAYERS } from './protocol';

const BIN_MS = 5;
/** Up to 4 s; anything later counts as that. */
const BINS = 800;

export class DelayStats {
  private readonly bins = new Uint32Array(MAX_PLAYERS * BINS);
  private readonly count = new Uint32Array(MAX_PLAYERS);
  private readonly direct = new Uint32Array(MAX_PLAYERS);
  /** Direct frames received (also ones that were no news) and the span of their sequence numbers: what was lost. */
  private readonly got = new Uint32Array(MAX_PLAYERS);
  private readonly span = new Uint32Array(MAX_PLAYERS);
  private readonly lastSeq = new Int32Array(MAX_PLAYERS).fill(-1);

  /** A position used: how old it was on arrival (ms, by the shared clock) and which way it came. */
  add(slot: number, lateMs: number, direct: boolean): void {
    const b = lateMs > 0 ? Math.min(BINS - 1, Math.floor(lateMs / BIN_MS)) : 0;
    this.bins[slot * BINS + b]++;
    this.count[slot]++;
    if (direct) this.direct[slot]++;
  }

  /** A direct frame with this sequence number came in. */
  seq(slot: number, seq: number): void {
    this.got[slot]++;
    const last = this.lastSeq[slot];
    const d = last < 0 ? 1 : (seq - last) & 0xffff;
    if (d === 0 || d >= 0x8000) return; // overtaken
    this.span[slot] += d;
    this.lastSeq[slot] = seq;
  }

  /** The delay `q` (0..1) of `slot`'s positions stayed under, ms; NaN without any. */
  quantile(slot: number, q: number): number {
    const n = this.count[slot];
    if (n === 0) return Number.NaN;
    let left = Math.ceil(q * n);
    for (let b = 0; b < BINS; b++) {
      left -= this.bins[slot * BINS + b];
      if (left <= 0) return (b + 1) * BIN_MS;
    }
    return BINS * BIN_MS;
  }

  positions(slot: number): number { return this.count[slot]; }
  directShare(slot: number): number { return this.count[slot] ? this.direct[slot] / this.count[slot] : 0; }
  /** Share of direct frames that never came (NaN: none was sent). */
  lost(slot: number): number { return this.span[slot] ? Math.max(0, 1 - this.got[slot] / this.span[slot]) : Number.NaN; }

  reset(): void {
    this.bins.fill(0);
    this.count.fill(0);
    this.direct.fill(0);
    this.got.fill(0);
    this.span.fill(0);
    this.lastSeq.fill(-1);
  }
}
