// BUG-012: when the view distance shrinks, chunks past the new range are deactivated; their trees and
// lamp posts (slots in the shared instanced meshes) must disappear with their road, not float in the air.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PhysicsWorld } from '../src/physics/physics';
import { ChunkManager } from '../src/world/chunks';
import { landmarkAt } from '../src/world/landmarks';
import { LEAFY, PALM, PINE, TUFT } from '../src/world/planting';
import { COAST, regionEnd, regionStart, seaLevel, seaSide, TOWN, kindOf } from '../src/world/regions';
import { Road, ROAD } from '../src/world/road';
import { MAPPED, shadowEnd } from '../src/render/plantShadows';
import { WORLD } from '../src/render/worldShading';
import { Sea } from '../src/world/sea';

/** A road that goes through meadow, forest, coast, canyon, town and mountains in this order. */
const SHOWS_ALL = 9;
let origin = 0;
const fakePhysics = { localZ: (z: number) => z - origin } as unknown as PhysicsWorld;

function setup() {
  origin = 0;
  const scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial();
  const mgr = new ChunkManager(new Road(SHOWS_ALL), fakePhysics, scene, mat(), mat(), mat(), mat(), mat(), mat(), false);
  const { plants: kinds, lamps, markers, railPosts, houses } = mgr.shown;
  return { mgr, scene, kinds, tufts: kinds[TUFT][0], plants: kinds.filter((_, k) => k !== TUFT).flat(), lamps, markers, railPosts, houses };
}

const m = new THREE.Matrix4();
/**
 * World z of every instance with a non-zero scale. Reads the basis columns directly: three's
 * Matrix4.decompose reports scale 1 for a degenerate (zero-scale) matrix.
 */
function shown(im: THREE.InstancedMesh): number[] {
  const out: number[] = [];
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m);
    const e = m.elements;
    const scale = Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[4], e[5], e[6]) + Math.hypot(e[8], e[9], e[10]);
    if (scale !== 0) out.push(e[14]);
  }
  return out;
}

const allPlants = (plants: THREE.InstancedMesh[]) => plants.flatMap(shown);

describe('ChunkManager props when the view distance shrinks', () => {
  it('hides everything that stands on the chunks it deactivates', () => {
    const { mgr, plants, lamps, markers, railPosts } = setup();
    mgr.setAhead(600);
    mgr.update(0); // chunks -2..6
    expect(shown(lamps)).toHaveLength(9 * 2); expect(shown(markers)).toHaveLength(9 * 4); expect(shown(railPosts)).toHaveLength(9 * 100);
    expect(allPlants(plants).length).toBeGreaterThan(200);
    const versions = mgr.props.map((p) => p.instanceMatrix.version);

    mgr.setAhead(250);
    mgr.update(0); // chunks -2..2 stay, 3..6 go
    expect(shown(lamps)).toHaveLength(5 * 2); expect(shown(markers)).toHaveLength(5 * 4); expect(shown(railPosts)).toHaveLength(5 * 100);
    // Posts beside a bend stand up to a metre before or after their distance along the road; plants far off a little more.
    for (const p of mgr.props) for (const z of shown(p)) { expect(z).toBeGreaterThanOrEqual(-235); expect(z).toBeLessThan(335); }
    mgr.props.forEach((p, i) => { if (p.count) expect(p.instanceMatrix.version).toBeGreaterThan(versions[i]); }); // the cleared slots reach the GPU
  });

  it('brings them back when the distance grows again, and recycles slots while driving', () => {
    const { mgr, plants, lamps } = setup();
    mgr.setAhead(250); mgr.update(0);
    const few = allPlants(plants).length;
    mgr.setAhead(600); mgr.update(0);
    expect(allPlants(plants).length).toBeGreaterThan(few);
    for (let z = 0; z <= 2000; z += 50) { mgr.update(z); expect(shown(lamps).length).toBe(9 * 2); }
  });

  it('builds the next chunk a piece a picture, and nothing shows of it before the road gets there', () => {
    const all = (m: ReturnType<typeof setup>) => ({ roads: roads(m.scene), plants: allPlants(m.plants).map((z) => z.toFixed(3)).sort() });
    for (const [ahead, step] of [[600, 0.8], [700, 1.4], [250, 1]]) {
      const driven = setup(); driven.mgr.setAhead(ahead); driven.mgr.update(1000);
      for (let z = 1000; z < 1500; z += step) {
        expect(driven.mgr.update(z), `a whole chunk at once at ${z} m, ${ahead} m ahead`).toBe(0);
        if (z % 25 >= step) continue;
        const fresh = setup(); fresh.mgr.setAhead(ahead); fresh.mgr.update(z);
        const [a, b] = [all(driven), all(fresh)];
        expect(a.roads).toEqual(b.roads); expect(a.plants).toEqual(b.plants);
        // What lines the road may stand on the next hundred metres already, where nobody can see it yet. (Beside a bend a house stands some metres before its piece of road.)
        const end = Math.max(...b.roads) + 100, near = (im: THREE.InstancedMesh) => shown(im).filter((at) => at < end - 12).map((at) => at.toFixed(3)).sort();
        for (const k of ['lamps', 'markers', 'railPosts', 'houses'] as const) expect(near(driven[k])).toEqual(near(fresh[k]));
      }
    }
  });

  it('forgets the chunk on its way when the car is put somewhere else or the view turns round', () => {
    const list = (m: ReturnType<typeof setup>) => [...allPlants(m.plants), ...[m.lamps, m.markers, m.railPosts, m.houses].flatMap(shown)].map((z) => z.toFixed(3)).sort();
    const { mgr, ...rest } = setup(), m = { mgr, ...rest }; mgr.setAhead(600);
    for (const [z, back] of [[1000, false], [1080, false], [1081, false], [1082, false], [5020, false], [5085, false], [5086, true], [5086, true], [5086, true], [5086, true], [5086, true], [5086, true], [5086, false], [5086, false], [5086, false], [5086, false], [5086, false], [5020, false]] as const) mgr.update(z, back);
    const fresh = setup(); fresh.mgr.setAhead(600); fresh.mgr.update(5020);
    expect(list(m)).toEqual(list(fresh));
  });

  it('a lower level takes plants away without planting the others again', () => {
    const { mgr, plants, tufts } = setup(), kinds = () => [...allPlants(plants), ...shown(tufts)].map((z) => z.toFixed(3)).sort(); mgr.setAhead(600); mgr.update(1000);
    for (const n of [40, 90, 150, 90, 40, 0, 150]) {
      mgr.setPlants(n);
      const fresh = setup(); fresh.mgr.setPlants(n); fresh.mgr.setAhead(600); fresh.mgr.update(1000);
      expect(kinds()).toEqual([...allPlants(fresh.plants), ...shown(fresh.tufts)].map((z) => z.toFixed(3)).sort());
    }
  });

  it('plants the same places after a detour, whatever slot they get', () => {
    const { mgr, plants } = setup(); mgr.setAhead(600);
    mgr.update(5000); const first = allPlants(plants).sort((a, b) => a - b);
    mgr.update(9000); mgr.update(5000);
    expect(allPlants(plants).sort((a, b) => a - b)).toEqual(first);
  });

  it('plants less on a lower quality level, and never at the road', () => {
    const { mgr, plants } = setup(); mgr.setAhead(600); mgr.update(0);
    const many = allPlants(plants).length;
    mgr.setPlants(40); const few = allPlants(plants).length;
    expect(few).toBeGreaterThan(20); expect(few).toBeLessThan(many / 2);
    const road = new Road(SHOWS_ALL);
    for (const im of plants) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; if (e[0] === 0 && e[8] === 0) continue; expect(Math.abs(road.offsetAt(e[12], e[14]))).toBeGreaterThan(ROAD.outerEdge + 4); }
  });

  it('lets tall grass grow behind the rails, never on the road, less on a lower level', () => {
    const { mgr, tufts } = setup(), road = new Road(SHOWS_ALL); mgr.setAhead(600); mgr.update(0);
    const many = shown(tufts).length; expect(many).toBeGreaterThan(300);
    for (let i = 0; i < tufts.count; i++) { tufts.getMatrixAt(i, m); const e = m.elements; expect(Math.abs(road.offsetAt(e[12], e[14]))).toBeGreaterThan(ROAD.outerEdge + 0.4); }
    mgr.setPlants(40); expect(shown(tufts).length).toBeLessThan(many / 2); expect(shown(tufts).length).toBeGreaterThan(20);
  });

  it('moves everything with the floating origin, to where it would have been built', () => {
    const { mgr, plants, railPosts } = setup(); mgr.setAhead(600); mgr.update(3000);
    const before = [...allPlants(plants), ...shown(railPosts)];
    origin = 2000; mgr.rebase();
    [...allPlants(plants), ...shown(railPosts)].forEach((z, i) => expect(z).toBeCloseTo(before[i] - 2000, 3));
  });
});

/** The graphics card's copy of an instanced mesh, filled the way three.js does it (WebGLAttributes.updateBuffer). */
class Card {
  private readonly copies = new Map<THREE.InstancedMesh, { data: Float32Array; version: number }>();
  draw(meshes: readonly THREE.InstancedMesh[]): void {
    for (const mesh of meshes) {
      const a = mesh.instanceMatrix, have = this.copies.get(mesh);
      if (!have) { this.copies.set(mesh, { data: (a.array as Float32Array).slice(), version: a.version }); continue; }
      if (have.version === a.version) continue;
      if (a.updateRanges.length === 0) have.data.set(a.array);
      for (const r of a.updateRanges) have.data.set((a.array as Float32Array).subarray(r.start, r.start + r.count), r.start);
      a.clearUpdateRanges(); have.version = a.version;
    }
  }
  wrong(mesh: THREE.InstancedMesh): number {
    const { data } = this.copies.get(mesh)!, a = mesh.instanceMatrix.array; let n = 0;
    for (let i = 0; i < mesh.count * 16; i++) if (data[i] !== a[i]) n++;
    return n;
  }
}

describe('what stands beside the road, on the graphics card', () => {
  it('is all in its place after a drive over several kilometre marks, also when the origin moves in the frame that swaps a chunk', () => {
    const { mgr } = setup(), card = new Card(); mgr.setAhead(600);
    for (let z = 0; z < 4200; z += 7) {
      const o = Math.trunc(z / 1000) * 1000;
      if (o !== origin) { origin = o; mgr.rebase(); }
      mgr.update(z); card.draw(mgr.props);
      for (const p of mgr.props) if (card.wrong(p)) throw new Error(`${card.wrong(p)} numbers of a mesh are old at ${z} m`);
    }
  });
});

describe('trees near and far', () => {
  const triangles = (im: THREE.InstancedMesh) => im.geometry.getAttribute('position').count / 3;
  it('have much detail by the road ahead, less further off, little in the distance', () => {
    const { mgr, kinds } = setup(), road = new Road(SHOWS_ALL); mgr.setAhead(600); mgr.update(1100); let close = 0, distant = 0; // in the forest
    for (const k of [PINE, LEAFY]) {
      const [near, middle, far] = kinds[k]; expect(triangles(near)).toBeGreaterThan(5 * triangles(middle)); expect(triangles(near)).toBeLessThan(1400); expect(triangles(middle)).toBeLessThan(110); expect(triangles(far)).toBeLessThan(32);
      close += near.count; distant += far.count;
      for (let i = 0; i < near.count; i++) { near.getMatrixAt(i, m); const e = m.elements; expect(e[14]).toBeGreaterThan(1050); expect(e[14]).toBeLessThan(1220); expect(Math.abs(road.offsetAt(e[12], e[14]))).toBeLessThan(ROAD.outerEdge + 50); }
      for (const z of shown(far)) expect(Math.abs(z - 1100)).toBeGreaterThan(255);
    }
    expect(close).toBeGreaterThan(10); expect(distant).toBeGreaterThan(20);
    mgr.setNearDetail(false); expect(kinds[PINE][0].count).toBe(0); expect(kinds[LEAFY][0].count).toBe(0); // Low
  });
  it('stand once each: driving on moves them from mesh to mesh, none is lost or doubled', () => {
    const { mgr, plants } = setup(); mgr.setAhead(600); mgr.update(1105);
    const all = allPlants(plants).map((z) => z.toFixed(3)).sort(); for (let z = 1105; z < 1195; z += 6) mgr.update(z);
    expect(allPlants(plants).map((z) => z.toFixed(3)).sort()).toEqual(all); expect(new Set(all).size).toBeGreaterThan(all.length * 0.98);
  });
});

describe('plants that cannot be told in the dark', () => {
  it('are left out, one by one and with their shadows; those nearer all stay, and all are back at once when it gets light', () => {
    const { mgr, plants } = setup(); mgr.setAhead(600); mgr.update(1100); const sheets = mgr.plantShadows.mesh.geometry as THREE.InstancedBufferGeometry;
    const far = (from: number, to: number) => allPlants(plants).filter((z) => Math.abs(z - 1100) > from && Math.abs(z - 1100) <= to).length;
    const near = far(0, 218), between = far(218, 238), beyond = far(238, 900), shadows = sheets.instanceCount; expect(beyond).toBeGreaterThan(60); expect(between).toBeGreaterThan(8);
    mgr.setSeen(200); // (a camera may have come 18 m further before they are chosen anew)
    expect(far(0, 218)).toBe(near); expect(far(238, 900)).toBe(0); expect(far(218, 238)).toBeLessThan(between); expect(far(218, 238)).toBeGreaterThan(0); expect(sheets.instanceCount).toBeLessThan(shadows - 60);
    mgr.setSeen(203); expect(far(238, 900)).toBe(0); // a little more light: no work
    mgr.setSeen(Infinity); expect([far(0, 218), far(218, 238), far(238, 900), sheets.instanceCount]).toEqual([near, between, beyond, shadows]);
  });

  /** Every plant that is drawn, by its place: its height and how far it is from `eye` along the road. */
  const standing = (plants: readonly THREE.InstancedMesh[], eye: number) => new Map(plants.flatMap((im) => Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, m); const e = m.elements; return [`${e[12].toFixed(2)} ${e[14].toFixed(2)}`, { high: e[5], ahead: e[14] - eye, away: Math.abs(e[14] - eye) }] as const; })));

  it('of a wood in the distance the smaller half goes, always the same ones; the tall ones, and all that are near, stay', () => {
    const { mgr, kinds } = setup(), pines = kinds[PINE]; mgr.setAhead(600); mgr.update(1100); const all = standing(pines, 1100);
    mgr.setSeen(Infinity, 200); const some = standing(pines, 1100), gone = [...all].filter(([k]) => !some.has(k)).map(([, p]) => p), left = [...some.values()].filter((p) => p.away > 320);
    const far = [...all.values()].filter((p) => p.away > 320); expect(far.length).toBeGreaterThan(40);
    expect(left.length / far.length).toBeGreaterThan(0.35); expect(left.length / far.length).toBeLessThan(0.65);
    expect(Math.min(...gone.map((p) => p.away))).toBeGreaterThan(218);
    expect(gone.reduce((a, p) => a + p.high, 0) / gone.length).toBeLessThan(left.reduce((a, p) => a + p.high, 0) / left.length - 0.15);
    // The same ones after a detour.
    mgr.update(4000); mgr.update(1100); expect([...standing(pines, 1100).keys()].sort()).toEqual([...some.keys()].sort());
  });

  it('driving on they come in one here, one there, and none goes again', () => {
    const { mgr, plants } = setup(); mgr.setAhead(600); mgr.update(1100); mgr.setSeen(Infinity, 200); let before = standing(plants, 1100), most = 0, came = 0;
    for (let z = 1101; z < 1190; z++) {
      mgr.update(z); const now = standing(plants, z); let n = 0; for (const [k, p] of now) if (!before.has(k)) { n++; came++; expect(p.away).toBeGreaterThan(195); }
      for (const [k, p] of before) if (p.ahead > 0) expect(now.has(k)).toBe(true); // (behind the car they may end)
      most = Math.max(most, n); before = now;
    }
    expect(came).toBeGreaterThan(20); expect(most).toBeLessThan(30);
  });
});

describe('another road', () => {
  it('after a change nothing of the old one stands: all is as if it had been built along the new one from the start', () => {
    const list = (mgr: ChunkManager) => mgr.props.map((im) => Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, m); return m.elements.map((x) => x.toFixed(3)).join(' '); }).filter((x) => !x.startsWith('0.000 0.000 0.000 0.000 0.000 0.000')).sort());
    const build = (road: Road) => { origin = 0; const mat = () => new THREE.MeshBasicMaterial(), mgr = new ChunkManager(road, fakePhysics, new THREE.Scene(), mat(), mat(), mat(), mat(), mat(), mat(), false); mgr.setAhead(600); return mgr; };
    const road = new Road(9), mgr = build(road); mgr.update(20); road.reseed(77); mgr.clear(); mgr.update(20);
    const fresh = build(new Road(77)); fresh.update(20); expect(list(mgr)).toEqual(list(fresh));
  });
});

describe('what belongs to a country', () => {
  it('every tree stands in the same place on every quality level: a lower one leaves some out', () => {
    const { mgr, plants } = setup(), places = () => new Set(plants.flatMap((im) => Array.from({ length: im.count }, (_, i) => { im.getMatrixAt(i, m); const e = m.elements; return `${e[12].toFixed(2)} ${e[14].toFixed(2)}`; })));
    mgr.setAhead(600); mgr.setPlants(150); mgr.update(1105); const many = places(); mgr.setPlants(40); const few = places();
    expect(few.size).toBeGreaterThan(100); expect(few.size).toBeLessThan(many.size / 2); expect([...few].filter((x) => !many.has(x))).toEqual([]);
  });
  it('the posts of the guardrail stand behind it, on both sides', () => {
    const { mgr, railPosts } = setup(), road = new Road(SHOWS_ALL), p = railPosts.geometry.getAttribute('position'), v = new THREE.Vector3(); mgr.setAhead(600); mgr.update(3000); let sides = 0;
    for (let i = 0; i < railPosts.count; i += 7) { railPosts.getMatrixAt(i, m); for (let k = 0; k < p.count; k += 5) { v.fromBufferAttribute(p, k).applyMatrix4(m); const off = road.offsetAt(v.x, v.z); expect(Math.abs(off)).toBeGreaterThan(ROAD.outerEdge + 0.2); sides |= off > 0 ? 1 : 2; } }
    expect(sides).toBe(3);
  });
  it('the next sea is there before it can be seen, and the last one stays for a look back', () => {
    let pairs = 0;
    for (let s = 1; s < 60; s++) for (let n = 3; n < 30; n++) {
      if (kindOf(s, n) !== COAST || kindOf(s, n + 2) !== COAST) continue;
      const from = regionStart(n + 2) - 130; pairs++;
      new Sea(new Road(s), new THREE.Scene()).update(from - 640, 0);
      expect(WORLD.kdShore.value.x, `run ${s}, coast ${n + 2}`).toBeCloseTo(from, 3);
    }
    expect(pairs).toBeGreaterThan(10);
    const sea = new Sea(new Road(SHOWS_ALL), new THREE.Scene()); sea.update(regionEnd(2) + 600, 0); // (no other coast near by: the first run through all five)
    expect(sea.mesh.visible).toBe(true); expect(WORLD.kdShore.value.y).toBeCloseTo(regionEnd(2) + 130, 3);
  });
  it('only the beach is wet: the shore reaches from end to end of the coast, on the side of the sea', () => {
    const road = new Road(SHOWS_ALL), sea = new Sea(road, new THREE.Scene());
    sea.update(regionStart(2) - 800, 0); expect(WORLD.kdShore.value.x).toBeGreaterThan(regionStart(2) - 200); expect(WORLD.kdShore.value.y).toBeLessThan(regionEnd(2) + 200); expect(WORLD.kdShore.value.z).toBe(seaSide(SHOWS_ALL, 2));
    sea.update(regionStart(2) + 100, 2000); expect(WORLD.kdShore.value.x).toBeGreaterThan(regionStart(2) - 2200); expect(WORLD.kdShore.value.x).toBeLessThan(regionStart(2) - 2000);
  });
  it('palms grow along the sea, and no tree stands in the water', () => {
    const { mgr, kinds } = setup(), road = new Road(SHOWS_ALL); mgr.setAhead(600); mgr.update(regionStart(2) + 400);
    expect(kinds[PALM][0].count + kinds[PALM][1].count).toBeGreaterThan(20);
    const side = seaSide(SHOWS_ALL, 2), sea = seaLevel(road, 2);
    for (const k of [PINE, LEAFY, PALM]) for (const im of kinds[k]) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; if (e[14] < regionStart(2) + 100 || road.offsetAt(e[12], e[14]) * side < 0) continue; expect(e[13]).toBeGreaterThan(sea + 1); }
  });
  it('houses stand in the town only, clear of the road', () => {
    const { mgr, houses } = setup(), road = new Road(SHOWS_ALL); mgr.setAhead(600); mgr.update(900); expect(shown(houses)).toHaveLength(0);
    expect(kindOf(SHOWS_ALL, 4)).toBe(TOWN); mgr.update(regionStart(4) + 300); expect(shown(houses).length).toBeGreaterThan(60);
    for (let i = 0; i < houses.count; i++) { houses.getMatrixAt(i, m); const e = m.elements; if (e[0] === 0 && e[2] === 0) continue; const deep = Math.hypot(e[0], e[1], e[2]), off = Math.abs(road.offsetAt(e[12], e[14])); expect(off - deep / 2).toBeGreaterThan(ROAD.outerEdge + 8); }
  });
  it('no bridge ends in the sea', () => { for (let n = 1; n < 200; n++) { const l = landmarkAt(SHOWS_ALL, n); if (l?.kind === 'bridge') for (let k = 0; k < 60; k++) if (kindOf(SHOWS_ALL, k) === COAST) expect(l.z > regionStart(k) && l.z < regionStart(k + 1)).toBe(false); } });
});

describe('plants and bridges', () => {
  it('no tree grows through a bridge', () => {
    const { mgr, plants } = setup(), road = new Road(SHOWS_ALL); mgr.setAhead(600); let bridges = 0;
    for (let n = 1; n < 40; n++) {
      const l = landmarkAt(SHOWS_ALL, n); if (l?.kind !== 'bridge') continue;
      bridges++; mgr.update(l.z);
      const turn = Math.atan(road.lateralSlope(l.z)), c = Math.cos(turn), s = Math.sin(turn), x0 = road.lateral(l.z); // the bridge stands square to the road
      for (const im of plants) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; const dx = e[12] - x0, dz = e[14] - l.z; if (Math.abs(dx * s + dz * c) < 7 && Math.abs(dx * c - dz * s) < ROAD.outerEdge + 45) throw new Error(`a plant under the bridge at ${l.z} m`); }
    }
    expect(bridges).toBeGreaterThan(5);
  });
});

/** World z of the start of every road chunk on screen, sorted. */
function roads(scene: THREE.Scene): number[] {
  // (Not the wall that closes a tunnel where the built road ends in it.)
  return scene.children.filter((o) => !(o as THREE.InstancedMesh).isInstancedMesh && o.visible && !(o as THREE.Mesh).geometry?.getAttribute('built'))
    .map((o) => o.position.z).filter((z, i, a) => a.indexOf(z) === i).sort((a, b) => a - b);
}

describe('ChunkManager when the camera looks back', () => {
  it('covers the view distance behind instead of ahead, a few chunks a call, nearest first', () => {
    const { mgr, scene } = setup();
    mgr.setAhead(600);
    mgr.update(1050);
    expect(roads(scene)).toEqual([800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600]);

    expect(mgr.update(1050, true)).toBeLessThanOrEqual(2); // turning round must not build everything in one frame
    expect(roads(scene)).toContain(700); // next to what is there already
    expect(roads(scene)).not.toContain(400);
    for (let i = 0; i < 6; i++) mgr.update(1050, true);
    expect(roads(scene)).toEqual([400, 500, 600, 700, 800, 900, 1000, 1100, 1200]);

    for (let i = 0; i < 6; i++) mgr.update(1050, false);
    expect(roads(scene)).toEqual([800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600]);
  });

  it('still builds everything at once after a jump, whichever way the camera looks', () => {
    const { mgr, scene } = setup();
    mgr.setAhead(600);
    mgr.update(1050);
    mgr.update(1050, true);
    mgr.update(90_050, true); // another car's view, far away, in the middle of a turn
    expect(roads(scene)).toHaveLength(9);
  });
});

describe('the shadows of plants on the land', () => {
  it('every plant has one: the sun\'s map draws those it holds, round the car and not round the camera, a sheet the others', () => {
    origin = 0;
    const scene = new THREE.Scene(), mat = () => new THREE.MeshBasicMaterial();
    const mgr = new ChunkManager(new Road(SHOWS_ALL), fakePhysics, scene, mat(), mat(), mat(), mat(), mat(), mat(), true);
    for (const eye of [0, 90]) for (const z of [700, 2200, 3300]) {
      mgr.update(z, false, z + eye);
      const g = mgr.plantShadows.mesh.geometry as THREE.InstancedBufferGeometry, rise = g.getAttribute('rise'), spot = g.getAttribute('spot');
      const inMap = scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.userData.kind !== undefined).flatMap(shown);
      const marked: number[] = [];
      for (let i = 0; i < g.instanceCount; i++) if (rise.getW(i) >= MAPPED) marked.push(spot.getZ(i));
      expect(marked.sort((a, b) => a - b)).toEqual(inMap.sort((a, b) => a - b));
      for (const at of inMap) { expect(at).toBeGreaterThan(z - 49); expect(at).toBeLessThan(z + 67); }
      // Driving on under a camera that stands still beside the road chooses anew.
      if (inMap.length) { const before = marked.length; mgr.update(z + 60, false, z + eye); expect(before).toBeGreaterThan(0); for (let i = 0; i < g.instanceCount; i++) if (rise.getW(i) >= MAPPED) expect(spot.getZ(i)).toBeGreaterThan(z + 60 - 49); }
    }
  });

  it('does not hang in the air over the lanes', () => {
    expect(shadowEnd(3, -0.1, 10)).toBe(10); // from a bank, 2 m up at the rail: ends there
    expect(shadowEnd(3, -0.4, 10)).toBeGreaterThan(1000); // the bank runs down to the road: the rest lies under it
    expect(shadowEnd(-2, 0, 10)).toBeGreaterThan(1000);
    const end = shadowEnd(-1, 0.1, 5); // land that rises toward the road: until it stands 0.3 m over it
    expect(-1 + 0.1 * end).toBeCloseTo(0.3, 9);
  });
});
