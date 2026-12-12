// Ghost wrecks (P4): the pure coasting model a crashed or claimed car follows on the screens that don't
// simulate it. Closed form in t, so any playback time gives the same pose.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyState, CrashReport } from '../../src/net/protocol';
import {
  bodyStateToRender, crashWreckStart, GHOST_OPACITY, ghostWreckPose, ghostWreckRestTime, GhostWreckView, newBodyState,
  PLAYER_REST_HEIGHT, trafficRestHeight, WRECK_SETTLE_S,
} from '../../src/render/ghostWreck';
import { PALETTE } from '../../src/traffic/trafficRenderer';
import { BODY_ORIGIN_HEIGHT } from '../../src/game/simulation';
import { MODELS } from '../../src/traffic/conveyor';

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

describe('crashWreckStart', () => {
  const crash = (o: Partial<CrashReport>): CrashReport => ({ ...newBodyState(), dx: 0, dy: 0, dz: 1, ...o });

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
  it('has one faded instanced mesh per traffic model and one for player cars, all hidden when empty', () => {
    const parent = new THREE.Group();
    const view = new GhostWreckView(parent);
    expect(view.meshes).toHaveLength(MODELS.length + 1);
    expect(parent.children).toHaveLength(MODELS.length + 1);
    const mat = view.meshes[0].material as THREE.Material;
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBe(GHOST_OPACITY);
    view.begin();
    view.end();
    for (const m of view.meshes) expect(m.visible).toBe(false);
  });

  it('puts the wheels on the road when the body rests at its rest height', () => {
    const view = new GhostWreckView(new THREE.Group());
    // Within the wheel polygon's flat (10-sided tyres sit a couple of cm above their true radius).
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.03);
    for (let i = 0; i < MODELS.length; i++) near(view.meshes[i].geometry.boundingBox!.min.y, -trafficRestHeight(i));
    near(view.meshes[MODELS.length].geometry.boundingBox!.min.y, -PLAYER_REST_HEIGHT);
  });

  it('draws traffic in palette colours and players in their colour, up to the capacity per kind', () => {
    const view = new GhostWreckView(new THREE.Group(), 2);
    const pos = new THREE.Vector3(1, 2, 3), rot = new THREE.Quaternion();
    view.begin();
    view.addTraffic(2, 3, pos, rot);
    view.addPlayer(pos, rot, 0x11aa55);
    view.addPlayer(pos, rot, 0x11aa55);
    view.addPlayer(pos, rot, 0x11aa55); // over capacity
    view.addTraffic(99, 0, pos, rot); // unknown model: ignored
    view.end();
    expect(view.meshes[2].count).toBe(1);
    expect(view.meshes[MODELS.length].count).toBe(2);
    const c = new THREE.Color();
    view.meshes[2].getColorAt(0, c);
    expect(c.getHex()).toBe(PALETTE[3]);
    view.meshes[MODELS.length].getColorAt(1, c);
    expect(c.getHex()).toBe(0x11aa55);
    const m = new THREE.Matrix4();
    view.meshes[2].getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).toArray()).toEqual([1, 2, 3]);
  });

  it('converts a world BodyState to render coordinates', () => {
    const pos = new THREE.Vector3(), rot = new THREE.Quaternion();
    bodyStateToRender(state({ px: 1, py: 2, pz: 5003, qw: 2 }), 5000, pos, rot);
    expect(pos.toArray()).toEqual([1, 2, 3]);
    expect(rot.w).toBeCloseTo(1, 12);
  });
});
