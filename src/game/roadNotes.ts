// Road notes for the guide, as in a rally: what comes next, so that there is something good to call out in time. Taken from the road
// itself: the next bends with their side, how sharp and how long they are, a tunnel, the gate. Looked at some times a second.
import type { Road } from '../world/road';
import { inTunnel } from '../world/works';

export type NoteKind = 'left' | 'right' | 'tunnel' | 'gate';
export interface Note {
  kind: NoteKind;
  /** Metres from here until it begins (0: we are in it). */
  at: number;
  /** A bend: metres of it that are still to come, and its tightest radius, m. */
  length: number;
  radius: number;
}

/** So far it looks, in steps of so many metres. */
export const NOTES_FAR = 900;
const STEP = 8;
/** From here on it is a bend, 1/m (at 200 km/h it pulls with 1.9 m/s2), and a gap no longer than this does not end it, m. */
const BEND = 1 / 1600;
const GAP = 40;
/** Radius of a sharp bend (at 200 km/h it pulls with 6.9 m/s2 and more), and of one that is not worth more than "easy" (3.1), m; and what counts as long, m. */
const SHARP = 450, EASY = 1000, LONG = 340;
/** At 200 km/h no tyre holds a bend that is tighter than about 245 m (in the wet it needs more): the guide has to say so. */
const BRAKE = 290;

export class RoadNotes {
  /** What comes next, the nearest first: `count` of them. */
  readonly list: Note[] = Array.from({ length: 3 }, () => ({ kind: 'left', at: 0, length: 0, radius: 0 }));
  count = 0;

  /** From world z `z`; the gate at `gate` (Infinity: none). */
  look(road: Pick<Road, 'lateralBend' | 'seed'>, z: number, gate: number): void {
    this.count = 0;
    let side = 0, from = 0, last = 0, tight = 0, dark = inTunnel(road.seed, z);
    for (let d = 0; d <= NOTES_FAR && this.count < this.list.length; d += STEP) {
      const at = z + d;
      if (at >= gate) { this.bend(side, from, last, tight); side = 0; this.add('gate', Math.max(0, gate - z), 0, 0); return; }
      const k = road.lateralBend(at), s = Math.abs(k) < BEND ? 0 : Math.sign(k);
      if (side !== 0 && (s === -side || (s === 0 && d - last > GAP))) { this.bend(side, from, last, tight); side = 0; }
      if (s !== 0) {
        if (side === 0) { side = s; from = d; tight = 0; }
        last = d;
        tight = Math.max(tight, Math.abs(k));
      }
      const tunnel = inTunnel(road.seed, at);
      if (tunnel && !dark) { this.bend(side, from, last, tight); side = 0; this.add('tunnel', d, 0, 0); }
      dark = tunnel;
    }
    this.bend(side, from, last, tight);
  }

  private bend(side: number, from: number, last: number, tight: number): void {
    // (A few metres of a bend that is over already are no news.)
    if (side === 0 || last - from < 2 * STEP) return;
    this.add(side > 0 ? 'left' : 'right', from, last - from, 1 / tight);
  }

  private add(kind: NoteKind, at: number, length: number, radius: number): void {
    if (this.count >= this.list.length) return;
    const n = this.list[this.count++];
    n.kind = kind; n.at = at; n.length = length; n.radius = radius;
  }
}

/** "Sharp left bend, long" / "Tunnel" / "Finish". */
export function noteText(n: Readonly<Note>): string {
  if (n.kind === 'tunnel') return 'Tunnel';
  if (n.kind === 'gate') return 'Finish';
  const how = n.radius < BRAKE ? 'Brake, sharp ' : n.radius < SHARP ? 'Sharp ' : n.radius > EASY ? 'Easy ' : '';
  return `${how}${how ? n.kind : n.kind === 'left' ? 'Left' : 'Right'} bend${n.length > LONG ? ', long' : ''}`;
}
