// Whether anybody is still at the wheel in a room. A car that stands at the side of the road keeps the run going for as long as it
// stands there, and nobody else gets to the next one: whoever has touched nothing for a while is asked, and then leaves the car.
// Reading a menu or talking to a friend at the roadside is fine, any key or move of the mouse now and then says so.

/** The car stands and nothing has been touched for so long: "Still there?" */
export const STILL_MS = 90_000;
/** So long there is to answer. */
export const ANSWER_MS = 15_000;

export class AtWheel {
  /** Since when the car stands with nobody touching anything, and when we asked (NaN: not). */
  private since = Number.NaN;
  private asked = Number.NaN;

  /** At `now`: how long there still is to answer, ms (Infinity: nobody is asked). `touchedAt`: the last key, move or button; `waits`: the car stands, and somebody else is in the run. */
  left(now: number, touchedAt: number, waits: boolean): number {
    if (!waits) this.since = Number.NaN;
    else if (!(this.since >= touchedAt)) this.since = this.since === this.since ? touchedAt : now;
    if (!(now - this.since >= STILL_MS)) { this.asked = Number.NaN; return Infinity; }
    if (this.asked !== this.asked) this.asked = now;
    return Math.max(0, this.asked + ANSWER_MS - now);
  }
}
