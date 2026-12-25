// What the drivers around us think of us: whoever finds our car right before their own shows brake lights, and honks if we have just cut in.
// Lights and sound on our own page, nothing more: where a car is follows from the timetable alone (conveyor.ts). Pure, no allocation.

/** We are right before somebody: less than this between the bumpers, m, and so much more for every m/s they are faster. */
const NEAR = 5, FASTER = 0.5;
/** Cut in: we were not before them so long ago, s. */
const NEW = 1.5;
/** Brake lights stay on so long, s; and between two horns it is quiet for so long. */
const SHOWN = 0.7, QUIET = 6;

export class Nerves {
  private id = -1;
  /** Last seen right before `id`, run time, s. */
  private at = Number.NEGATIVE_INFINITY;
  private honkedAt = Number.NEGATIVE_INFINITY;

  /**
   * One car of the traffic, once a frame. `gap`: from our rear bumper to its front one, m (less than 0: beside us or ahead); `side`: between our sides,
   * m (less than 0: we are before it); `faster`: how much faster it is than we are, m/s. 0: it does not care, 1: brake lights, 2: and it honks now.
   */
  meets(t: number, id: number, gap: number, side: number, faster: number): 0 | 1 | 2 {
    if (t < this.at - 1) { this.id = -1; this.at = this.honkedAt = Number.NEGATIVE_INFINITY; } // a new run
    if (gap > 0 && gap < NEAR + FASTER * Math.max(0, faster) && side < 0) {
      const cut = id !== this.id || t - this.at > NEW;
      this.id = id; this.at = t;
      if (!cut || t - this.honkedAt < QUIET) return 1;
      this.honkedAt = t;
      return 2;
    }
    return id === this.id && t - this.at < SHOWN ? 1 : 0;
  }
}
