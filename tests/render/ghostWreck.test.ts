// Ghost wrecks (P4): the pure coasting model a crashed or claimed car follows on the screens that don't
// simulate it. Closed form in t, so any playback time gives the same pose.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyState, CrashReport } from '../../src/net/protocol';
import {
  bodyStateToRender, crashWreckStart, GHOST_OPACITY, ghostWreckPose, ghostWreckRestTime, GhostWreckView, newBodyState,
  playerKind, PLAYER_REST_HEIGHT, trafficRestHeight, WRECK_SETTLE_S,
} from '../../src/render/ghostWreck';
import { PAINTS } from '../../src/render/paints';
import { PALETTE } from '../../src/traffic/trafficRenderer';
import { BODY_ORIGIN_HEIGHT } from '../../src/game/simulation';
import { MODELS } from '../../src/traffic/conveyor';
import { SHAPES } from '../../src/vehicle/shapes';
import { BARRIER_WALLS } from '../../src/world/chunkGeometry';
import { Road, ROAD } from '../../src/world/road';
import { LOOKS } from '../../src/render/carModel';
import { CAR_IDS } from '../../src/vehicle/cars';
import { allCars } from '../allCars';

await allCars();

const state = (o: Partial<BodyState>): BodyState => ({ ...newBodyState(), ...o });
const flat = () => 0;
const hills = (z: number) => 3 * Math.sin(z / 40) + 0.5 * Math.sin(z / 7);
const quatLen = (s: BodyState) => Math.hypot(s.qx, s.qy, s.qz, s.qw);
/** Car's up axis (local +Y) in world space. */
const upY = (s: BodyState) => 1 - 2 * (s.qx * s.qx + s.qz * s.qz);
/** Heading angle of the car's forward (+Z) axis, about +Y. */
const heading = (s: BodyState) => Math.atan2(2 * (s.qx * s.qz + s.qw * s.qy), 1 - 2 * (s.qx * s.qx + s.qy * s.qy));
const hspeed = (s: BodyState) => Math.hypot(s.vx, s.vz);

describe('ghostWreckPose', () => {
  const start = state({ px: 2, py: PLAYER_REST_HEIGHT, pz: 1000, vx: 3, vz: 28, wy: 1.5 });

  it('returns the start state at t = 0 (and before it)', () => {
    const out = newBodyState();
    for (const t of [0, -0.5]) {
      ghostWreckPose(start, t, flat, out);
      expect(out.px).toBeCloseTo(start.px, 9);
      expect(out.py).toBeCloseTo(start.py, 9);
      expect(out.pz).toBeCloseTo(start.pz, 9);
      expect(out.qw).toBeCloseTo(1, 9);
      expect(out.vz).toBeCloseTo(start.vz, 9);
      expect(out.wy).toBeCloseTo(start.wy, 9);
    }
  });

  it('slows monotonically to rest, sliding the way it was going, and then stays put', () => {
    const out = newBodyState();
    let lastSpeed = Infinity;
    let lastZ = -Infinity;
    for (let t = 0; t <= 8; t += 0.05) {
      ghostWreckPose(start, t, flat, out);
      expect(hspeed(out)).toBeLessThanOrEqual(lastSpeed + 1e-9);
      expect(out.pz).toBeGreaterThanOrEqual(lastZ - 1e-9);
      // Direction kept: the slide follows the start velocity's direction.
      expect(Math.abs((out.px - start.px) * start.vz - (out.pz - start.pz) * start.vx)).toBeLessThan(1e-6);
      lastSpeed = hspeed(out);
      lastZ = out.pz;
    }
    const rest = ghostWreckRestTime(start);
    expect(rest).toBeGreaterThan(1);
    expect(rest).toBeLessThan(6);
    const a = newBodyState(), b = newBodyState();
    ghostWreckPose(start, rest + 0.01, flat, a);
    ghostWreckPose(start, rest + 30, flat, b);
    expect(hspeed(a)).toBe(0);
    expect(a.wy).toBe(0);
    for (const k of ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw'] as const) expect(b[k]).toBeCloseTo(a[k], 9);
    // A plausible slide for ~100 km/h: tens of metres, not hundreds.
    expect(a.pz - start.pz).toBeGreaterThan(15);
    expect(a.pz - start.pz).toBeLessThan(60);
  });

  it('is continuous in t (no jumps between nearby playback times)', () => {
    const a = newBodyState(), b = newBodyState();
    for (let t = 0; t < 6; t += 0.1) {
      ghostWreckPose(start, t, hills, a);
      ghostWreckPose(start, t + 1 / 60, hills, b);
      expect(Math.hypot(b.px - a.px, b.py - a.py, b.pz - a.pz)).toBeLessThan(1);
    }
  });

  it('stops spinning: yaw spin decays and the heading settles', () => {
    const out = newBodyState();
    let lastW = Infinity;
    for (let t = 0; t < 6; t += 0.1) {
      ghostWreckPose(start, t, flat, out);
      expect(Math.abs(out.wy)).toBeLessThanOrEqual(lastW + 1e-9);
      lastW = Math.abs(out.wy);
    }
    const rest = ghostWreckRestTime(start);
    const a = newBodyState(), b = newBodyState();
    ghostWreckPose(start, rest, flat, a);
    ghostWreckPose(start, rest + 5, flat, b);
    expect(heading(b)).toBeCloseTo(heading(a), 9);
    expect(Math.abs(heading(a))).toBeGreaterThan(0.3); // it did turn
  });

  it('stays on or above a hilly road and ends resting on it', () => {
    const out = newBodyState();
    const s = state({ px: 0, py: hills(500) + PLAYER_REST_HEIGHT, pz: 500, vz: 35, vx: -4, wy: -2 });
    for (let t = 0; t < 8; t += 1 / 30) {
      ghostWreckPose(s, t, hills, out);
      expect(out.py).toBeGreaterThanOrEqual(hills(out.pz) - 1e-9);
      expect(Math.abs(quatLen(out) - 1)).toBeLessThan(1e-9);
    }
    ghostWreckPose(s, 20, hills, out);
    expect(out.py).toBeCloseTo(hills(out.pz) + PLAYER_REST_HEIGHT, 6);
  });

  it('falls from the air onto the road', () => {
    const out = newBodyState();
    const s = state({ py: 6, pz: 0, vy: 2, vz: 10 });
    ghostWreckPose(s, 0.1, flat, out);
    expect(out.py).toBeGreaterThan(6); // still rising
    ghostWreckPose(s, 3, flat, out);
    expect(out.py).toBeCloseTo(PLAYER_REST_HEIGHT, 9);
    expect(out.vy).toBe(0);
  });

  it('falls on beside a high bridge: one that is already below the road does not hang at its height, nor go back between its rails', () => {
    const out = newBodyState(), s = state({ px: 20, py: -6, pz: 1000, vx: 2, vy: -10, vz: 20 });
    ghostWreckPose(s, 1.5, flat, out, PLAYER_REST_HEIGHT, () => 0);
    expect(out.py).toBeCloseTo(-6 - 15 - 0.5 * 9.81 * 2.25, 1);
    expect(out.px).toBeGreaterThan(20);
  });

  it('never sinks a low start into the road, and eases it up to its rest height', () => {
    const out = newBodyState();
    const s = state({ py: 0.2, vz: 5 }); // sunk below its 0.57 m rest height (rolled, squashed)
    ghostWreckPose(s, 0, flat, out);
    expect(out.py).toBeCloseTo(0.2, 9);
    ghostWreckPose(s, WRECK_SETTLE_S + 0.1, flat, out);
    expect(out.py).toBeCloseTo(PLAYER_REST_HEIGHT, 9);
  });

  it('turns a tilted or upside-down car upright (keeping its heading) within the settle time', () => {
    const out = newBodyState();
    // Rolled 180 degrees about its forward axis, heading 0.7 rad.
    const h = 0.7;
    // q = yaw(h) * roll(pi) = (0, sy, 0, cy) * (0, 0, 1, 0) = (sy, 0, cy, 0).
    const cy = Math.cos(h / 2), sy = Math.sin(h / 2);
    const s = state({ py: 1.2, qx: sy, qy: 0, qz: cy, qw: 0, vz: 4 });
    expect(upY(s)).toBeCloseTo(-1, 9);
    expect(heading(s)).toBeCloseTo(h, 9);
    ghostWreckPose(s, 0.3, flat, out);
    expect(Math.abs(quatLen(out) - 1)).toBeLessThan(1e-9);
    ghostWreckPose(s, WRECK_SETTLE_S, flat, out);
    expect(upY(out)).toBeCloseTo(1, 9);
    expect(heading(out)).toBeCloseTo(h, 6);
  });

  it('handles a car at rest (no NaN) and a car pointing straight up', () => {
    const out = newBodyState();
    ghostWreckPose(newBodyState(), 2, null, out);
    for (const v of Object.values(out)) expect(Number.isFinite(v)).toBe(true);
    const nose = Math.SQRT1_2; // pitched 90 degrees nose-up: rotation of -90 deg about X
    ghostWreckPose(state({ qx: -nose, qw: nose, py: 2 }), 3, flat, out);
    for (const v of Object.values(out)) expect(Number.isFinite(v)).toBe(true);
    expect(upY(out)).toBeCloseTo(1, 9);
  });

  it('without a road function, keeps the start height (flat road under the start)', () => {
    const out = newBodyState();
    const s = state({ py: 12.3, vz: 20, wy: 1 });
    ghostWreckPose(s, 5, null, out);
    expect(out.py).toBeCloseTo(12.3, 9);
  });

  it('rests a player car at its physics body origin height', () => {
    expect(PLAYER_REST_HEIGHT).toBe(BODY_ORIGIN_HEIGHT);
  });

  it('takes a rest height for traffic boxes (centre above the road, as the renderer offsets them)', () => {
    for (let m = 0; m < MODELS.length; m++) {
      expect(trafficRestHeight(m)).toBeCloseTo(MODELS[m].height / 2 + 0.08, 9);
    }
    const out = newBodyState();
    const s = state({ py: 5, vz: 10 });
    ghostWreckPose(s, 10, flat, out, trafficRestHeight(4));
    expect(out.py).toBeCloseTo(trafficRestHeight(4), 9);
  });
});

describe('ghostWreckPose between the barriers', () => {
  const road = new Road(5);
  const roadX = (z: number) => road.lateral(z);
  /** Distance of the car's origin from the median centre line. */
  const offset = (s: BodyState) => s.px - roadX(s.pz);
  const at = (z: number, off: number, o: Partial<BodyState>): BodyState => state({ px: roadX(z) + off, py: 0.57, pz: z, ...o });

  it('a wreck sliding across the road stops at the median or the guardrail, on either carriageway', () => {
    const out = newBodyState();
    for (const side of [-1, 1]) {
      for (const vx of [-15, 15]) {
        for (let t = 0; t <= 6; t += 0.1) {
          ghostWreckPose(at(800, side * 8, { vx, vz: side * -30 }), t, null, out, PLAYER_REST_HEIGHT, roadX);
          expect(offset(out) * side).toBeGreaterThan(BARRIER_WALLS[0].halfWidth + 0.85); // half a car from the wall
          expect(offset(out) * side).toBeLessThan(BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth - 0.85);
        }
        expect(hspeed(out)).toBe(0);
      }
    }
  });

  it('no corner of a turning car, truck or bus reaches into a barrier', () => {
    const out = newBodyState();
    const inner = BARRIER_WALLS[0].halfWidth, outer = BARRIER_WALLS[2].offset - BARRIER_WALLS[2].halfWidth;
    let worst = Infinity;
    for (const model of [...CAR_IDS.map(playerKind), 4, 5]) {
      const m = model < 0 ? SHAPES[CAR_IDS[-1 - model]] : MODELS[model];
      const rest = model < 0 ? PLAYER_REST_HEIGHT : trafficRestHeight(model);
      for (const z of [800, 2300, 4100]) for (const side of [-1, 1]) for (const vx of [-14, 14]) for (const wy of [0, 2, -4]) {
        const s = at(z, side * 9, { vx, vz: side * -25, wy });
        for (let t = 0; t <= 6; t += 0.1) {
          ghostWreckPose(s, t, null, out, rest, roadX, model);
          const psi = heading(out), c = Math.cos(psi), sn = Math.sin(psi);
          for (const w of [-0.5, 0.5]) for (const l of [-0.5, 0.5]) {
            const x = out.px + c * w * m.width + sn * l * m.length, cz = out.pz - sn * w * m.width + c * l * m.length;
            const across = ((x - roadX(cz)) * side) / Math.hypot(1, road.lateralSlope(cz));
            worst = Math.min(worst, across - inner, outer - across);
          }
        }
      }
    }
    expect(worst).toBeGreaterThan(-0.1); // (the road bends a little over a bus length)
  });

  it('slides along the barrier it reached, on a road that bends, without jumps', () => {
    const a = newBodyState(), b = newBodyState();
    const s = at(1200, -3, { vx: 9, vz: 40 });
    for (let t = 0; t < 6; t += 1 / 60) {
      ghostWreckPose(s, t, null, a, PLAYER_REST_HEIGHT, roadX);
      ghostWreckPose(s, t + 1 / 60, null, b, PLAYER_REST_HEIGHT, roadX);
      expect(Math.hypot(b.px - a.px, b.pz - a.pz)).toBeLessThan(0.75);
    }
    expect(b.pz - s.pz).toBeGreaterThan(50);
  });

  it('a car that crashed beyond a barrier stays where it is: it is not pulled back in one step', () => {
    const out = newBodyState();
    ghostWreckPose(at(500, -ROAD.outerEdge - 3, { vx: -2, vz: 10 }), 0, null, out, PLAYER_REST_HEIGHT, roadX);
    expect(offset(out)).toBeCloseTo(-ROAD.outerEdge - 3, 6);
    ghostWreckPose(at(500, -ROAD.outerEdge - 3, { vx: -2, vz: 10 }), 5, null, out, PLAYER_REST_HEIGHT, roadX);
    expect(Math.abs(offset(out) + ROAD.outerEdge + 3)).toBeLessThan(0.25); // (it slides on for 12 m along its own line while the road bends; pulled back would be 3 m)
  });

  it('brakes like the real wreck does: 100 km/h to rest in about 40 m', () => {
    const out = newBodyState();
    ghostWreckPose(state({ vz: 100 / 3.6 }), 20, null, out);
    expect(out.pz).toBeGreaterThan(34); // (real wrecks brake at 10-12 m/s2, traffic a little less)
    expect(out.pz).toBeLessThan(50);
  });
});

describe('crashWreckStart', () => {
  const crash = (o: Partial<CrashReport>): CrashReport => ({ ...newBodyState(), dx: 0, dy: 0, dz: 1, ...o });

  it('coasts from the reported motion after the impact, whatever the estimate would say', () => {
    const out = newBodyState();
    // Into the back of a slower car: the estimate stops ours dead, really it goes on at 25 m/s.
    crashWreckStart(crash({ px: 3, vz: 38, wx: 1, wy: 0.2, wz: 1 }), out, { vx: 1, vy: 0.5, vz: 25, wy: -2 });
    expect(out).toEqual({ ...newBodyState(), px: 3, vx: 1, vy: 0.5, vz: 25, wy: -2 });
  });

  it('takes out the velocity into the obstacle (head-on: bounces back a little)', () => {
    const out = newBodyState();
    crashWreckStart(crash({ vz: 20 }), out);
    expect(out.vz).toBeLessThan(0);
    expect(out.vz).toBeGreaterThan(-4);
  });

  it('keeps most of a glancing slide along a wall', () => {
    const out = newBodyState();
    // Wall on the left (+X), moving mostly forward with a little sideways into it.
    crashWreckStart(crash({ vx: 4, vz: 30, dx: 1, dz: 0 }), out);
    expect(out.vx).toBeLessThanOrEqual(0);
    expect(out.vz).toBeGreaterThan(15);
  });

  it('leaves a car moving away from the obstacle alone, and copies pose and spin', () => {
    const out = newBodyState();
    const c = crash({ px: 1, py: 2, pz: 3, qy: Math.SQRT1_2, qw: Math.SQRT1_2, vz: -5, wy: 0.5 });
    crashWreckStart(c, out);
    expect(out.vz).toBe(-5);
    expect(out.px).toBe(1);
    expect(out.qy).toBe(Math.SQRT1_2);
    expect(out.wy).toBe(0.5);
    expect((out as unknown as Record<string, unknown>).dx).toBeUndefined();
  });
});

describe('GhostWreckView', () => {
  it('has one faded instanced mesh per look of traffic and per player car, all hidden when empty', () => {
    const parent = new THREE.Group();
    const view = new GhostWreckView(parent);
    expect(view.meshes).toHaveLength(LOOKS.length + CAR_IDS.length);
    expect(parent.children).toHaveLength(LOOKS.length + CAR_IDS.length);
    const mat = view.meshes[0].material as THREE.Material;
    expect(mat.transparent).toBe(false); // see-through by leaving pixels out: the inside does not shine through
    expect(mat.opacity).toBe(GHOST_OPACITY);
    view.begin();
    view.end();
    for (const m of view.meshes) expect(m.visible).toBe(false);
  });

  it('puts the wheels on the road when the body rests at its rest height', () => {
    const view = new GhostWreckView(new THREE.Group());
    // Within the wheel polygon's flat (10-sided tyres sit a couple of cm above their true radius).
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.03);
    for (const m of view.meshes) m.geometry.computeBoundingBox();
    for (let i = 0; i < MODELS.length; i++) near(view.meshes[i].geometry.boundingBox!.min.y, -trafficRestHeight(i));
    for (let i = 0; i < CAR_IDS.length; i++) near(view.meshes[LOOKS.length + i].geometry.boundingBox!.min.y, -PLAYER_REST_HEIGHT);
  });

  it('draws traffic in palette colours and players in the colour of their car, up to the capacity per kind', () => {
    const view = new GhostWreckView(new THREE.Group(), 2);
    const pos = new THREE.Vector3(1, 2, 3), rot = new THREE.Quaternion();
    view.begin();
    view.addTraffic(4, 7, 3, pos, rot); // a truck: that slot has one look
    view.addPlayer(pos, rot, 0x11aa55, 'brz');
    view.addPlayer(pos, rot, 0x11aa55, 'brz');
    view.addPlayer(pos, rot, 0x11aa55, 'brz'); // over capacity
    view.addTraffic(99, 7, 0, pos, rot); // unknown model: ignored
    view.end();
    const truck = view.meshes[LOOKS.indexOf('truck')], sports = view.meshes[LOOKS.length + CAR_IDS.indexOf('brz')];
    expect(truck.count).toBe(1);
    expect(sports.count).toBe(2);
    const c = new THREE.Color();
    /** The colour without the dent it carries (worldShading.ts, dented), and the dent: 1-7 the front, 8-56 the rear. */
    const paint = () => { const dent = Math.floor(c.r / 2); c.r -= 2 * dent; return dent; };
    truck.getColorAt(0, c);
    expect(paint()).toBeGreaterThan(7); // somebody drove into its rear
    expect(c.getHex()).toBe(PALETTE[3]);
    sports.getColorAt(1, c);
    expect(paint()).toBe(7);
    expect(c.getHex()).toBe(PAINTS.brz!.color); // (its own, whoever drove it: paints.ts)
    const m = new THREE.Matrix4();
    truck.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).toArray()).toEqual([1, 2, 3]);
  });

  it('converts a world BodyState to render coordinates', () => {
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion();
    bodyStateToRender(state({ px: 1, py: 2, pz: 5003, qw: 2 }), 5000, pos, rot);
    expect(pos.toArray()).toEqual([1, 2, 3]);
    expect(rot.w).toBeCloseTo(1, 12);
  });
});
