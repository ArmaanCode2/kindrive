// The trial of Two Drivers: one robot has the wheel and sees everything at once, the other one has the pedals, sees the traffic too, but
// does not know where the first one wants to go, and its foot reaches the car `late` seconds later (through the game's own PedalsIn). It
// says in which traffic and with which top speed such a team gets to the gate, and whether full gas all the way is worse than care.
// The marks were written down before the first run: temp/two-modes-marks.md, section 3. The robots' numbers below are not changed to reach one.
import { hashInts, Rng } from '../src/core/prng';
import { BLIND_BACK_MS, HEARTS } from '../src/game/copilot';
import { COME_BACK_M, speedBack } from '../src/game/lives';
import { PEDALS_HZ, PedalsIn, type Pedals } from '../src/game/pedals';
import { gateZ, startZ } from '../src/game/race';
import { Simulation, START_LANE, type SimInput } from '../src/game/simulation';
import { laneAt } from '../src/game/spikes';
import { carsInRange, isTrafficLevel, MODELS, OUR_LANE_INDEXES, setTrafficAmount, TRAFFIC_LEVELS, type TrafficCar, type TrafficLevel } from '../src/traffic/conveyor';
import { placeBack } from '../src/traffic/roomiest';
import { specOf } from '../src/vehicle/cars';
import { halfLength, halfWidth } from '../src/vehicle/shapes';
import { ROAD } from '../src/world/road';
import { newLaneGaps, steerToward, type LaneGaps } from './driver';

const DT = 1 / 60, STEP_MS = 1000 / 60;
/** One car for all teams (its engine and tyres are those of the tune, whatever its shape). */
const CAR = 'brz', HALF = halfLength(CAR), WIDE = halfWidth(CAR);

/** What the pedals do: `careful` brakes for what is in the lane, `hasty` looks late and leaves half the room, `full` is always full gas. */
export type Feet = 'careful' | 'hasty' | 'full';
export const FEET: readonly Feet[] = ['careful', 'hasty', 'full'];

export interface Setting {
  level: TrafficLevel; kmh: number; feet: Feet;
  /** From the foot to the car, s; how far away the gate is, km; and how many hard hits put the team out. */
  late: number; km: number; hearts: number;
}
/** One round. `cars`: how many of the hits were into (or by) a car of the traffic. Not arrived with hearts left: the time was up. */
export interface Round { arrived: boolean; seconds: number; km: number; hits: number; cars: number }

/** The road of round `index`: the same one for every setting and all pedals. */
export const seedOf = (index: number): number => 101 + 7 * index;

// ---------------------------------------------------------------- what both see

/** As far as one sees on Low, and in the mirror, m (the bodies in the physics end 120 m ahead: too near for this speed). */
const SEES = 250, MIRROR = 80;
/** A car stands in a lane when less than this is between its side and ours there, m. */
const SIDE = 0.25;
const seen: TrafficCar[] = [];

function note(g: LaneGaps, dz: number, half: number, speed: number): void {
  const gap = Math.abs(dz) - half - HALF;
  if (dz >= 0) { if (gap < g.aheadGap) { g.aheadGap = gap; g.aheadSpeed = speed; } } else if (gap < g.behindGap) { g.behindGap = gap; g.behindSpeed = speed; }
}

/** The nearest car before and behind us in each lane, by the timetable; one that signals is in both lanes. And the wrecks, where they are. */
function look(sim: Simulation, out: LaneGaps[]): void {
  for (const g of out) { g.aheadGap = g.behindGap = Infinity; g.aheadSpeed = g.behindSpeed = 0; }
  const { road, traffic } = sim, z = road.alongAt(sim.snapshot.carCurr.x, sim.worldZ()), n = carsInRange(sim.trafficSeed, sim.runTime, z - MIRROR, z + SEES, seen, OUR_LANE_INDEXES);
  for (let i = 0; i < n; i++) {
    const c = seen[i], m = MODELS[c.model], reach = m.width / 2 + WIDE + SIDE, to = c.offset + c.blink * 0.75 * ROAD.laneWidth;
    if (traffic.isDetached(c.id)) continue;
    for (let l = 0; l < ROAD.lanes; l++) { const mid = ROAD.laneOffset(l, -1); if (Math.abs(c.offset - mid) < reach || Math.abs(to - mid) < reach) note(out[l], c.z - z, m.length / 2, c.velocity); }
  }
  for (const e of traffic.entries.values()) {
    if (e.mode !== 'hit') continue;
    const at = e.curr.z + sim.physics.originZ, off = road.offsetAt(e.curr.x, at), dz = road.alongAt(e.curr.x, at) - z;
    if (dz > SEES || dz < -MIRROR) continue;
    for (let l = 0; l < ROAD.lanes; l++) if (Math.abs(off - ROAD.laneOffset(l, -1)) < ROAD.laneWidth / 2 + 1.5) note(out[l], dz, MODELS[e.model].length / 2, Math.max(0, (e.curr.z - e.prev.z) / DT)); // (it can lie across)
  }
}

/** Both look so often, ms, more or less. */
const LOOKS_MS = 250;

// ---------------------------------------------------------------- the one with the wheel

/** How well it drives, as in the trial of the police chase; and from what it has made up its mind to the wheel, ms. */
const SKILL = 0.6, REACTS_MS = 200;
/** It does not look further ahead than this, s; and nearer than this it is in a hurry and takes any lane one can get into. */
const THINKS = 5, HURRY = 1.5;
/** In the middle of its lane to this, m: only then it thinks of the next one. */
const IN_LANE = 0.9;
/** How fast it makes up for being beside the middle all the time (in a bend), 1/s, and how much at most, m. */
const LEAN = 0.5, LEAN_MOST = 1.2;

/** Seconds until we are at the car ahead, if we go at `v`. */
const until = (g: Readonly<LaneGaps>, v: number): number => Math.min(THINKS, Math.max(0, g.aheadGap) / Math.max(1, v - g.aheadSpeed));

class Wheel {
  lane = START_LANE;
  changes = 0;
  /** How far beside the middle of its lane it drives, in all and in how many steps. */
  beside = 0; steps = 0;
  private readonly gaps = newLaneGaps();
  private readonly rng: Rng;
  private readonly calm: number;
  private readonly pt = { x: 0, y: 0, z: 0 };
  private wants = START_LANE; private wantsAt = 0; private why = '';
  private next = 0;
  /** Until then it does not pay attention (nobody does all the time), ms. */
  private away = 0;
  private lean = 0;

  constructor(private readonly sim: Simulation, seed: number, private readonly log?: (line: string) => void) {
    this.rng = new Rng(hashInts(seed, 0xd00, 1));
    this.calm = 0.75 - 0.6 * SKILL + this.rng.range(-0.05, 0.05);
  }

  /** The car stands somewhere else. */
  again(lane: number, now: number): void { this.lane = this.wants = lane; this.next = now; this.away = Math.min(this.away, now); this.lean = 0; }

  control(now: number, out: SimInput): void {
    const { sim, pt } = this, s = sim.snapshot, q = s.carCurr, z = sim.worldZ(), v = Math.max(0, s.speed), off = sim.road.offsetAt(q.x, z);
    if (now >= this.next) { this.next = now + LOOKS_MS * this.rng.range(0.9, 1.1); this.think(now, v, off); }
    if (this.wants !== this.lane && now >= this.wantsAt) {
      this.log?.(`wheel: lane ${this.lane} to ${this.wants}, ${this.why}`);
      this.lane = this.wants; this.changes++;
    }
    const mid = ROAD.laneOffset(this.lane, -1), beside = off - mid;
    if (Math.abs(beside) < IN_LANE && v > 10) { this.lean = Math.max(-LEAN_MOST, Math.min(LEAN_MOST, this.lean - beside * LEAN * DT)); this.beside += Math.abs(beside); this.steps++; }
    sim.road.pointAt(z + Math.max(12, 0.65 * v), mid + this.lean, pt);
    out.steer = steerToward(q.x, z, q.qx, q.qy, q.qz, q.qw, pt.x, pt.z, 2.6);
  }

  /** Which lane. It has no brake: it goes where it takes longest to the next car, at the speed they have and at the one they could have. */
  private think(now: number, v: number, off: number): void {
    const { sim, gaps, rng } = this;
    if (now > this.away + 4000 && rng.next() < 0.012 * (1 - SKILL)) this.away = now + 600 + 900 * (1 - SKILL);
    if (now < this.away) return;
    look(sim, gaps);
    const top = Math.max(v, sim.car.spec.topSpeed), room = 3 + 5 * this.calm, hurry = until(gaps[this.lane], v) < HURRY, settled = Math.abs(off - ROAD.laneOffset(this.lane, -1)) < IN_LANE;
    let best = this.lane, most = -Infinity;
    for (const l of [this.lane, this.lane - 1, this.lane + 1]) {
      if (l < 0 || l >= ROAD.lanes || (l !== this.lane && !settled)) continue; // (one lane after the other)
      const g = gaps[l];
      if (l !== this.lane && (g.aheadGap < room + Math.max(0, v - g.aheadSpeed) * (hurry ? 0.35 : 1.5) || g.behindGap < room * 0.6 + Math.max(0, g.behindSpeed - v) * (hurry ? 0.5 : 2))) continue;
      const score = until(g, v) + until(g, top) + (l === this.lane ? 0.6 : 0) + rng.range(0, 0.4);
      if (score > most) { most = score; best = l; }
    }
    if (best === this.wants) return;
    this.wants = best; this.wantsAt = now + REACTS_MS;
    const own = gaps[this.lane];
    if (this.log) this.why = `${hurry ? 'in a hurry' : 'the better one'}: next car ${own.aheadGap.toFixed(0)} m ahead at ${(own.aheadSpeed * 3.6).toFixed(0)} km/h, there ${gaps[best].aheadGap.toFixed(0)} m`;
  }
}

// ---------------------------------------------------------------- the one with the pedals

/**
 * What a careful foot leaves to the car ahead: so much, m, and so much more for its speed, s, and for the closing speed, s (the foot is late); and
 * it takes speed off with about this much, m/s2. `share`: of all that a hasty one leaves this part. `looks`: ms between two looks; `bends`: so far ahead it looks for bends, s.
 */
const LEAVES = 5, FOLLOWS = 0.5, SPARE = 0.5, EASY = 5;
const KINDS = { careful: { share: 1, looks: LOOKS_MS, bends: 2.5 }, hasty: { share: 0.5, looks: 2 * LOOKS_MS, bends: 1 } } as const;
/** In a bend it goes as fast as makes this much push sideways, m/s2. */
const PUSH = 8;
/** The car is in a lane while its middle is nearer than this to the lane's, m; it drifts when it goes sideways faster than this, m/s, and gets to where that takes it in so long, s. */
const BODY = 2.2, DRIFTS = 0.4, SOON = 1;
/** Never slower than this for what is ahead, m/s: from a car that stands nobody can steer away. */
const CREEP = 3;

/** How fast one may be with `gap` m to a car that goes at `lead`. */
function mayGo(gap: number, lead: number): number {
  const free = gap - LEAVES - FOLLOWS * lead;
  return free <= 0 ? lead + 0.3 * free : lead + EASY * (Math.sqrt(SPARE * SPARE + (2 * free) / EASY) - SPARE);
}

interface Sent extends Pedals { at: number; seq: number }

class Foot {
  /** What it presses now; the car gets it `late` seconds later. */
  readonly now: Pedals = { throttle: 0, brake: 0, handbrake: false };
  readonly sent: Sent[] = [];
  brakings = 0;
  private readonly gaps = newLaneGaps();
  private readonly rng: Rng;
  private readonly way = { x: 0, z: 1 };
  private want = 0; private why = '';
  private next = 0; private seq = 0;
  private braked = -9999;

  constructor(private readonly sim: Simulation, seed: number, private readonly feet: Feet, private readonly late: number, private readonly log?: (line: string) => void) { this.rng = new Rng(hashInts(seed, 0xd00, 2)); }

  /** Every 1 / PEDALS_HZ s: press, and send it. `driving`: the car is on the road, not a wreck. */
  press(now: number, driving: boolean): void {
    const p = this.now, v = this.sim.snapshot.speed;
    if (this.feet === 'full') { p.throttle = 1; p.brake = 0; }
    else if (!driving) { p.throttle = p.brake = 0; this.next = now; }
    else {
      if (now >= this.next) { this.next = now + KINDS[this.feet].looks * this.rng.range(0.9, 1.1); this.think(this.feet, Math.max(0, v)); }
      p.throttle = v < this.want - 0.5 ? 1 : v < this.want + 0.5 ? 0.4 : 0;
      p.brake = v > this.want + 1.5 ? Math.min(1, 0.25 * (v - this.want)) : 0; // (never when it nearly stands: that is reverse)
      if (p.brake > 0) {
        if (now - this.braked > 1000) { this.brakings++; this.log?.(`pedals: brake at ${(v * 3.6).toFixed(0)} km/h, wants ${(this.want * 3.6).toFixed(0)}, ${this.why}`); }
        this.braked = now;
      }
    }
    this.seq = (this.seq + 1) & 0xffff;
    this.sent.push({ at: now + this.late * 1000, seq: this.seq, throttle: p.throttle, brake: p.brake, handbrake: false });
  }

  /** How fast it wants to be. It sees where the car is and where it drifts to, and nothing of what the other one has in mind. */
  private think(kind: 'careful' | 'hasty', v: number): void {
    const { sim, gaps } = this, { share, bends } = KINDS[kind], s = sim.snapshot, z = sim.worldZ(), off = sim.road.offsetAt(s.carCurr.x, z);
    let bend = 1e-5;
    for (let t = 0; t <= bends; t += 0.5) bend = Math.max(bend, Math.abs(sim.road.lateralBend(z + t * v)));
    this.want = Math.sqrt(PUSH / bend);
    if (this.log) this.why = 'a bend';
    look(sim, gaps);
    // (Sideways, to the left: that is to a faster lane.)
    const way = sim.road.tangent(z, this.way), side = s.velocity.x * way.z - s.velocity.z * way.x, drifts = Math.abs(side) > DRIFTS;
    for (let l = 0; l < ROAD.lanes; l++) {
      const g = gaps[l], rel = off - ROAD.laneOffset(l, -1), inside = Math.abs(rel) < BODY, comes = drifts && Math.abs(rel + side * SOON) < ROAD.laneWidth / 2;
      if ((!inside && !comes) || g.aheadGap === Infinity) continue;
      // On the way out of this lane, and out of it before we are there: no reason to brake.
      if (drifts && !comes && rel * side > 0) { const out = (BODY - Math.abs(rel)) / Math.abs(side); if (g.aheadGap - Math.max(0, v - g.aheadSpeed) * out - 2.5 * out * out > 2 * share) continue; }
      const may = Math.max(CREEP, mayGo(g.aheadGap / share, g.aheadSpeed));
      if (may >= this.want) continue;
      this.want = may;
      if (this.log) this.why = `${g.aheadGap.toFixed(0)} m to a car at ${(g.aheadSpeed * 3.6).toFixed(0)} km/h in lane ${l}${inside ? '' : ', where the car drifts'}`;
    }
  }
}

// ---------------------------------------------------------------- a round

/** A round is over after so many minutes, up to 5 km; a longer way has more. */
const GUARD_MIN = 8;
const SEND_STEPS = Math.round(60 / PEDALS_HZ);

/** One round on the road of `seed`. `log`: gets a line for everything that happens. */
export function ride(seed: number, set: Readonly<Setting>, log?: (line: string) => void): Round {
  // (The same object for everybody who asks: as it was again afterwards.)
  const spec = specOf(CAR, 'blind'), was = spec.topSpeed;
  spec.topSpeed = set.kmh / 3.6;
  try { return play(seed, set, log); } finally { spec.topSpeed = was; setTrafficAmount('normal'); }
}

const percent = (x: number): string => `${Math.round(100 * x)} %`;

function play(seed: number, set: Readonly<Setting>, log?: (line: string) => void): Round {
  const sim = new Simulation(1);
  try {
    sim.takeRoad(seed);
    sim.restartRun(seed, 0, CAR, { weather: 'clear', time: 'day' }, 'normal', 'blind', set.level);
    const s = sim.snapshot, from = startZ(0), gate = gateZ(set.km), most = 3600 * GUARD_MIN * Math.max(1, set.km / 5);
    const tell = log && ((line: string): void => log(`${sim.runTime.toFixed(1)} s, ${((sim.worldZ() - from) / 1000).toFixed(2)} km, ${(s.speed * 3.6).toFixed(0)} km/h | ${line}`));
    const wheel = new Wheel(sim, seed, tell), foot = new Foot(sim, seed, set.feet, set.late, tell), pedals = new PedalsIn();
    const legs: Pedals = { throttle: 0, brake: 0, handbrake: false }, input: SimInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, analog: true }, nothing: SimInput = { ...input };
    // `down`: steps until the car is back. `touched`: the step it last touched a car in, and whether that one came from behind.
    let hits = 0, cars = 0, down = 0, touched = -99, rear = false, hitZ = 0, hitV = 0, slow = 0;
    const over = (arrived: boolean, steps: number, km: number): Round => {
      tell?.(`${arrived ? 'at the gate' : hits >= set.hearts ? 'out' : 'the time is up'}: hits ${hits}, lanes changed ${wheel.changes}, braked ${foot.brakings} times, ${(slow / 60).toFixed(0)} s under 100 km/h after the first 15 s, ${(wheel.beside / Math.max(1, wheel.steps)).toFixed(2)} m beside the middle of the lane`);
      return { arrived, seconds: steps / 60, km, hits, cars };
    };
    for (let i = 0; i < most; i++) {
      const now = i * STEP_MS;
      if (i % SEND_STEPS === 0) foot.press(now, down === 0);
      while (foot.sent.length > 0 && foot.sent[0].at <= now + 0.01) { const p = foot.sent.shift()!; pedals.hear(p.seq, p.throttle, p.brake, p.handbrake, now); }
      if (down > 0) {
        sim.step(nothing);
        if (--down > 0) continue;
        const speed = speedBack(hitV), at = placeBack(sim.trafficSeed, sim.runTime, Math.max(from, hitZ - COME_BACK_M), speed, 0);
        sim.comeBack(at.z, ROAD.laneOffset(at.lane, -1), speed); wheel.again(at.lane, now); touched = -99;
        tell?.(`back on the road in lane ${at.lane}`);
        continue;
      }
      pedals.read(now, s.speed, legs);
      input.throttle = legs.throttle; input.brake = legs.brake; input.handbrake = legs.handbrake;
      wheel.control(now, input);
      sim.step(input);
      if (i > 900 && s.speed < 100 / 3.6) slow++;
      for (let k = 0; k < s.touchCount; k++) { const e = sim.traffic.entries.get(s.touches[k]); touched = i; rear = e !== undefined && e.curr.z < s.carCurr.z - 1.5; }
      const crash = s.crash;
      if (!crash) { if (sim.worldZ() >= gate) return over(true, i + 1, set.km); continue; }
      const car = i - touched < 10;
      hits++; if (car) cars++;
      hitZ = crash.pz; hitV = Math.hypot(crash.vx, crash.vz);
      if (tell) {
        const p = foot.now, off = sim.road.offsetAt(crash.px, crash.pz), aim = ROAD.laneOffset(wheel.lane, -1);
        tell(`HIT ${hits} at ${(hitV * 3.6).toFixed(0)} km/h: ${car ? (rear ? 'a car from behind' : 'into a car') : 'a wall, the rail or a wreck'} | wheel: in lane ${laneAt(off)}, goes for lane ${wheel.lane} (${(aim - off).toFixed(1)} m to the left), steers ${percent(input.steer)} | pedals: foot gas ${percent(p.throttle)}, brake ${percent(p.brake)}; at the car gas ${percent(legs.throttle)}, brake ${percent(legs.brake)}`);
      }
      if (hits >= set.hearts) return over(false, i + 1, (hitZ - from) / 1000);
      down = Math.round((BLIND_BACK_MS / 1000) * 60);
    }
    return over(false, most, (sim.worldZ() - from) / 1000);
  } finally { sim.dispose(); }
}

// ---------------------------------------------------------------- lines, and what they say together

/** The report of one setting: `rounds` by their index. Every round is in it (arrived:seconds:km:hits:into cars), so that parts add up and careful and full gas can be compared road by road. */
export function lineOf(set: Readonly<Setting>, rounds: ReadonlyMap<number, Round>): string {
  const list = [...rounds.values()], sum = (f: (r: Round) => number): number => list.reduce((n, r) => n + f(r), 0);
  return `DUO | ${set.level} | ${set.kmh} km/h | ${set.feet} | late ${set.late} | gate ${set.km} km | hearts ${set.hearts} | rounds ${list.length} | at the gate ${sum((r) => (r.arrived ? 1 : 0))} | hits ${sum((r) => r.hits)} | into cars ${sum((r) => r.cars)} | time up ${sum((r) => (!r.arrived && r.hits < set.hearts ? 1 : 0))} | seconds ${sum((r) => (r.arrived ? r.seconds : 0)).toFixed(2)} | km ${sum((r) => r.km).toFixed(3)} | each ${[...rounds].map(([i, r]) => `${i}=${r.arrived ? 1 : 0}:${r.seconds.toFixed(2)}:${r.km.toFixed(3)}:${r.hits}:${r.cars}`).join(' ')}`;
}

const LINE = /DUO \| (\w+) \| ([\d.]+) km\/h \| (\w+) \| late ([\d.]+) \| gate ([\d.]+) km \| hearts (\d+) \|.*\| each (.*)/;
const EACH = /(\d+)=([01]):([\d.]+):(-?[\d.]+):(\d+):(\d+)/g;

/** The marks' own trial, and the marks. */
const MARKED = { late: 0.2, km: 5, hearts: HEARTS, rounds: 60, levels: 4, speeds: 4 };
const AT_GATE = 60, WORSE = 15, NEAREST = 75, DULL = 0.3;

type Rounds = Map<number, Round>;
interface Row { level: TrafficLevel; kmh: number; feet: Record<Feet, Rounds> }
interface Group { late: number; km: number; hearts: number; rows: Map<string, Row> }

/** Who is first on the same road: 1 the first of the two, -1 the other one, 0 both at once. Whoever arrives is before whoever is out; of two who are out, whoever came further. */
function first(a: Readonly<Round>, b: Readonly<Round>): number {
  if (a.arrived !== b.arrived) return a.arrived ? 1 : -1;
  return a.arrived ? Math.sign(b.seconds - a.seconds) : Math.sign(a.km - b.km);
}

const arrivals = (r: Rounds): number => [...r.values()].filter((x) => x.arrived).length;
const hitsOf = (r: Rounds): number => [...r.values()].reduce((n, x) => n + x.hits, 0) / Math.max(1, r.size);
/** Points at the gate, of 100 (NaN: nobody has driven). */
const share = (r: Rounds): number => (100 * arrivals(r)) / r.size;

/** At the gate, hits a round, seconds of those who arrived. */
function said(r: Rounds): string {
  if (r.size === 0) return '- | - | -';
  const n = arrivals(r), seconds = [...r.values()].reduce((sum, x) => sum + (x.arrived ? x.seconds : 0), 0);
  return `${n} of ${r.size} (${share(r).toFixed(0)} %) | ${hitsOf(r).toFixed(2)} | ${n > 0 ? (seconds / n).toFixed(0) : '-'}`;
}

/** The lines of all parts (whatever stands between them) as tables, each mark as kept or missed, and the setting that the marks choose. */
export function addUp(lines: readonly string[]): string {
  const groups = new Map<string, Group>(), out: string[] = [];
  let read = 0, differ = 0;
  for (const line of lines) {
    const m = LINE.exec(line);
    if (!m) continue;
    const level = m[1], feet = FEET.find((f) => f === m[3]), kmh = Number(m[2]), late = Number(m[4]), km = Number(m[5]), hearts = Number(m[6]);
    if (!isTrafficLevel(level) || feet === undefined) continue;
    read++;
    const key = `${late} ${km} ${hearts}`, cell = `${level} ${kmh}`;
    const group: Group = groups.get(key) ?? { late, km, hearts, rows: new Map() };
    groups.set(key, group);
    const row: Row = group.rows.get(cell) ?? { level, kmh, feet: { careful: new Map(), hasty: new Map(), full: new Map() } };
    group.rows.set(cell, row);
    for (const e of m[7].matchAll(EACH)) {
      const r: Round = { arrived: e[2] === '1', seconds: Number(e[3]), km: Number(e[4]), hits: Number(e[5]), cars: Number(e[6]) }, index = Number(e[1]), old = row.feet[feet].get(index);
      if (old && (old.arrived !== r.arrived || old.seconds !== r.seconds || old.km !== r.km || old.hits !== r.hits)) differ++;
      row.feet[feet].set(index, r); // (the same part read twice counts once)
    }
  }
  if (read === 0) return 'No line that begins with DUO.';
  if (differ > 0) out.push(`WATCH OUT: ${differ} rounds are in here twice with different results. Two versions of the trial?`);
  const marked = (g: Group): boolean => g.late === MARKED.late && g.km === MARKED.km && g.hearts === MARKED.hearts;
  for (const g of [...groups.values()].sort((a, b) => Number(marked(b)) - Number(marked(a)) || a.km - b.km || a.hearts - b.hearts || a.late - b.late)) {
    const rows = [...g.rows.values()].sort((a, b) => TRAFFIC_LEVELS.indexOf(a.level) - TRAFFIC_LEVELS.indexOf(b.level) || a.kmh - b.kmh);
    out.push('', `Pedals ${g.late} s late, gate at ${g.km} km, ${g.hearts} hearts${marked(g) ? ': the trial of the marks' : ' (for comparison: the marks are for another trial)'}`, '');
    out.push('| Traffic | km/h | Careful at the gate | hits a round | s | Hasty at the gate | hits a round | s | Full gas at the gate | hits a round | s | Careful first | Full gas first | 1: careful 60 % | 2: full gas 15 worse | 3: careful first | 4: hits |');
    out.push(`|${'---|'.repeat(17)}`);
    const good: Row[] = [], third = new Set<Row>();
    let short = 0;
    for (const row of rows) {
      const { careful, hasty, full } = row.feet;
      let a = 0, b = 0, both = 0;
      for (const [i, r] of careful) { const o = full.get(i); if (!o) continue; both++; const f = first(r, o); if (f > 0) a++; else if (f < 0) b++; }
      // (Without rounds of both there is nothing to say; a hair of rounding must not decide.)
      const one = share(careful) >= AT_GATE - 1e-6, two = share(careful) - share(full) >= WORSE - 1e-6, three = 2 * a > both, mark = (known: boolean, kept: boolean): string => (known ? (kept ? 'kept' : 'missed') : '-');
      if (careful.size > 0 && full.size > 0 && one && two) good.push(row);
      if (both > 0 && three) third.add(row);
      if (marked(g) && (careful.size !== MARKED.rounds || full.size !== MARKED.rounds || both !== MARKED.rounds)) short++;
      out.push(`| ${row.level} | ${row.kmh} | ${said(careful)} | ${said(hasty)} | ${said(full)} | ${both > 0 ? `${a} of ${both}` : '-'} | ${both > 0 ? `${b} of ${both}` : '-'} | ${mark(careful.size > 0, one)} | ${mark(careful.size > 0 && full.size > 0, two)} | ${mark(both > 0, three)} | ${careful.size > 0 ? (hitsOf(careful) < DULL ? 'dull' : 'enough') : '-'} |`);
    }
    out.push('');
    if (marked(g) && (short > 0 || rows.length < MARKED.levels * MARKED.speeds)) out.push(`NOT COMPLETE: ${rows.length} of ${MARKED.levels * MARKED.speeds} settings are here, ${short} of them without ${MARKED.rounds} rounds of careful and of full gas on the same roads.`);
    if (good.length === 0) { out.push(`No setting keeps marks 1 and 2${marked(g) ? ': stop and ask the owner.' : '.'}`); continue; }
    const far = (r: Row): number => Math.abs(share(r.feet.careful) - NEAREST), least = Math.min(...good.map(far)), name = (r: Row): string => `${r.level} at ${r.kmh} km/h (careful ${share(r.feet.careful).toFixed(0)} %, full gas ${share(r.feet.full).toFixed(0)} %, mark 3 ${third.has(r) ? 'kept' : 'MISSED'}, ${hitsOf(r.feet.careful).toFixed(2)} hits a round)`;
    out.push(`Keep marks 1 and 2: ${good.map((r) => `${r.level} ${r.kmh}`).join(', ')}.`, `Nearest to ${NEAREST} % at the gate${marked(g) ? ', so the marks choose' : ''}: ${good.filter((r) => far(r) < least + 1e-6).map(name).join('; or as near: ')}.`);
  }
  return out.join('\n');
}
