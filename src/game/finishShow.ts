// The moment one drives through the finish line, in the rhythm of a well known screen for the opposite: the world slows down at a
// stroke, blurs by degrees and pales; then it nearly stops, and with that comes the text and a blow; and then the picture is back in
// the present. Only the picture is slow (slowView.ts): the run's clock, the traffic, the friends
// and our own car go on. What it looks like at a time is a function of that time alone, so nothing of it can get stuck.

/** Milliseconds from the line. */
export const FINISH = {
  /** The world has come to its first, slow pace. */
  slowBy: 300,
  pace: 0.2,
  /** The text comes with its blow, and the world all but stops. (Not sooner: from 1.6 s on the place is certain, game.ts.) */
  text: 1750,
  stopBy: 200,
  last: 0.075,
  /** From here on a key ends it. */
  skip: 2600,
  /** The picture jumps to the present, at its most blurred. */
  back: 4800,
  /** It is clear again. */
  end: 5400,
} as const;

/** What the picture is like. */
export interface Mood {
  /** 0 sharp .. 1 as blurred as it gets. */
  blur: number;
  /** 1 all its colour .. 0 grey (more than 1: richer than it is). */
  colour: number;
  /** 0 as always .. 1 golden: for who has won. */
  warm: number;
  /** 0 as always .. 1 dark corners, a little darker all over. */
  dark: number;
  /** How slow the world is, 0 not .. 1 at its slowest: for what one hears. */
  slow: number;
}
export const newMood = (): Mood => ({ blur: 0, colour: 1, warm: 0, dark: 0, slow: 0 });

const smooth = (from: number, to: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };

/** How fast the world on the picture goes on at `ms`: 1 is as it is. */
export function paceAt(ms: number): number {
  if (ms < 0 || ms >= FINISH.back) return 1;
  return 1 - (1 - FINISH.pace) * smooth(0, FINISH.slowBy, ms) - (FINISH.pace - FINISH.last) * smooth(FINISH.text, FINISH.text + FINISH.stopBy, ms);
}

/** Seconds of the world that are shown from the line until `back`: so much has to be kept. */
export const SHOWN_SECONDS = (() => { let s = 0; for (let ms = 0; ms < FINISH.back; ms++) s += paceAt(ms) / 1000; return s; })();

/** The picture at `ms`. `calm`: whoever wants less motion has only the text; the picture stays as it is, and so does the wheel in their hands. `won`: known when the text comes. */
export function moodAt(ms: number, calm: boolean, won: boolean, out: Mood): Mood {
  const over = 1 - smooth(FINISH.back, FINISH.end, ms), on = !calm && ms >= 0 && ms < FINISH.end;
  // Blurred by degrees: a little at first, most of it while the text stands, so that one sees the car go through.
  out.blur = !on ? 0 : over * (0.26 * smooth(100, FINISH.text, ms) + 0.48 * smooth(FINISH.text - 200, FINISH.back - 300, ms));
  // Paler for everybody, and for the winner back into colour, and golden, with the text.
  out.warm = on && won ? over * smooth(FINISH.text, FINISH.text + 500, ms) : 0;
  out.colour = on ? 1 - 0.5 * over * smooth(50, 1300, ms) + 0.62 * out.warm : 1;
  out.dark = on ? over * (0.6 * smooth(100, FINISH.text, ms) + 0.4 * smooth(FINISH.text, FINISH.text + 400, ms)) : 0;
  out.slow = !on || ms >= FINISH.back ? 0 : 0.7 * smooth(0, FINISH.slowBy, ms) + 0.3 * smooth(FINISH.text, FINISH.text + FINISH.stopBy, ms);
  return out;
}

export type FinishKind = 'race' | 'escape';

/** What the two lines say. `note` comes after the time (Co-pilot: what the peek cost). `place`: from 1, or 0 while it is not known; `of`: how many there are; `time` empty: not known yet. */
export function finishWords(kind: FinishKind, place: number, of: number, placeText: string, time: string, km: string, note = ''): { big: string; small: string; won: boolean } {
  if (kind === 'escape') return { big: 'Escaped', small: time ? `${km} in ${time}` : '', won: true };
  const alone = of <= 1, won = !alone && place === 1, at = alone || place === 0 || won ? '' : `${placeText} place`, by = time ? `${km} in ${time}${note}` : '';
  return { big: won ? 'Winner' : 'Finished', small: [at, by].filter((s) => s !== '').join('  ·  '), won };
}

/**
 * Where the show stands. The game asks it once a picture: `step` with the seconds that went by. It ends by itself, by a key
 * (`skip`), or at once (`stop`), whatever happens in the room.
 */
export class FinishShow {
  /** Since the line, ms; less than 0: there is none. */
  ms = -1;
  kind: FinishKind = 'race';
  calm = false;

  get on(): boolean { return this.ms >= 0; }
  /** The picture shows what was, not what is, and until it is back in the present our car rolls on by itself (rollOut.ts). */
  get past(): boolean { return !this.calm && this.ms >= 0 && this.ms < FINISH.back; }
  get text(): boolean { return this.ms >= FINISH.text && this.ms < FINISH.back + 250; }

  start(kind: FinishKind, calm: boolean): void {
    this.ms = 0;
    this.kind = kind;
    this.calm = calm;
  }

  step(seconds: number): void {
    if (this.ms < 0) return;
    this.ms += seconds * 1000;
    if (this.ms >= FINISH.end) this.ms = -1;
  }

  /** A key: on to the end, if the text has been there long enough to be read. (Not a calm one: there the keys drive the car.) */
  skip(): void {
    if (this.calm || this.ms < FINISH.skip || this.ms >= FINISH.back) return;
    this.ms = FINISH.back - 1; // (the next step crosses it)
  }

  stop(): void { this.ms = -1; }
}
