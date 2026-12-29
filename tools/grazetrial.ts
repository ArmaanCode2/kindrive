// The trial of the hits in Pass the Bomb: when the bomb car touches another car, does the room decide what really happened? Marks:
// temp/two-modes-marks.md, section 2. Started by tools/grazetrial.bots.ts.
//
// - The truth is both cars in one world (OneWorld of tools/bumptrial.ts).
// - The same start is driven by two pages with a late, uneven link between them (TwoPages). Each page tells the room of the touches it feels.
// - The room hears of them late, too. It has the places of both cars that came until then (src/game/hitPlaces.ts) and the game's own judge
//   (HitJudge in src/game/bomb.ts), and passes the bomb or not.
//
// What the room does changes nothing on the pages before the first pass, and nobody looks further than that. So the pages drive once, and the room
// judges that one drive several times: with the one or the other as the bomb car, and with places that come often or rarely.
//
// Every run gets simulations of its own, so one that is done alone (FROM, SEEDS=1) is the same as in the whole trial.
import { hashInts, Rng } from '../src/core/prng';
import { draw, FIRST_BOMB_MS, HIT_FROM, HitJudge, newBomb, type Hit, type Verdict } from '../src/game/bomb';
import { BUMP, carGap, type StandIn } from '../src/game/bumpCars';
import { HitPlaces } from '../src/game/hitPlaces';
import { ROAD_SEED } from '../src/net/protocol';
import { specOf } from '../src/vehicle/cars';
import { halfLength, halfWidth } from '../src/vehicle/shapes';
import { Road } from '../src/world/road';
import {
  cut, findPlace, FROM_S, FX, FZ, lean, linkName, OneWorld, PAIR, rear, side, sizes, STEP_MS, table, TwoPages, VX, VZ, X, Z, type Case, type LinkSpec, type PageResult, type Path, type Truth,
} from './bumptrial';

/** A push that builds up: what it comes to within so long, ms. */
const PUSH_MS = 400;
const PUSH_STEPS = Math.round(PUSH_MS / STEP_MS);
/** A page sums a touch up for so long before it speaks of it (SUM_MS in src/game/bumpCars.ts), ms; it speaks at once when the push is over HIT_FROM. */
const SUM_MS = 100;
/** A pass at a moment further than this from the touch in the truth is not about that touch, ms. */
const SAME_MS = 500;
/** The way to the room, one way: so long, give or take JITTER_MS (15 to 80 in all), ms. In order, and nothing is lost: it is one WebSocket for places and hits. */
const WAY_MS = [25, 70] as const;
const JITTER_MS = 10;
/** The places a page packs for the room are so far apart (ROOM_GAP_MS in src/net/meshConnection.ts), ms. */
const PLACE_GAP_MS = 200;

type Slot = 0 | 1;

/** Run time at the end of step `k`, on a clock without mistakes (page A's, and the room's), ms. */
const timeOf = (k: number): number => 1000 * FROM_S + (k + 1) * STEP_MS;
const other = (s: Slot): Slot => (s === 0 ? 1 : 0);

// ---------------------------------------------------------------- cases

export interface GrazeCase extends Case {
  /** Before a run: work out for this seed where the cars have to start. */
  fit?(place: number, seed: number): void;
}

/** B drives past A in the next lane, 0.1 to 0.5 m beside it. */
function passing(kmh: number): GrazeCase {
  const wide = halfWidth(PAIR[0]) + halfWidth(PAIR[1]), long = halfLength(PAIR[0]) + halfLength(PAIR[1]);
  return {
    name: `pass@${kmh}`, seconds: 4, bend: false, holdUntil: 0, cars: PAIR,
    start(rng) {
      const v = kmh / 3.6, faster = rng.range(5, 10), a = -4.5, b = a - wide - rng.range(0.1, 0.5);
      return [
        { along: long + faster * rng.range(1.1, 1.3), side: a, speed: v, drift: 0, line: () => a, want: () => v },
        { along: 0, side: b, speed: v + faster, drift: 0, line: () => b, want: () => v + faster },
      ];
    },
  };
}

/** B comes from behind, about 8 m/s faster, and brakes just in time: 0.1 to 0.5 m are left. */
function braking(kmh: number): GrazeCase {
  const long = halfLength(PAIR[0]) + halfLength(PAIR[1]), far = 40;
  /** Between the bumpers at the start, m. */
  let room = 12;
  const c: GrazeCase = {
    name: `stop@${kmh}`, seconds: 4, bend: false, holdUntil: 0, cars: PAIR,
    // How far B comes up depends on its brakes. So it does that once with A far ahead, and then A starts as far ahead as it takes.
    fit(place, seed) {
      const one = new OneWorld(), left = new Rng(hashInts(seed, 6)).range(0.1, 0.5);
      room = far;
      for (let i = 0; i < 2; i++) { // (once more from there: the road is not quite the same)
        const t = one.run(c, place, seed);
        room += left - nearest(c, t.a, t.b);
      }
      one.dispose();
    },
    start(rng) {
      const v = kmh / 3.6, faster = rng.range(7, 9), line = -6.2, own = line + rng.range(-0.15, 0.15), until = 1 + (faster + 0.5) / 9;
      return [
        { along: long + room, side: line, speed: v, drift: 0, line: () => line, want: () => v },
        { along: 0, side: own, speed: v + faster, drift: 0, line: () => own, want: (t) => (t > 1 ? v - 1 : v + faster), brakes: (t) => t > 1 && t < until },
      ];
    },
  };
  return c;
}

export const GRAZES: readonly GrazeCase[] = [100, 200].flatMap((kmh) => [
  ...[1.2, 2, 3, 5, 8, 15].map((dv) => rear(dv, kmh)),
  ...[0.5, 1, 1.5, 3].map((drift) => side(drift, kmh)),
  cut(kmh), rear(8, kmh, 1.25, 'corner'), lean(kmh, false), passing(kmh), braking(kmh),
]);

/** Room between the two cars at step `k`, m. */
const roomAt = (c: Case, a: Path, b: Path, k: number): number =>
  carGap(b.at(k, X) - a.at(k, X), b.at(k, Z) - a.at(k, Z), a.at(k, FX), a.at(k, FZ), b.at(k, FX), b.at(k, FZ), ...sizes(c, 0));

/** The least there was between them, m. */
function nearest(c: Case, a: Path, b: Path): number {
  let least = Infinity;
  for (let k = 0; k < a.n; k++) least = Math.min(least, roomAt(c, a, b, k));
  return least;
}

// ---------------------------------------------------------------- the truth

/** A touch in the truth. */
interface TrueHit {
  /** How hard, m/s (see trueHit), and the same worked out from what the physics says it pushed with. */
  push: number;
  jolt: number;
  /** The step it began, and all steps in which the two touched. */
  k: number;
  touches: readonly number[];
}

/**
 * How hard the car in slot `to` was hit, m/s: by how much the push changed its speed, as a page reports it (Hit.push). Only the steps count in which
 * the two touch, and in them only what changed between the cars, shared out by their weights: whatever both do alike (brakes, a slope) is not the
 * push, nor is what the drivers do before and after it. A push that builds up counts with the most it comes to within 0.4 s.
 * "Over 1 m/s" is a run in which some such 0.4 s come to HIT_FROM or more; the first of them is the hit. If there are none, the strongest is taken.
 * `jolts`: how hard the two pushed each other in each step, N s. Null: they never touched.
 */
function trueHit(c: Case, t: Truth, jolts: ArrayLike<number>, to: Slot): TrueHit | null {
  const own = to === 0 ? t.a : t.b, by = to === 0 ? t.b : t.a, m = specOf(c.cars[to]).mass, share = specOf(c.cars[other(to)]).mass / (m + specOf(c.cars[other(to)]).mass);
  const touches: number[] = [];
  for (let k = 0; k < jolts.length; k++) if (jolts[k] > 0) touches.push(k);
  let hit: TrueHit | null = null;
  for (const from of touches) {
    let x = 0, z = 0, push = 0, jolt = 0;
    for (let k = from; k < Math.min(jolts.length, from + PUSH_STEPS); k++) {
      if (!(jolts[k] > 0)) continue;
      const [ox, oz] = own.change(k - 1, k), [bx, bz] = by.change(k - 1, k);
      x += ox - bx; z += oz - bz;
      push = Math.max(push, share * Math.hypot(x, z));
      jolt += jolts[k] / m;
    }
    if (hit === null || push > hit.push) hit = { push, jolt, k: from, touches };
    if (push >= HIT_FROM) break;
  }
  return hit;
}

// ---------------------------------------------------------------- what a page tells

/** At step `k` a page said: a touch at run time `ms` (its own clock), so hard. */
interface Told { k: number; ms: number; push: number }

/**
 * The touches of one page with its friend's car, as the game is going to report them: once a touch is summed up, or at once when its push is over HIT_FROM; and
 * once more if it only gets over that later. The push is what the page gave the stand-in since the touch began (StandIn.given; jx and jz are the
 * same, but they stop when the friend is told, after 0.1 s), for 0.4 s at most, as in the truth.
 */
class Teller {
  readonly told: Told[] = [];
  private touches = 0;
  private from = 0;
  private push = 0;
  /** Of the newest touch: 'open' nothing is said yet, 'soft' it was not over HIT_FROM so far, 'done' there is no more to say. */
  private state: 'open' | 'soft' | 'done' = 'done';

  /** After step `k`, which ended at the page's run time `now`, ms. */
  step(k: number, f: StandIn, now: number): void {
    if (f.touches !== this.touches) {
      if (this.state === 'open') this.tell(k); // (another one: the one before is summed up)
      this.touches = f.touches;
      this.from = f.touchMs;
      this.state = 'open';
    }
    if (this.state === 'done') return;
    this.push = this.given(f);
    if (this.push >= HIT_FROM) { this.tell(k); this.state = 'done'; }
    else if (this.state === 'open' && now - this.from >= SUM_MS - 0.5) { this.tell(k); this.state = 'soft'; }
    else if (now - this.from > PUSH_MS) this.state = 'done';
  }

  private tell(k: number): void {
    this.told.push({ k, ms: Math.round(this.from), push: this.push });
  }

  private given(f: StandIn): number {
    let x = 0, z = 0;
    const g = f.given;
    for (let i = 0; i < g.length; i += 3) if (g[i] >= this.from && g[i] <= this.from + PUSH_MS) { x += g[i + 1]; z += g[i + 2]; }
    return Math.hypot(x, z);
  }
}

// ---------------------------------------------------------------- the way to the room, and the room

/** What comes to the room at `at` (its clock, run time ms) from the page in `slot`: places (steps of its path), or a hit. */
interface Letter { at: number; slot: Slot; places: readonly number[]; hit: Hit | null }

/** How often places go to the room: so many messages a second; `hit`: and the newest place goes ahead of every report. */
export interface Often { name: string; perSecond: number; hit: boolean }

/** Everything the page in `slot` sends the room in a run. */
function letters(key: number, slot: Slot, bomb: Slot, page: PageResult, told: readonly Told[], often: Often): Letter[] {
  const rng = new Rng(hashInts(key, 5, slot)), way = rng.range(WAY_MS[0], WAY_MS[1]), every = 1000 / often.perSecond, gap = Math.min(PLACE_GAP_MS, every), out: Letter[] = [];
  let place = rng.range(0, gap), letter = every > gap ? rng.range(0, every) : place, last = 0, newest = -1, waiting: number[] = [], i = 0;
  const send = (k: number, hit: Hit | null) => {
    last = Math.max(last, timeOf(k) + way + rng.range(-JITTER_MS, JITTER_MS));
    out.push({ at: last, slot, places: waiting, hit });
    waiting = [];
  };
  const pack = (k: number) => { if (k > newest) { newest = k; waiting.push(k); } };
  for (let k = 0; k < page.own.n; k++) {
    const now = (k + 1) * STEP_MS, there = page.crashedAt < 0 || k < page.crashedAt; // (a wreck sends no places)
    if (there && now >= place) { place += gap; pack(k); }
    if (there && now >= letter) { letter += every; pack(k); send(k, null); } // (the newest place goes along)
    for (; i < told.length && told[i].k === k; i++) {
      const { ms, push } = told[i];
      // The one who was hit speaks of everything it would tell a friend of; the bomb car always says how hard it was.
      if (slot !== bomb && !(push >= BUMP.noteFrom)) continue;
      if (often.hit && there) pack(k);
      send(k, { by: slot, car: other(slot), ms, push });
    }
    if (k === page.crashedAt) { if (k > 0) pack(k - 1); send(k, null); } // (news of a crash take the newest place along)
  }
  return out;
}

/** What the room decided: when (its clock), and how it knew. */
interface Decided { verdict: Verdict; at: number; how: 'h' | 'w' }

/** The room: `bomb` has it. It opens the letters in the order they come, and wakes up when the judge has waited long enough. */
function decide(c: Case, bomb: Slot, clocks: readonly [number, number], pages: readonly [PageResult, PageResult], post: readonly Letter[], log?: (line: string) => void): Decided | null {
  const b = newBomb(2), judge = new HitJudge(), places = new HitPlaces();
  draw(b, bomb, FIRST_BOMB_MS);
  for (const s of [0, 1] as const) places.size(s, halfLength(c.cars[s]), halfWidth(c.cars[s]));
  const wake = (until: number): Decided | null => {
    for (let at = judge.due(); at <= until && at < Infinity; at = judge.due()) {
      const verdict = judge.late(b, at, places.gap);
      log?.(`  ${at.toFixed(0)}: waited long enough: ${verdict ? `passed, hit at ${verdict.ms}` : 'the places do not say so'}`);
      if (verdict) return { verdict, at, how: 'w' };
    }
    return null;
  };
  for (const l of post) {
    const late = wake(l.at);
    if (late) return late;
    const p = pages[l.slot].own;
    for (const k of l.places) places.note(l.slot, timeOf(k) + clocks[l.slot], cm(p.at(k, X)), cm(p.at(k, Z)), cm(p.at(k, VX)), cm(p.at(k, VZ)));
    if (!l.hit) continue;
    const verdict = judge.hear(b, l.hit, l.at, places.gap), { by, ms, push } = l.hit;
    log?.(`  ${l.at.toFixed(0)}: ${by === bomb ? 'the bomb car' : 'the other one'} says: hit at ${ms}, ${push.toFixed(2)} m/s. Room by the places: ${places.gap(0, 1, ms).toFixed(2)} m${verdict ? '. Passed' : ''}`);
    if (verdict) return { verdict, at: l.at, how: 'h' };
  }
  return wake(Infinity);
}

/** As it comes over the wire. */
const cm = (v: number): number => Math.round(100 * v) / 100;

// ---------------------------------------------------------------- one run, as a line

/** One drive, judged once. NaN: there is none. */
export interface GrazeRun {
  case: string;
  delayMs: number;
  loss: number;
  clock: number;
  places: string;
  seed: number;
  /** Which page has the bomb. */
  bomb: 'A' | 'B';
  /** The truth (TrueHit; NaN: they never touched), and the least room there was, m. */
  push: number;
  jolt: number;
  room: number;
  /** Who spoke of it until it was decided: t the one who was hit, b the bomb car, q the bomb car, but of less than HIT_FROM. */
  said: string;
  /** How it was passed: h the one who was hit said so, w the bomb car alone, after the wait, l only after a later touch, - not at all. */
  how: string;
  /** From the touch in the truth until the room had decided, and how far off the time of the hit is, ms. */
  after: number;
  off: number;
}

const num = (v: number, digits: number): string => (Number.isNaN(v) ? 'x' : v.toFixed(digits));

/** The line of a run. The lines of all parts together are the trial (`TRIAL=grazesum`). */
export const lineOf = (r: GrazeRun): string => `GRAZE ${[
  r.case, r.delayMs, r.loss, r.clock, r.places, r.seed, r.bomb, num(r.push, 3), num(r.jolt, 3), num(r.room, 2), r.said || '-', r.how, num(r.after, 0), num(r.off, 0),
].join('|')}`;

/** The run of such a line; null: it is none. */
export function runOf(line: string): GrazeRun | null {
  const f = /GRAZE (\S+)/.exec(line)?.[1].split('|');
  if (!f || f.length !== 14) return null;
  const n = (i: number): number => (f[i] === 'x' ? Number.NaN : Number(f[i]) + 0); // (no -0)
  return {
    case: f[0], delayMs: n(1), loss: n(2), clock: n(3), places: f[4], seed: n(5), bomb: f[6] === 'B' ? 'B' : 'A',
    push: n(7), jolt: n(8), room: n(9), said: f[10] === '-' ? '' : f[10], how: f[11], after: n(12), off: n(13),
  };
}

/** The truth and what the room made of it, side by side. */
function compare(base: Pick<GrazeRun, 'case' | 'delayMs' | 'loss' | 'clock' | 'places' | 'seed' | 'room'>, bomb: Slot, truth: TrueHit | null, post: readonly Letter[], d: Decided | null): GrazeRun {
  let said = '', how: string = d?.how ?? '-', after = Number.NaN, off = Number.NaN;
  for (const l of post) {
    if (!l.hit || (d && l.at > d.at)) continue;
    const s = l.slot !== bomb ? 't' : l.hit.push >= HIT_FROM ? 'b' : 'q';
    if (!said.includes(s)) said += s;
  }
  if (truth && d) {
    // Which touch was it? Whichever is nearest: a softer one before the hit passes the bomb as well, a later one has missed the hit.
    let k = truth.k;
    const away = (at: number): number => Math.abs(d.verdict.ms - timeOf(at));
    for (const at of truth.touches) if (away(at) < away(k)) k = at;
    k = truth.touches.find((at) => at >= k - 3) ?? k; // (a hit takes some steps: it counts from the first of them)
    if (truth.push >= HIT_FROM && d.verdict.ms > timeOf(truth.k) + SAME_MS) how = 'l';
    after = d.at - timeOf(k);
    off = d.verdict.ms - timeOf(k);
  }
  return { ...base, bomb: bomb === 0 ? 'A' : 'B', push: truth?.push ?? Number.NaN, jolt: truth?.jolt ?? Number.NaN, said, how, after, off };
}

// ---------------------------------------------------------------- the trial

export interface GrazeOptions {
  cases: readonly GrazeCase[];
  links: readonly LinkSpec[];
  seeds: number;
  /** The first seed. */
  from: number;
  /** Page B's clock is so far ahead, ms. */
  clockMs: number;
  places: readonly Often[];
  /** Which share of the starts this process does. */
  part: number;
  parts: number;
  /** Print the steps around the hit, and what the room heard. */
  trace: boolean;
  log(line: string): void;
}

/** Drive the cases and print a line for each run. */
export function runGraze(o: GrazeOptions): GrazeRun[] {
  const road = new Road(ROAD_SEED), clocks = [0, o.clockMs] as const, runs: GrazeRun[] = [];
  let turn = 0;
  for (const c of o.cases) {
    const began = performance.now(), place = findPlace(road, (Number(c.name.split('@')[1]) / 3.6 + 8) * c.seconds, c.bend);
    let drives = 0;
    for (let seed = o.from; seed < o.from + o.seeds; seed++) {
      if (turn++ % o.parts !== o.part) continue;
      c.fit?.(place, seed);
      const jolts: number[] = [], one = new OneWorld(), t = one.run(c, place, seed, (_k, push) => jolts.push(push));
      one.dispose();
      const truths = [trueHit(c, t, jolts, 0), trueHit(c, t, jolts, 1)], room = nearest(c, t.a, t.b);
      for (const link of o.links) {
        const tellers = [new Teller(), new Teller()], modes: string[] = [], two = new TwoPages();
        const pages = two.run(c, place, seed, link, o.clockMs, (k, a, b) => {
          tellers[0].step(k, a, timeOf(k) + clocks[0]);
          tellers[1].step(k, b, timeOf(k) + clocks[1]);
          if (o.trace) modes.push(`${a.mode.padEnd(9)} ${a.touches} | ${b.mode.padEnd(9)} ${b.touches}`);
        });
        two.dispose();
        drives++;
        if (o.trace) o.log(trace(c, seed, link, t, jolts, pages, modes));
        const key = hashInts(seed, link.delayMs, Math.round(1000 * link.loss), 7);
        for (const often of o.places) for (const bomb of [0, 1] as const) {
          if (o.trace) o.log(`\nThe bomb is in car ${bomb === 0 ? 'A' : 'B'}, places ${often.name} a second. ${truths[other(bomb)] ? `Truth: hit at ${timeOf(truths[other(bomb)]!.k).toFixed(0)}, ${truths[other(bomb)]!.push.toFixed(2)} m/s (by the push of the physics ${truths[other(bomb)]!.jolt.toFixed(2)})` : 'Truth: no touch'}`);
          const post = [...letters(key, 0, bomb, pages[0], tellers[0].told, often), ...letters(key, 1, bomb, pages[1], tellers[1].told, often)].sort((a, b) => a.at - b.at);
          const d = decide(c, bomb, clocks, pages, post, o.trace ? o.log : undefined);
          const line = lineOf(compare({ case: c.name, delayMs: link.delayMs, loss: link.loss, clock: o.clockMs, places: often.name, seed, room }, bomb, truths[other(bomb)], post, d));
          o.log(line);
          runs.push(runOf(line)!); // (rounded as in the line, so that a part and the sum say the same)
        }
      }
    }
    o.log(`${c.name}: place ${place}, ${drives} drives in ${((performance.now() - began) / 1000).toFixed(1)} s`);
  }
  return runs;
}

/** The steps around the first touch: the truth, and the two pages. */
function trace(c: Case, seed: number, link: LinkSpec, t: Truth, jolts: ArrayLike<number>, pages: readonly [PageResult, PageResult], modes: readonly string[]): string {
  const touched = [t.touch, pages[0].touch, pages[1].touch], first = Math.min(...touched.filter((k) => k >= 0), 1e9), out = [
    `\n${c.name} ${linkName(link)} seed ${seed}: touched at step ${touched[0]} in the truth, ${touched[1]} on page A, ${touched[2]} on page B; least room in the truth ${nearest(c, t.a, t.b).toFixed(2)} m, by the pages' own cars ${nearest(c, pages[0].own, pages[1].own).toFixed(2)} m`,
    'step run time | truth: room, push N s, B faster than A across and along | pages: room, B faster than A | friend on A, touches | friend on B, touches',
  ];
  // (Without any touch: around the moment they are nearest.)
  let from = first;
  if (from > 1e8) for (let k = from = 0; k < t.a.n; k++) if (roomAt(c, t.a, t.b, k) < roomAt(c, t.a, t.b, from)) from = k;
  const faster = (a: Path, b: Path, k: number): string => `${(b.at(k, VX) - a.at(k, VX)).toFixed(2)} ${(b.at(k, VZ) - a.at(k, VZ)).toFixed(2)}`;
  for (let k = Math.max(0, from - 6); k < Math.min(t.a.n, from + 42); k++) {
    out.push(`${String(k).padStart(3)} ${timeOf(k).toFixed(0)} | ${roomAt(c, t.a, t.b, k).toFixed(2)} ${jolts[k].toFixed(0)} ${faster(t.a, t.b, k)} | ${roomAt(c, pages[0].own, pages[1].own, k).toFixed(2)} ${faster(pages[0].own, pages[1].own, k)} | ${modes[k]}`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- what it comes to

const isHard = (r: GrazeRun): boolean => r.push >= HIT_FROM;
const isFree = (r: GrazeRun): boolean => Number.isNaN(r.push);
const isSoft = (r: GrazeRun): boolean => r.push < HIT_FROM;
/** The room passed the bomb for a touch that was one. */
const agreed = (r: GrazeRun): boolean => (r.how === 'h' || r.how === 'w') && Math.abs(r.off) <= SAME_MS;
/** They touched, but not when the room says so. */
const astray = (r: GrazeRun): boolean => (r.how === 'h' || r.how === 'w') && Math.abs(r.off) > SAME_MS;
const passed = (r: GrazeRun): boolean => r.how !== '-';

const quantile = (v: readonly number[], q: number): number => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))] ?? Number.NaN;
const percent = (n: number, of: number, digits = 1): string => (of > 0 ? `${((100 * n) / of).toFixed(digits)} %` : '-');
const ms = (v: number): string => (Number.isNaN(v) ? '-' : v.toFixed(0));
const count = (runs: readonly GrazeRun[], is: (r: GrazeRun) => boolean): number => runs.reduce((n, r) => n + (is(r) ? 1 : 0), 0);
const share = (runs: readonly GrazeRun[], is: (r: GrazeRun) => boolean): string => (runs.length ? `${count(runs, is)} of ${runs.length}, ${percent(count(runs, is), runs.length)}` : '-');
const times = (runs: readonly GrazeRun[]): string => { const t = runs.filter(agreed).map((r) => r.after); return `${ms(quantile(t, 0.5))} ${ms(quantile(t, 0.95))} ${ms(quantile(t, 0.99))}`; };
const groups = <K>(runs: readonly GrazeRun[], of: (r: GrazeRun) => K): [K, GrazeRun[]][] => {
  const m = new Map<K, GrazeRun[]>();
  for (const r of runs) { const k = of(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); }
  return [...m];
};
/** How bad a run is that room and truth do not agree on: how hard a hit was that did not count; how far apart the cars were that did not touch, 0.25 m as bad as 1 m/s. */
const badness = (r: GrazeRun): number => (isHard(r) && !agreed(r) ? r.push : isFree(r) && passed(r) ? 1 + 4 * r.room : astray(r) ? 1 : 0);

/** The marks of temp/two-modes-marks.md, section 2, and everything that explains them. For each clock and each way of sending places by itself. */
export function summary(all: readonly GrazeRun[], log: (line: string) => void): void {
  for (const [key, runs] of groups(all, (r) => `page B's clock ${r.clock} ms ahead, places ${r.places} a second`)) {
    const hard = runs.filter(isHard), soft = runs.filter(isSoft), free = runs.filter(isFree);
    const row = (name: string, of: readonly GrazeRun[]): string[] => {
      const h = of.filter(isHard), s = of.filter(isSoft), f = of.filter(isFree);
      return [name, share(h, agreed), times(h), share(s, agreed), times(s), share(f, passed), `${count(of, astray)}`];
    };
    const head = ['', 'over 1 m/s: passed', 'ms p50 p95 p99', 'under 1 m/s: passed', 'ms p50 p95 p99', 'no touch: passed', 'passed at another time'];
    const links = groups(runs, (r) => `${r.delayMs} ms ${Math.round(100 * r.loss)} %`).sort(([, a], [, b]) => a[0].delayMs - b[0].delayMs || a[0].loss - b[0].loss);
    log(`\n===== ${key}: ${runs.length} runs =====`);

    // The marks.
    const good = count(hard, agreed) / hard.length, weak = links.filter(([, l]) => { const h = l.filter(isHard); return count(h, agreed) < 0.9 * h.length; }).map(([name]) => name);
    const t = hard.filter(agreed).map((r) => r.after), p50 = quantile(t, 0.5), p95 = quantile(t, 0.95);
    const say = (kept: boolean, n: number): string => (n === 0 ? 'NO SUCH RUNS' : kept ? 'KEPT' : 'MISSED');
    log(table([
      ['mark', 'what', 'good', 'is', ''],
      ['1', 'over 1 m/s: the room passes the bomb, all links', '95 %', share(hard, agreed), say(good >= 0.95, hard.length)],
      ['1', 'the same on each link', '90 %', weak.length ? `under it: ${weak.join(', ')}` : 'on every link', say(weak.length === 0, hard.length)],
      ['2', 'no touch, and the room passes it', 'at most 1 %', share(free, passed), say(count(free, passed) <= 0.01 * free.length, free.length)],
      ['3', 'from the hit to the decision, half of them', '250 ms', `${ms(p50)} ms`, say(p50 <= 250, t.length)],
      ['3', 'the same, 95 of 100', '800 ms', `${ms(p95)} ms`, say(p95 <= 800, t.length)],
    ]));
    log('(Mark 3: hits over 1 m/s that were passed; those that were not are in mark 1.)');

    log(`\nEach link\n${table([head, ...links.map(([name, l]) => row(name, l)), row('all', runs)])}`);
    log(`\nEach case\n${table([head, ...groups(runs, (r) => r.case).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, l]) => row(name, l)), row('bomb in car A', runs.filter((r) => r.bomb === 'A')), row('bomb in car B', runs.filter((r) => r.bomb === 'B'))])}`);
    const how = (name: string, l: readonly GrazeRun[]): string[] => [name, ...['h', 'w', 'l', '-'].map((x) => share(l, (r) => r.how === x))];
    log(`\nHow it was decided\n${table([['', 'the one who was hit, at once', 'only the bomb car, after the wait', 'only after a later touch', 'not at all'], how('over 1 m/s', hard), how('under 1 m/s', soft), how('no touch', free)])}`);
    const lost = hard.filter((r) => !agreed(r));
    if (lost.length) log(`Over 1 m/s and not passed, who had said something: ${groups(lost, (r) => r.said).map(([s, l]) => `${s === '' ? 'nobody' : [...s].map((x) => (x === 't' ? 'the one who was hit' : x === 'b' ? 'the bomb car' : 'the bomb car, under 1 m/s')).join(' and ')} ${l.length}`).join('; ')}`);
    const off = runs.filter(agreed).map((r) => r.off);
    log(`The run time of the hit is off by (p5 p50 p95, ms): ${ms(quantile(off, 0.05))} ${ms(quantile(off, 0.5))} ${ms(quantile(off, 0.95))}`);
    const jolted = runs.filter((r) => r.jolt >= HIT_FROM);
    log(`If a hit is measured by what the physics pushed with instead: ${share(jolted, agreed)} of those over 1 m/s passed`);

    const bad = runs.filter((r) => badness(r) > 0).sort((a, b) => badness(b) - badness(a)).slice(0, 10);
    log(bad.length ? '\nThe worst disagreements, and how to see one again' : '\nRoom and truth agree everywhere.');
    for (const r of bad) {
      const truth = isFree(r) ? `no touch, ${r.room.toFixed(2)} m apart, and passed` : `${r.push.toFixed(2)} m/s, ${r.how === '-' ? 'not passed' : r.how === 'l' ? 'passed only for a later touch' : `passed at another time (${ms(r.off)} ms off)`}`;
      log(`  ${r.case} ${r.delayMs} ms ${Math.round(100 * r.loss)} % seed ${r.seed}, bomb in car ${r.bomb}: ${truth}, said by ${r.said || 'nobody'}\n    TRIAL=graze TRACE=1 CASES=${r.case} LINKS=${r.delayMs}/${Math.round(100 * r.loss)} FROM=${r.seed} SEEDS=1 CLOCK=${r.clock} PLACES=${r.places}`);
    }
  }
}
