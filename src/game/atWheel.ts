// Whether anybody is still at the wheel in a room. A car that stands at the side of the road keeps the run going for as long as it
// stands there, and nobody else gets to the next one: whoever has touched nothing for a while is asked, and then leaves the car.
// With nobody else in the room that takes longer, but it does happen: the page would keep the room awake all night.
// Reading a menu or talking to a friend at the roadside is fine, any key or move of the mouse now and then says so.

/** The car stands and nothing has been touched for so long: "Still there?" */
export const STILL_MS = 90_000;
/** The same with nobody else in the room, who would have to wait. */
export const ALONE_MS = 600_000;
/** So long there is to answer. */
export const ANSWER_MS = 15_000;

export class AtWheel {
  /** Since when the car stands with nobody touching anything, and when we asked (NaN: not). */
  private since = Number.NaN;
  private asked = Number.NaN;

  /**
   * At `now`: how long there still is to answer, ms (Infinity: nobody is asked). `touchedAt`: the last key, move or button; `stands`: the
   * car; `others`: somebody else is in the room; `online`: we are, too. While the line is down nobody is thrown out (the last second does
   * not end): they may be back at the keys before the room could hear of it.
   */
  left(now: number, touchedAt: number, stands: boolean, others = true, online = true): number {
    if (!stands) this.since = Number.NaN;
    else if (!(this.since >= touchedAt)) this.since = this.since === this.since ? touchedAt : now;
    if (!(now - this.since >= (others ? STILL_MS : ALONE_MS))) { this.asked = Number.NaN; return Infinity; }
    if (this.asked !== this.asked) this.asked = now;
    return Math.max(online ? 0 : 1, this.asked + ANSWER_MS - now);
  }
}
