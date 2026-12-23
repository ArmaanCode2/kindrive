// Mountains, tunnels and high bridges over 40 roads of 40 km: where they stand, how the road bends and climbs there, that
// chunks meet without a gap, and that nothing stands in a tunnel or hangs beside a bridge.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GATE_KMS, gateZ } from '../../src/game/race';
import type { PhysicsWorld } from '../../src/physics/physics';
import { conditionsAt, newConditions, wetGrip } from '../../src/world/conditions';
import { CHUNK, CLOSED, createChunkBuffers, MIDDLE_FROM, TERRAIN_FROM, TERRAIN_OFFSETS, terrainHeight, writeChunk } from '../../src/world/chunkGeometry';
import { ChunkManager } from '../../src/world/chunks';
import { landmarkAt, STRETCH } from '../../src/world/landmarks';
import { BOULDER, newPlant, plantAt, tuftAt } from '../../src/world/planting';
import { CANYON, intoPass, kindOf, MOUNTAIN, passOf, regionAt, regionEnd, regionStart } from '../../src/world/regions';
import { Road, ROAD, roadSeedOf } from '../../src/world/road';
import { houseAt } from '../../src/world/town';
import { BRIDGE, chunkKind, coverAt, firstWorks, inTunnel, MOUTH, OPEN, TUNNEL, workNear, worksAround } from '../../src/world/works';
import { createWorksBuffers, DECK, PORTAL, vaultAt, VAULT_HEIGHT, writeWorks } from '../../src/world/worksGeometry';

const SEEDS = Array.from({ length: 40 }, (_, i) => roadSeedOf((i + 1) * 7717)), FAR = 40000;
const radius = (r: Road, z: number): number => Math.pow(1 + r.lateralSlope(z) ** 2, 1.5) / Math.max(1e-9, Math.abs(r.lateralBend(z)));
/** The kinds of all chunks of a road, up to FAR. */
const kinds = (seed: number): number[] => Array.from({ length: FAR / 100 }, (_, i) => chunkKind(seed, i * 100));

describe('the road through the mountains', () => {
  it('bends tighter there than anywhere else, but never below 190 m, climbs at most 7 %, and starts easily', () => {
    let tightest = Infinity, outside = Infinity, steepest = 0, start = Infinity, narrow = 0, inside = 0;
    for (const seed of SEEDS) {
      const r = new Road(seed);
      for (let z = 0; z < FAR; z += 10) {
        const R = radius(r, z), pass = intoPass(seed, z) > 0;
        steepest = Math.max(steepest, Math.abs(r.elevationSlope(z)));
        if (z < 1500) start = Math.min(start, R);
        if (pass) { inside++; tightest = Math.min(tightest, R); if (R < 300) narrow++; } else outside = Math.min(outside, R);
      }
    }
    expect(tightest).toBeGreaterThan(190); expect(tightest).toBeLessThan(230); expect(outside).toBeGreaterThan(300); expect(start).toBeGreaterThan(300);
    expect(steepest).toBeLessThan(0.07); expect(narrow / inside).toBeGreaterThan(0.05);
    // 150 km/h in the lane furthest in: at most 1.2 g.
    expect((150 / 3.6) ** 2 / (tightest - ROAD.outerEdge) / 9.81).toBeLessThan(1.2);
  });

  it('comes to every road within 20 km, never in the first 1500 m, and goes up over the plain', () => {
    let climbs = 0;
    for (const seed of SEEDS) {
      const f = firstWorks(seed), r = new Road(seed); let lo = Infinity, hi = -Infinity;
      expect(f.pass).toBeGreaterThan(1500); expect(f.pass).toBeLessThan(20000); expect(f.tunnel).toBeGreaterThan(1500); expect(f.bridge).toBeGreaterThan(1500); expect(Math.max(f.tunnel, f.bridge)).toBeLessThan(20000);
      for (let z = f.pass; z < f.pass + 2400; z += 20) { lo = Math.min(lo, r.elevation(z)); hi = Math.max(hi, r.elevation(z)); }
      climbs += hi - lo;
      expect(intoPass(seed, f.pass + 1200)).toBe(1200); expect(intoPass(seed, f.pass - 1)).toBe(0); expect(intoPass(seed, f.pass + 2401)).toBe(0);
    }
    expect(climbs / SEEDS.length).toBeGreaterThan(15);
  });

  it('cars that follow the timetable stay in their lanes in the tightest bends, and point where they go', () => {
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 }, v = { x: 0, z: 0 }; let off = 0, wrong = 0, bends = 0;
    for (const seed of SEEDS.slice(0, 12)) {
      const r = new Road(seed), from = firstWorks(seed).pass;
      for (let z = from; z < from + 2400; z += 7) {
        if (radius(r, z) > 320) continue;
        bends++;
        for (const side of [-1, 1] as const) for (let lane = 0; lane < ROAD.lanes; lane++) {
          const o = ROAD.laneOffset(lane, side);
          r.pointAt(z, o, a); off = Math.max(off, Math.abs(r.offsetAt(a.x, a.z) - o));
          r.laneVelocity(z, o, -side * 34, 0, v); r.pointAt(z - side * 34 * 1e-3, o, b);
          wrong = Math.max(wrong, Math.hypot((b.x - a.x) * 1000 - v.x, (b.z - a.z) * 1000 - v.z));
        }
      }
    }
    expect(bends).toBeGreaterThan(100); expect(off).toBeLessThan(0.01); expect(wrong).toBeLessThan(0.05);
  });

  it('has rock high above one side and a fall on the other, with snow on top', () => {
    const buf = createChunkBuffers(); let up = 0, down = 0, snow = 0, rows = 0;
    for (const seed of SEEDS.slice(0, 10)) {
      const r = new Road(seed), from = firstWorks(seed).pass;
      for (let z0 = from + 450; z0 < from + 2000; z0 += 100) {
        if (workNear(seed, z0 + 50, 150)) continue;
        writeChunk(r, z0, buf);
        for (let row = 0; row < CHUNK.rows; row++) {
          rows++;
          const h = [0, 1].map((side) => buf.decor.positions[(row * CHUNK.decorVertsPerRow + TERRAIN_FROM + side * TERRAIN_OFFSETS.length + 7) * 3 + 1] - r.elevation(z0 + row * CHUNK.step));
          if (Math.max(...h) > 15) up++;
          if (Math.min(...h) < -8) down++;
          for (let i = 7; i < TERRAIN_OFFSETS.length; i++) for (const side of [0, 1]) if (buf.decor.ground[row * CHUNK.decorVertsPerRow + TERRAIN_FROM + side * TERRAIN_OFFSETS.length + i] > 1.7) { snow++; break; }
        }
      }
    }
    expect(rows).toBeGreaterThan(500); expect(up / rows).toBeGreaterThan(0.5); expect(down / rows).toBeGreaterThan(0.4); expect(snow / rows).toBeGreaterThan(0.5);
  });
});

describe('where tunnels and high bridges stand', () => {
  it('whole chunks: tunnels of 200 to 500 m, bridges of 200 to 400, at least 300 m apart, in the mountains and now and then in a canyon', () => {
    let tunnels = 0, bridges = 0, canyons = 0;
    for (const seed of SEEDS) {
      const k = kinds(seed); let last = -Infinity;
      for (let i = 0; i < k.length; i++) {
        if (k[i] === OPEN || k[i - 1] === k[i]) continue;
        let n = i; while (k[n] === k[i]) n++;
        if (n === k.length) break; // (it goes on beyond what we look at)
        const long = (n - i) * 100, w = workNear(seed, i * 100 + 50, 0)!, kind = kindOf(seed, regionAt(w.from));
        expect([w.kind, w.from, w.to]).toEqual([k[i], i * 100, n * 100]);
        expect(i * 100 - last).toBeGreaterThanOrEqual(300); last = n * 100;
        expect(long).toBeGreaterThanOrEqual(200); expect(long).toBeLessThanOrEqual(k[i] === TUNNEL ? 500 : 400);
        if (k[i] === BRIDGE) { bridges++; expect(kind).toBe(MOUNTAIN); expect(w.depth).toBeGreaterThan(30); } else { tunnels++; if (kind === CANYON) canyons++; else expect(kind).toBe(MOUNTAIN); }
        // Far from another country on both sides.
        const n0 = kind === MOUNTAIN ? passOf(seed, regionAt(w.from)) : regionAt(w.from);
        expect(w.from - regionStart(n0)).toBeGreaterThanOrEqual(200); expect(regionEnd(kind === MOUNTAIN ? n0 + 1 : n0) - w.to).toBeGreaterThanOrEqual(200);
      }
    }
    expect(tunnels / SEEDS.length).toBeGreaterThan(4); expect(bridges / SEEDS.length).toBeGreaterThan(3.5); expect(canyons).toBeGreaterThan(20);
  });

  it('leave the gates of a race and their signs under the open sky', () => {
    for (const seed of SEEDS) for (const km of GATE_KMS) for (const before of [0, 500, 1000]) expect(inTunnel(seed, gateZ(km) - before, 40), `${seed} at ${km} km`).toBe(false);
  });

  it('hide the sky by degrees: 0 in the open and at the mouth, 1 from 25 m inside, without a jump; and it is dry there', () => {
    let tunnels = 0, jump = 0;
    for (const seed of SEEDS) {
      let before = coverAt(seed, 1500);
      for (let z = 1500; z < 12000; z += 0.5) {
        const c = coverAt(seed, z);
        jump = Math.max(jump, Math.abs(c - before)); before = c;
        if (!inTunnel(seed, z)) { if (c !== 0) throw new Error(`cover ${c} in the open at ${z}`); continue; }
        if (c > 0 && c < 1 && workNear(seed, z, 0)!.from + MOUTH < z && z < workNear(seed, z, 0)!.to - MOUTH) throw new Error(`cover ${c} deep inside`);
        if (c === 1) tunnels++;
      }
    }
    expect(tunnels).toBeGreaterThan(10000); expect(jump).toBeLessThan(0.04); expect(jump).toBeGreaterThan(0);
    const rain = conditionsAt(1, { weather: 'storm', time: 'day' }, 60, newConditions());
    expect(wetGrip(rain, 40, 1)).toBe(1); expect(wetGrip(rain, 40, 0)).toBe(wetGrip(rain, 40)); expect(wetGrip(rain, 40, 0.5)).toBeGreaterThan(wetGrip(rain, 40)); expect(wetGrip(rain, 40, 0.5)).toBeLessThan(1);
  });

  it('are found from anywhere near them, the nearest first', () => {
    const out = new Float64Array(4);
    for (const seed of SEEDS.slice(0, 20)) for (let z = 0; z < 15000; z += 130) for (const kind of [TUNNEL, BRIDGE]) {
      const all: [number, number][] = [];
      for (let c = 0; c < 170; c++) if (chunkKind(seed, c * 100) === kind && chunkKind(seed, c * 100 - 100) !== kind) { const w = workNear(seed, c * 100 + 50, 0)!; if (w.to >= z - 700 && w.from <= z + 700) all.push([w.from, w.to]); }
      all.sort((a, b) => Math.max(0, a[0] - z, z - a[1]) - Math.max(0, b[0] - z, z - b[1]));
      const n = worksAround(seed, kind, z, 700, out);
      expect(n).toBe(Math.min(2, all.length));
      for (let i = 0; i < n; i++) expect([out[i * 2], out[i * 2 + 1]]).toEqual(all[i]);
    }
  });
});

describe('chunks in the mountains, in tunnels and on bridges', () => {
  it('meet without a gap on 40 roads of 40 km: road, land, roof, valley, lining and deck', () => {
    const buffers = [createChunkBuffers(), createChunkBuffers()], works = [createWorksBuffers(), createWorksBuffers()];
    const P = CHUNK.decorVertsPerRow, last = (CHUNK.rows - 1) * P, points = TERRAIN_OFFSETS.length, seen = { [OPEN]: 0, [TUNNEL]: 0, [BRIDGE]: 0 } as Record<number, number>;
    let worst = 0;
    const gap = (a: Float32Array, i: number, b: Float32Array, k: number): number => Math.max(Math.abs(a[i * 3] - b[k * 3]), Math.abs(a[i * 3 + 1] - b[k * 3 + 1]), Math.abs(a[i * 3 + 2] - b[k * 3 + 2] - CHUNK.length));
    for (const seed of SEEDS) {
      const r = new Road(seed);
      for (let c = 0; c < FAR / 100; c++) {
        const now = buffers[c & 1], before = buffers[1 - (c & 1)], built = works[c & 1], wasBuilt = works[1 - (c & 1)];
        writeChunk(r, c * 100, now); seen[now.kind]++;
        if (now.kind !== OPEN) writeWorks(r, c * 100, built);
        if (c === 0) continue;
        const mouth = (now.kind === TUNNEL) !== (before.kind === TUNNEL);
        for (let i = 0; i < CHUNK.roadVertsPerRow; i++) worst = Math.max(worst, gap(before.road.positions, (CHUNK.rows - 1) * CHUNK.roadVertsPerRow + i, now.road.positions, i));
        for (let i = 0; i < MIDDLE_FROM; i++) {
          // (Point 2 lies on the roof inside a mouth and beside the road before it. The stone of the mouth covers that: the next test.)
          if (mouth && i >= TERRAIN_FROM && (i - TERRAIN_FROM) % points === 2) continue;
          worst = Math.max(worst, gap(before.decor.positions, last + i, now.decor.positions, i));
        }
        if (now.kind === OPEN || before.kind !== now.kind) continue;
        for (let i = MIDDLE_FROM; i < P; i++) worst = Math.max(worst, gap(before.decor.positions, last + i, now.decor.positions, i));
        // (The strips come first, 2 points of each in a row.)
        const row = built.positions.length > 0 && now.kind === TUNNEL ? 44 : 28;
        for (let i = 0; i < row; i++) worst = Math.max(worst, gap(wasBuilt.positions, (CHUNK.rows - 1) * row + i, built.positions, i));
      }
    }
    expect(worst).toBeLessThan(1e-3); expect(seen[TUNNEL]).toBeGreaterThan(400); expect(seen[BRIDGE]).toBeGreaterThan(300);
  }, 120_000);

  it('the stone of a mouth covers all between the opening, the roof and the rock beside it', () => {
    const buf = createChunkBuffers(), P = CHUNK.decorVertsPerRow, n = TERRAIN_OFFSETS.length; let mouths = 0;
    for (const seed of SEEDS) {
      const r = new Road(seed);
      for (let c = 15; c < 150; c++) {
        if (chunkKind(seed, c * 100) !== TUNNEL) continue;
        for (const [row, open] of [[0, chunkKind(seed, c * 100 - 100)], [CHUNK.rows - 1, chunkKind(seed, c * 100 + 100)]]) {
          if (open === TUNNEL) continue;
          mouths++; writeChunk(r, c * 100, buf);
          const y = (i: number): number => buf.decor.positions[(row * P + i) * 3 + 1] - r.elevation(c * 100 + row * CHUNK.step);
          for (let i = MIDDLE_FROM; i < P; i++) { expect(y(i)).toBeLessThan(PORTAL.top); expect(y(i)).toBeGreaterThan(VAULT_HEIGHT + 0.5); }
          // Point 3 stands behind the stone's edge and above the opening; the next one, outside of it, no lower than the roof's edge.
          for (const side of [0, 1]) { expect(ROAD.outerEdge + 0.2 + TERRAIN_OFFSETS[3]).toBeLessThan(PORTAL.half); expect(y(TERRAIN_FROM + side * n + 3)).toBeGreaterThan(9.5); expect(y(TERRAIN_FROM + side * n + 4)).toBeGreaterThan(9.5); }
        }
      }
    }
    expect(mouths).toBeGreaterThan(100);
  });

  it('the roof lies over the vault, the valley under the deck, and every triangle faces the right way', () => {
    const buf = createChunkBuffers(), built = createWorksBuffers(), P = CHUNK.decorVertsPerRow; let roof = Infinity, floor = Infinity, deep = 0, wrong = 0;
    const count = (p: Float32Array, n: Float32Array, idx: Uint16Array, end: number): void => {
      for (let t = 0; t < end; t += 3) {
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        if (!((uy * vz - uz * vy) * n[a] + (uz * vx - ux * vz) * n[a + 1] + (ux * vy - uy * vx) * n[a + 2] > 0)) wrong++;
      }
    };
    for (const seed of SEEDS) {
      const r = new Road(seed);
      for (let c = 15; c < 150; c++) {
        const kind = chunkKind(seed, c * 100); if (kind === OPEN) continue;
        writeChunk(r, c * 100, buf); writeWorks(r, c * 100, built);
        expect(built.count).toBeGreaterThan(1000); expect(built.count).toBeLessThanOrEqual(built.indices.length);
        const closed = kind === TUNNEL ? CLOSED.tunnel : CLOSED.bridge;
        count(buf.decor.positions, buf.decor.normals, closed, closed.length); count(built.positions, built.normals, built.indices, built.count);
        for (let row = 0; row < CHUNK.rows; row++) for (let i = MIDDLE_FROM; i < P; i++) {
          const h = buf.decor.positions[(row * P + i) * 3 + 1] - r.elevation(c * 100 + row * CHUNK.step);
          if (kind === TUNNEL) roof = Math.min(roof, h); else { deep = Math.max(deep, -h); if (i > MIDDLE_FROM && i < P - 1) floor = Math.min(floor, -h); }
        }
      }
    }
    expect(wrong).toBe(0); expect(roof).toBeGreaterThan(VAULT_HEIGHT + 0.5); expect(floor).toBeGreaterThan(1); expect(deep).toBeGreaterThan(35);
  });

  it('nothing grows, lies, stands or hangs in a tunnel, under a deck or in a river', () => {
    const p = newPlant(), h = { z: 0, offset: 0, long: 1, high: 1, deep: 1, r: 1, g: 1, b: 1 }; let over = 0, beside = 0;
    for (const seed of SEEDS) {
      const r = new Road(seed);
      for (let c = 15; c < 200; c++) {
        const kind = chunkKind(seed, c * 100); if (kind === OPEN) continue;
        const w = workNear(seed, c * 100 + 50, 0)!, middle = (w.from + w.to) / 2, river = w.river;
        for (let i = 0; i < 390; i++) {
          if (!(i < 150 ? plantAt(seed, c * 100, c, i, p) : tuftAt(seed, c * 100, c, i, p))) continue;
          if (kind === TUNNEL) { over++; expect(Math.abs(p.offset)).toBeGreaterThan(PORTAL.half - 5); expect(terrainHeight(r, p.z, p.offset) - r.elevation(p.z)).toBeGreaterThan(VAULT_HEIGHT + (p.kind === BOULDER ? 0.5 : 1)); }
          else { beside++; expect(Math.abs(p.offset)).toBeGreaterThan(DECK.half + 2); if (river) expect(Math.abs(p.z - middle)).toBeGreaterThan(15); }
        }
        for (let i = 0; i < 18; i++) expect(houseAt(seed, c * 100, c, i, h)).toBe(false);
      }
      for (let n = 1; n < FAR / STRETCH; n++) { const l = landmarkAt(seed, n); if (!l) continue; expect(workNear(seed, l.z, 60)).toBeNull(); if (l.kind === 'bridge') expect(intoPass(seed, l.z)).toBe(0); }
    }
    expect(over).toBeGreaterThan(500); expect(beside).toBeGreaterThan(300);
  });
});

describe('what is drawn there', () => {
  const physics = { localZ: (z: number) => z } as unknown as PhysicsWorld;
  const build = (seed: number) => {
    const scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial(), works = mat();
    const mgr = new ChunkManager(new Road(seed), physics, scene, mat(), mat(), mat(), mat(), mat(), mat(), false, works); mgr.setAhead(250);
    return { mgr, built: () => scene.children.filter((o) => o.visible && (o as THREE.Mesh).material === works).map((o) => o as THREE.Mesh) };
  };
  const standing = (im: THREE.InstancedMesh, from: number, to: number): number => { const m = new THREE.Matrix4(); let n = 0; for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; if (Math.hypot(e[0], e[1], e[2]) > 0 && e[14] > from && e[14] < to) n++; } return n; };

  it('no lamp post, reflector or rail post in a tunnel; all of them on a bridge; both with what is built there', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const { tunnel, bridge } = firstWorks(seed), { mgr, built } = build(seed);
      mgr.update(tunnel + 60); const { lamps, markers, railPosts } = mgr.shown, end = workNear(seed, tunnel, 0)!.to;
      // (Beside a bend a post stands a few metres before or behind its distance along the road.)
      for (const im of [lamps, markers, railPosts]) { expect(standing(im, tunnel + 8, Math.min(end, tunnel + 300) - 8)).toBe(0); expect(standing(im, tunnel - 100, tunnel - 8)).toBeGreaterThan(0); }
      expect(built().filter((m) => m.position.z === tunnel).length).toBeGreaterThan(0);
      mgr.update(bridge + 60); expect(standing(lamps, bridge, bridge + 100)).toBe(2); expect(standing(railPosts, bridge + 8, bridge + 92)).toBeGreaterThan(70); expect(built().length).toBeGreaterThan(0);
      mgr.update(1000); expect(built()).toEqual([]);
    }
  });

  it('a dark wall closes a tunnel where the built road ends inside it, and only there', () => {
    let closed = 0;
    for (const seed of SEEDS.slice(0, 12)) {
      const { mgr, built } = build(seed), f = firstWorks(seed);
      for (let z = f.tunnel - 500; z < f.tunnel + 800; z += 100) {
        mgr.update(z + 10);
        const ends = built().filter((m) => m.geometry.getAttribute('position').count === 4), inside = [z - 200, z + 300].filter((e) => { const w = workNear(seed, e, 0); return w?.kind === TUNNEL && e > w.from && e < w.to; });
        expect(ends.map((m) => m.position.z).sort((a, b) => a - b)).toEqual(inside); closed += inside.length;
      }
    }
    expect(closed).toBeGreaterThan(5);
  });
});

it('the vault is highest in the middle and comes down to the walls on both sides', () => {
  expect(vaultAt(0)).toBeCloseTo(VAULT_HEIGHT, 9); expect(vaultAt(ROAD.outerEdge + 1)).toBe(0);
  for (let x = 0.1; x < ROAD.outerEdge + 0.2; x += 0.1) { expect(vaultAt(x)).toBeLessThanOrEqual(vaultAt(x - 0.1) + 1e-9); expect(vaultAt(-x)).toBeCloseTo(vaultAt(x), 12); expect(vaultAt(x)).toBeGreaterThan(3.5); }
});
