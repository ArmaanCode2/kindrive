// The crash director (P4): own crashes (solo and driving) spawn ragdolls with the room's seed and start the
// ragdoll camera; claims go out before the crash of the same step; remote crashes and claims take effect
// on this client's timeline (ragdolls, ghost wrecks, schedule); riders of a crashed car get their own
// ragdoll camera. B's simulation and the session are fakes here.
import { beforeEach, describe, expect, it } from 'vitest';
import { CrashDirector, type CrashFeedback, type CrashNet, type DirectorContext } from '../../src/game/crashDirector';
import type { CrashSim, NewHit, RagdollState, SimCrash, WorldPose } from '../../src/game/crashPorts';
import { ejectSeed } from '../../src/game/eject';
import { copyClaimEvent, copyCrashEvent, newClaimEvent, newCrashEvent, TimelineQueue } from '../../src/game/runEvents';
import { newWorldPose } from '../../src/game/crashPorts';
import { ghostWreckPose } from '../../src/render/ghostWreck';
import { CRASH_MENU_DELAY_MS, RESULTS_DELAY_MS, type BodyMotion, type BodyState, type CrashReport } from '../../src/net/protocol';
import { carsInRange, type TrafficCar } from '../../src/traffic/conveyor';

const body = (over: Partial<BodyState> = {}): BodyState => ({
  px: 1, py: 0.6, pz: 900, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 25, wx: 0, wy: 0, wz: 0, ...over,
});
const report = (over: Partial<CrashReport> = {}): CrashReport => ({ ...body(), dx: 0, dy: 0, dz: 1, ...over });

const AFTER: BodyMotion = { vx: 0, vy: 0, vz: 5, wy: 0 };

class FakeSim implements CrashSim {
  crashState: SimCrash | null = null;
  hit = 0;
  hits: NewHit[] = [];
  ragdolls: RagdollState[] = [];
  readonly log: string[] = [];
  private nextId = 1;
  /** Seats that get no ragdoll (no road collision there). */
  skipSeats = new Set<number>();
  /** Spawned ragdolls go here until the test lists them (as if the snapshot showed them a step later). */
  listLater = false;
  readonly unlisted: RagdollState[] = [];
  crash(): SimCrash | null { return this.crashState; }
  hardHit(): number { return this.hit; }
  newHitCount(): number { return this.hits.length; }
  newHit(i: number): NewHit { return this.hits[i]; }
  ragdollCount(): number { return this.ragdolls.length; }
  ragdoll(i: number): RagdollState { return this.ragdolls[i]; }
  /** The `own` flag of every ejection, in order. */
  readonly owns: boolean[] = [];
  ejectOccupants(crash: CrashReport, seed: number, seats: number[], own: boolean): number[] {
    this.log.push(`eject ${crash.pz} ${seed} [${seats.join(',')}]`);
    this.owns.push(own);
    const ids: number[] = [];
    for (const seat of seats) {
      if (this.skipSeats.has(seat)) continue;
      const id = this.nextId++;
      ids.push(id);
      (this.listLater ? this.unlisted : this.ragdolls).push({ id, seat, parts: [] });
    }
    return ids;
  }
  releaseRagdoll(id: number): void { this.log.push(`release ${id}`); }
  setRagdollCap(n: number): void { this.log.push(`cap ${n}`); }
  setFollowedRagdoll(id: number): void { this.log.push(`follow ${id}`); }
  hostRagdolls(z: number): void { this.log.push(`host ${z}`); }
  stepRagdolls(): void {}
  applyClaim(id: number): void { this.log.push(`applyClaim ${id}`); }
  /** Traffic cars this simulation has hit itself. */
  readonly offSchedule = new Set<number>();
  isOffSchedule(id: number): boolean { return this.offSchedule.has(id); }
  /** Where wrecks are now (id: traffic car, -1 our own). */
  readonly wrecks = new Map<number, BodyState>();
  wreckPose(id: number, out: BodyState): boolean { const w = this.wrecks.get(id); if (w) Object.assign(out, { ...w, vx: out.vx, vy: out.vy, vz: out.vz }); return !!w; }
  wreckMotion(id: number, out: BodyState): void { const w = this.wrecks.get(id)!; out.vx = w.vx; out.vy = w.vy; out.vz = w.vz; }
}

let sim: FakeSim;
let sent: string[];
let feedback: string[];
let crashes: TimelineQueue<ReturnType<typeof newCrashEvent>>;
let claims: TimelineQueue<ReturnType<typeof newClaimEvent>>;
let director: CrashDirector;
let wreckNews: TimelineQueue<ReturnType<typeof newClaimEvent>>;
let undone: number[];
let gone: number[], backSince: Record<number, number>;
const drawn = new Map<number, WorldPose>();

let reportedAfter: BodyMotion | null = null;
const net: CrashNet = {
  reportCrash: (runMs, state, after) => {
    sent.push(`crash ${runMs} ${state.pz}`);
    reportedAfter = after;
  },
  sendClaim: (id, runMs) => {
    sent.push(`claim ${id} ${runMs}`);
    return true;
  },
  sendWreck: (id, runMs, state) => {
    sent.push(`wreck ${id} ${runMs} ${state.pz.toFixed(1)}`);
    return true;
  },
};
const fb: CrashFeedback = {
  hardHit: (dv) => feedback.push(`hit ${dv}`),
  ownCrash: (_c, seed) => feedback.push(`own crash ${seed}`),
  remoteCrash: (car, _s, seed) => feedback.push(`remote crash ${car} ${seed}`),
  ragdollOf: (id, player) => feedback.push(`ragdoll ${id} is ${player}`),
  rideUndone: () => feedback.push('ride undone'),
  wreckGone: () => feedback.push('puff'),
};

const SEED = 4242;
const ctx = (over: Partial<DirectorContext> = {}): DirectorContext => ({
  solo: false, you: 1, runSeed: SEED, runActive: true, ownSeats: [0], ownOccupants: [1], net, events: { gone, backSince: (slot: number) => backSince[slot] ?? Number.NEGATIVE_INFINITY, crashes, claims, wrecks: wreckNews, undone },
  wreckModel: (s, t, rest, out, model) => ghostWreckPose(s, t, null, out, rest, null, model),
  carOf: () => 'brz', lastDrawnPose: (slot, out) => {
    const p = drawn.get(slot);
    if (!p) return false;
    Object.assign(out, p);
    return true;
  },
  ...over,
});

function pushCrash(car: number, runMs: number, occupants: number[], seats: number[], past = false, again = false): void {
  const rec = crashes.push(runMs)!;
  copyCrashEvent({ car, at: 0, runMs, seed: 99, state: report(), occupants, seats }, rec);
  rec.past = past;
  rec.again = again;
}
function pushClaim(id: number, by: number, runMs: number, state = body()): void {
  copyClaimEvent({ id, by, at: 0, runMs, state }, claims.push(runMs)!);
}

beforeEach(() => {
  sim = new FakeSim();
  sent = [];
  feedback = [];
  drawn.clear();
  crashes = new TimelineQueue(16, newCrashEvent);
  wreckNews = new TimelineQueue(8, newClaimEvent);
  claims = new TimelineQueue(256, newClaimEvent);
  undone = [];
  gone = [];
  backSince = {};
  director = new CrashDirector(sim, fb);
});

describe('own crash', () => {
  it('multiplayer driver: ejects the occupied seats with the room seed, reports it and follows the own ragdoll', () => {
    sim.crashState = { ...report({ pz: 1500 }), runMs: 12_345, after: AFTER };
    director.afterStep(1000, ctx({ ownSeats: [0, 1, 3], ownOccupants: [1, 4, 6] }));
    const seed = ejectSeed(SEED, 1, 12_345);
    expect(sim.log[0]).toBe(`eject 1500 ${seed} [0,1,3]`);
    expect(sim.owns).toEqual([true]); // our own crash: these ragdolls may hit cars
    expect(sent).toEqual(['crash 12345 1500']);
    // Each ragdoll is told whose body it is, by its seat (the fake lists them at once).
    expect(feedback).toEqual(['ragdoll 1 is 1', 'ragdoll 2 is 4', 'ragdoll 3 is 6', `own crash ${seed}`]);
    expect(director.flow.phase).toBe('ragdoll');
    expect(director.flow.source).toBe('drive');
    director.frame(1016, 12_400, ctx());
    expect(director.flow.ragdollId).toBe(1); // seat 0's ragdoll
    expect(sim.log).toContain('follow 1');
  });

  it('only once per run (the crash stays set in the snapshot)', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx());
    director.afterStep(16, ctx());
    expect(sim.log.filter((l) => l.startsWith('eject'))).toHaveLength(1);
    expect(sent.filter((s) => s.startsWith('crash'))).toHaveLength(1);
  });

  it('opens the crash menu CRASH_MENU_DELAY_MS later, while the run goes on', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx());
    expect(director.frame(CRASH_MENU_DELAY_MS - 1, 5000, ctx())).toBe('none');
    expect(director.frame(CRASH_MENU_DELAY_MS, 5000, ctx())).toBe('openMenu');
  });

  it('solo: seat 0 with the run traffic seed, nothing sent, the result after RESULTS_DELAY_MS', () => {
    sim.crashState = { ...report({ pz: 820 }), runMs: 30_000, after: AFTER };
    director.afterStep(0, ctx({ solo: true, you: 0, net: null, events: null }));
    expect(sim.log[0]).toBe(`eject 820 ${ejectSeed(SEED, 0, 30_000)} [0]`);
    expect(sent).toEqual([]);
    expect(director.soloDistance).toBe(800); // from RUN_START_Z
    expect(director.frame(RESULTS_DELAY_MS, 30_000, ctx({ solo: true, you: 0, net: null, events: null }))).toBe('showResults');
  });

  it('hard hits give feedback but no crash', () => {
    sim.hit = 6.5;
    director.afterStep(0, ctx());
    expect(feedback).toEqual(['hit 6.5']);
    expect(director.flow.crashed).toBe(false);
  });

  it('claims what we hit (paced), and a claim of the crash step goes out before the crash', () => {
    sim.hits = [{ id: 31, state: body() }];
    sim.crashState = { ...report(), runMs: 7000, after: AFTER };
    director.afterStep(0, ctx(), 7000);
    expect(sent).toEqual(['claim 31 7000', 'crash 7000 900']);
  });

  it('the crash step sends every waiting claim before the crash, even with the pacing window full', () => {
    sim.hits = [1, 2, 3, 4, 5, 6].map((id) => ({ id, state: body() }));
    director.afterStep(0, ctx(), 6000);
    expect(sent).toHaveLength(4); // paced at CLAIM_SEND_PER_SECOND
    sim.hits = [{ id: 7, state: body() }];
    sim.crashState = { ...report(), runMs: 6016, after: AFTER };
    director.afterStep(16, ctx(), 6016);
    expect(sent).toEqual([
      'claim 1 6000', 'claim 2 6000', 'claim 3 6000', 'claim 4 6000', 'claim 5 6000', 'claim 6 6000', 'claim 7 6016', 'crash 6016 900',
    ]);
  });

  it('solo hits are not claimed (there is no room)', () => {
    sim.hits = [{ id: 31, state: body() }];
    director.afterStep(0, ctx({ solo: true, net: null, events: null }), 100);
    expect(sent).toEqual([]);
  });

  it('our own crash event from the room spawns nothing more', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx());
    pushCrash(1, 5000, [1], [0]);
    director.frame(16, 5100, ctx());
    expect(sim.log.filter((l) => l.startsWith('eject'))).toHaveLength(1);
    expect(director.wrecks.hasPlayer(1)).toBe(false);
  });
});

describe('the motion after the impact', () => {
  const after: BodyMotion = { vx: 1, vy: 0, vz: 20, wy: 3 };

  it('goes out with our crash', () => {
    sim.crashState = { ...report(), runMs: 5000, after };
    director.afterStep(0, ctx());
    expect(reportedAfter).toEqual(after);
  });

  it('carries the ghost wreck of a remote crash (head-on: without it the wreck stops at once)', () => {
    const rest = (a?: BodyMotion): number => {
      const c = crashes.push(5000)!;
      copyCrashEvent({ car: 0, at: 0, runMs: 5000, seed: 99, state: report(), after: a, occupants: [0], seats: [0] }, c);
      director.frame(500, 5000, ctx());
      const out = newWorldPose();
      director.wrecks.playerPose(0, 15_000, 10_000, (s, t, h, o) => ghostWreckPose(s, t, null, o, h), out);
      director.resetRun();
      return out.pz - 900;
    };
    expect(rest(after)).toBeGreaterThan(10);
    expect(rest()).toBeLessThan(3);
    expect(rest(after)).toBeGreaterThan(10); // pooled records: the one without it left nothing behind
  });
});

describe('remote crashes on the timeline', () => {
  it('waits for the timeline, then ejects the car occupants with the event seed and starts a ghost wreck', () => {
    drawn.set(2, { ...newWorldPose(), pz: 904 });
    pushCrash(2, 8000, [2, 5], [0, 2]);
    director.frame(0, 7999, ctx());
    expect(sim.log).toEqual([]);
    director.frame(16, 8000, ctx());
    expect(sim.log).toEqual(['eject 900 99 [0,2]']);
    expect(sim.owns).toEqual([false]); // a remote crash's ragdolls never collide with cars
    expect(director.wrecks.hasPlayer(2)).toBe(true);
    expect(feedback).toEqual(['ragdoll 1 is 2', 'ragdoll 2 is 5', 'remote crash 2 99']);
    expect(director.flow.crashed).toBe(false); // not our car
  });

  it('a rider of the crashed car gets the camera on their own ragdoll, then the menu', () => {
    pushCrash(0, 8000, [0, 1], [0, 3]);
    director.frame(500, 8100, ctx({ you: 1 }));
    // Our seat first: under the ragdoll cap the simulation spawns only a prefix, and ours must be in it.
    expect(sim.log).toContain('eject 900 99 [3,0]');
    expect(director.flow.source).toBe('ride');
    expect(director.flow.seat).toBe(3);
    expect(director.flow.car).toBe(0); // the view stays on that car while the camera is on the ragdoll
    director.frame(516, 8116, ctx({ you: 1 }));
    expect(director.flow.ragdollId).toBe(1); // the seat-3 ragdoll (spawned first)
    expect(director.frame(500 + CRASH_MENU_DELAY_MS, 9000, ctx({ you: 1 }))).toBe('openMenu');
  });

  it('crashed driver rides, then the host crashes: the ragdoll camera and the crash menu again', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx({ you: 1 }));
    director.frame(CRASH_MENU_DELAY_MS, 5100, ctx({ you: 1 }));
    director.leaveCamera(); // rides with driver 4 in seat 2
    pushCrash(4, 20_000, [4, 1], [0, 2]);
    director.frame(10_000, 20_000, ctx({ you: 1 }));
    expect(director.flow.source).toBe('ride');
    expect(director.flow.cameraOnRagdoll).toBe(true);
    expect(director.flow.crashed).toBe(true);
    director.frame(10_016, 20_016, ctx({ you: 1 }));
    expect(director.flow.ragdollId).toBeGreaterThan(0);
    expect(director.frame(10_000 + CRASH_MENU_DELAY_MS, 23_000, ctx({ you: 1 }))).toBe('openMenu');
  });

  it('a rider whose ragdoll could not spawn still gets the menu (camera stays on the wreck)', () => {
    sim.skipSeats.add(3);
    pushCrash(0, 8000, [0, 1], [0, 3]);
    director.frame(0, 8100, ctx({ you: 1 }));
    director.frame(16, 8116, ctx({ you: 1 }));
    expect(director.flow.ragdollId).toBe(-1);
    expect(director.frame(CRASH_MENU_DELAY_MS, 9000, ctx({ you: 1 }))).toBe('openMenu');
  });
});

describe('a crash taken back (P5: the direct copy the room changed or never confirmed)', () => {
  it('its ragdolls and its wreck go; other crashes stay', () => {
    pushCrash(2, 8000, [2, 5], [0, 2]);
    pushCrash(3, 8000, [3], [0]);
    director.frame(0, 8000, ctx());
    sim.log.length = 0;
    undone.push(2);
    director.frame(16, 8016, ctx());
    expect(sim.log.filter((l) => l.startsWith('release'))).toEqual(['release 1', 'release 2']);
    expect(undone).toEqual([]);
    expect(director.wrecks.hasPlayer(2)).toBe(false);
    expect(director.wrecks.hasPlayer(3)).toBe(true);
    undone.push(2, 4); // nothing left of the one, never anything of the other
    director.frame(32, 8032, ctx());
    expect(sim.log.filter((l) => l.startsWith('release'))).toHaveLength(2);
  });

  it('the room\'s version plays in its place, without a second bang', () => {
    pushCrash(2, 8000, [2, 5], [0, 2]);
    director.frame(0, 8000, ctx());
    feedback.length = 0;
    undone.push(2);
    pushCrash(2, 7990, [2], [0], false, true);
    director.frame(16, 8016, ctx());
    expect(sim.log.filter((l) => l.startsWith('eject'))).toEqual(['eject 900 99 [0,2]', 'eject 900 99 [0]']);
    expect(director.wrecks.hasPlayer(2)).toBe(true);
    expect(feedback).toEqual(['ragdoll 3 is 2']);
  });

  it('a rider of that car is back in it: no ragdoll camera, no menu', () => {
    pushCrash(0, 8000, [0, 1], [0, 3]);
    director.frame(500, 8000, ctx({ you: 1 }));
    expect(director.flow.cameraOnRagdoll).toBe(true);
    undone.push(0);
    director.frame(516, 8016, ctx({ you: 1 }));
    expect(director.flow.crashed).toBe(false);
    expect(feedback).toContain('ride undone'); // (the game closes a crash menu that is open)
    expect(sim.log.at(-1)).toBe('follow -1');
    expect(director.frame(500 + CRASH_MENU_DELAY_MS, 11_000, ctx({ you: 1 }))).toBe('none');
  });

  it('a driver who crashed before and rides now stays crashed when the ride\'s crash is taken back', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx({ you: 1 }));
    director.leaveCamera();
    pushCrash(4, 20_000, [4, 1], [0, 2]);
    director.frame(10_000, 20_000, ctx({ you: 1 }));
    undone.push(4);
    director.frame(10_016, 20_016, ctx({ you: 1 }));
    expect(director.flow.phase).toBe('watching');
    expect(director.flow.crashed).toBe(true);
    pushCrash(4, 30_000, [4, 1], [0, 2]); // and the real one, later, throws us as usual
    director.frame(20_000, 30_000, ctx({ you: 1 }));
    expect(director.flow.cameraOnRagdoll).toBe(true);
  });
});

describe('joining or reloading in the middle of a run', () => {
  it('a crash from before we came leaves its wreck, but throws nobody and makes no noise', () => {
    pushCrash(0, 20_000, [0, 1], [0, 1], true);
    director.frame(500, 20_010, ctx()); // however short ago: a viewer's timeline starts seconds behind the present
    expect(sim.log.filter((l) => l.startsWith('eject'))).toEqual([]);
    expect(feedback).toEqual([]);
    expect(director.flow.phase).toBe('none'); // we rode in it before the reload: no crash camera now
    expect(director.wrecks.hasPlayer(0)).toBe(true);
  });

  it('a crash we hear of late, though we were there, still throws everybody (and us, riding in it)', () => {
    pushCrash(0, 20_000, [0, 1], [0, 1]); // the driver's link was down when they crashed: it came 6 s later
    director.frame(500, 26_000, ctx());
    expect(sim.log.filter((l) => l.startsWith('eject'))).toHaveLength(1);
    expect(director.flow.crashed).toBe(true);
    expect(director.wrecks.hasPlayer(0)).toBe(true);
  });

  it('our own wreck of before the reload is there too', () => {
    for (const past of [true, false]) { // told by the room, or only now by us (the crash went out after the reload)
      pushCrash(1, 20_000, [1], [0], past);
      director.frame(500, 20_010, ctx());
      expect(director.wrecks.hasPlayer(1)).toBe(true);
      expect(sim.log.filter((l) => l.startsWith('eject'))).toEqual([]);
      director.resetRun();
    }
  });

  it('our own crash, told again after a reconnect, changes nothing', () => {
    sim.crashState = { ...report(), runMs: 20_000, after: AFTER };
    director.afterStep(0, ctx());
    pushCrash(1, 20_000, [1], [0], true);
    director.frame(500, 60_000, ctx());
    expect(director.wrecks.hasPlayer(1)).toBe(false);
  });

  it('a car we hit before the reload is a wreck, though this simulation never saw the hit', () => {
    const cars: TrafficCar[] = [];
    carsInRange(SEED, 20, 700, 1500, cars);
    pushClaim(cars[0].id, 1, 20_000);
    director.frame(500, 60_000, ctx());
    expect(sim.log).toContain(`applyClaim ${cars[0].id}`);
    expect(director.wrecks.trafficAt(0).own).toBe(false); // so it is drawn while we drive
  });
});

describe('claims by others', () => {
  it('apply on the timeline: schedule, hidden id and a ghost wreck with the scheduled model', () => {
    const cars: TrafficCar[] = [];
    const n = carsInRange(SEED, 10, 0, 2000, cars);
    expect(n).toBeGreaterThan(0);
    const target = cars[0];
    pushClaim(target.id, 0, 10_000);
    director.frame(0, 9_999, ctx());
    expect(director.wrecks.isClaimed(target.id)).toBe(false);
    director.frame(16, 10_000, ctx());
    expect(sim.log).toEqual([`applyClaim ${target.id}`]);
    expect(director.wrecks.isClaimed(target.id)).toBe(true);
    const w = director.wrecks.trafficAt(0);
    expect([w.model, w.colorIndex]).toEqual([target.model, target.colorIndex]);
    expect(w.own).toBe(false);
  });

  it('our own accepted claim becomes a ghost too (for when we watch), without releasing our physics wreck', () => {
    sim.offSchedule.add(4242); // we hit it
    pushClaim(4242, 1, 10_000); // by us (you = 1)
    director.frame(0, 10_000, ctx({ you: 1 }));
    expect(sim.log).toEqual([]); // no applyClaim: it would release the wreck we simulate
    expect(director.wrecks.isClaimed(4242)).toBe(true);
    expect(director.wrecks.trafficAt(0).own).toBe(true);
  });
});

describe('a new run', () => {
  it('reset forgets the crash, the wrecks, the claims and the followed ragdoll', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    director.afterStep(0, ctx());
    director.frame(16, 5000, ctx());
    sim.log.length = 0;
    director.resetRun();
    expect(director.flow.crashed).toBe(false);
    expect(sim.log).toContain('follow -1');
    sim.crashState = { ...report(), runMs: 9000, after: AFTER };
    director.afterStep(100, ctx());
    expect(sim.log.filter((l) => l.startsWith('eject'))).toHaveLength(1);
  });
});

describe('ragdoll owners', () => {
  it('waits until the snapshot lists a ragdoll, then names its player by seat (fewer ids than seats too)', () => {
    sim.skipSeats.add(1); // seat 1 got no ragdoll
    sim.listLater = true; // the simulation lists new ragdolls a step later
    pushCrash(3, 8000, [3, 4, 7], [0, 1, 2]);
    director.frame(0, 8000, ctx());
    expect(feedback.filter((f) => f.startsWith('ragdoll'))).toEqual([]);
    sim.ragdolls.push(...sim.unlisted.splice(0));
    director.frame(16, 8016, ctx());
    expect(feedback.filter((f) => f.startsWith('ragdoll'))).toEqual(['ragdoll 1 is 3', 'ragdoll 2 is 7']);
    director.frame(32, 8032, ctx());
    expect(feedback.filter((f) => f.startsWith('ragdoll'))).toHaveLength(2); // once each
  });

  it('tells the others where our wreck really is when their picture is off, and takes over what others tell', () => {
    const c = ctx();
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    sim.wrecks.set(-1, body({ pz: 900, vz: 5 }));
    director.afterStep(0, c, 5000);
    sim.crashState = null; sent.length = 0;
    sim.wrecks.set(-1, body({ pz: 910, vz: 3 })); // the formula has it at about 901 by now
    for (let ms = 5000; ms <= 5600; ms += 1000 / 60) director.afterStep(ms, c, ms);
    // At once where it is; and once more that it lies still there.
    expect(sent.filter((x) => x.startsWith('wreck'))).toEqual([expect.stringMatching(/^wreck -1 50\d\d(\.\d+)? 910\.0$/), expect.stringMatching(/^wreck -1 53\d\d(\.\d+)? 910\.0$/)]);
    expect(sent).toHaveLength(2);
    pushCrash(3, 6000, [3], [0]);
    director.frame(100, 6000, c);
    copyClaimEvent({ id: -1, by: 3, at: 0, runMs: 6500, state: body({ pz: 940, vz: 0 }) }, wreckNews.push(6500)!);
    const out = newWorldPose();
    director.frame(600, 6400, c); director.wrecks.playerPose(3, 6400, 600, c.wreckModel, out); expect(out.pz).toBeLessThan(935);
    director.frame(700, 6500, c); director.wrecks.playerPose(3, 9000, 3200, c.wreckModel, out); expect(out.pz).toBe(940);
  });
});

describe('back on the road (endless respawns)', () => {
  it('the wrecks of who is back go at that moment of our time, those of others stay', () => {
    pushClaim(50, 2, 7000); pushClaim(51, 3, 7000);
    backSince[2] = 11_000;
    backSince[2] = Number.NEGATIVE_INFINITY;
    director.frame(0, 8000, ctx());
    expect(director.wrecks.trafficCount).toBe(2);
    backSince[2] = 11_000;
    director.frame(16, 11_000, ctx());
    expect(director.wrecks.trafficCount).toBe(1);
    expect(director.wrecks.trafficAt(0).id).toBe(51);
  });

  it('a wreck goes in a puff when its car is back, but not when the crash of a later life never was', () => {
    pushCrash(2, 8000, [2], [0]); director.frame(0, 8000, ctx());
    backSince[2] = 11_500; undone.push(2); feedback.length = 0;
    director.frame(16, 11_500, ctx());
    expect(feedback).toEqual(['puff']);
    pushCrash(2, 20_000, [2], [0]); director.frame(32, 20_000, ctx());
    undone.push(2); feedback.length = 0;
    director.frame(48, 20_600, ctx());
    expect([feedback, director.wrecks.hasPlayer(2)]).toEqual([[], false]);
  });

  it('a wreck that makes room for a newer one goes when the room says so: a friend\'s in a puff, our own out of our simulation too', () => {
    const ids = () => Array.from({ length: director.wrecks.trafficCount }, (_, i) => director.wrecks.trafficAt(i).id).sort((a, b) => a - b);
    for (let i = 0; i < 40; i++) { sim.offSchedule.add(500 + i); pushClaim(100 + i, 2, 7000 + i); pushClaim(500 + i, 1, 7000 + i); }
    pushClaim(900, 3, 7000);
    director.frame(0, 8000, ctx());
    expect(director.wrecks.trafficCount).toBe(81); // (it does not guess which)
    for (let i = 0; i < 8; i++) gone.push(100 + i, 500 + i);
    director.frame(16, 8016, ctx());
    expect(gone).toEqual([]);
    expect(ids()).toEqual([...Array.from({ length: 32 }, (_, i) => 108 + i), ...Array.from({ length: 32 }, (_, i) => 508 + i), 900]);
    expect(feedback.filter((f) => f === 'puff')).toHaveLength(8);
    expect(sim.log.filter((l) => l.startsWith('applyClaim 5'))).toEqual(Array.from({ length: 8 }, (_, i) => `applyClaim ${500 + i}`));
    for (let i = 0; i < 40; i++) expect([director.wrecks.isClaimed(100 + i), director.wrecks.isClaimed(500 + i)]).toEqual([true, true]); // (none is on the schedule again)
  });

  it('cars that left the schedule before we came are taken off ours, not before the start of the run on this page, which puts every car back', () => {
    gone.push(7, 8);
    director.frame(0, Number.NaN, ctx()); // (the run is not on this page yet)
    expect([sim.log.filter((l) => l.startsWith('applyClaim')), gone]).toEqual([[], [7, 8]]);
    director.resetRun();
    director.frame(16, 8016, ctx());
    expect(sim.log.filter((l) => l.startsWith('applyClaim'))).toEqual(['applyClaim 7', 'applyClaim 8']);
    expect([director.wrecks.isClaimed(7), director.wrecks.trafficCount]).toEqual([true, 0]);
  });

  it('what our wreck slides into is not claimed: the room would refuse it', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    sim.hits = [{ id: 5, state: body() }];
    director.afterStep(0, ctx(), 5000);
    sim.hits = [{ id: 6, state: body() }];
    director.afterStep(16, ctx(), 5016);
    director.frame(2000, 7000, ctx());
    expect(sent.filter((l) => l.startsWith('claim'))).toEqual(['claim 5 5000']);
  });

  it('alone with endless respawns there is no result to show after a crash', () => {
    sim.crashState = { ...report(), runMs: 5000, after: AFTER };
    const solo = ctx({ solo: true, you: 0, net: null, events: null, runActive: false, comesBack: true });
    director.afterStep(0, solo);
    expect(director.frame(60_000, 65_000, solo)).toBe('none');
    director.comeBack(0);
    expect(director.flow.crashed).toBe(false);
  });
});
