// The bomb of Pass the Bomb in the world: on every roof, on its way between two cars, and its bang.
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { draw, endHold, newBomb, pass, type BombState } from '../../src/game/bomb';
import { BombShow, DROP_MS, FLIGHT_MS } from '../../src/game/bombShow';
import { NOTHING } from '../../src/render/bodyMap';
import { BombScene, fuseEnd, PIECES, PIECES_LOW, roofOf, ROOFS, SEAT, shockAt, SIZE, wayAt } from '../../src/render/bombScene';
import { closeBehind, shakeAmplitude } from '../../src/render/cameras';
import { Glows } from '../../src/render/glows';
import { mapOf, outAt, whatAt } from '../../src/render/policePaint';
import { Puffs } from '../../src/render/puffs';
import { Sparks } from '../../src/render/sparks';
import { WORLD } from '../../src/render/worldShading';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';
import { Road, ROAD } from '../../src/world/road';
import { firstWorks, inTunnel } from '../../src/world/works';
import { vaultAt } from '../../src/world/worksGeometry';
import { allCars } from '../allCars';

await allCars();

/** A road with a tunnel, and a place well inside it. */
const seed = Array.from({ length: 40 }, (_, i) => i + 1).find((s) => firstWorks(s).tunnel >= 0)!;
const road = new Road(seed), TUNNEL_Z = firstWorks(seed).tunnel + 90, OPEN_Z = 400;
const fog = new THREE.Fog(0, 200, 600);

/** The body of a car that stands in a lane there, along the road. */
function place(z: number, lane: number): { pos: THREE.Vector3; rot: THREE.Quaternion } {
  const at = road.pointAt(z, ROAD.laneOffset(lane, -1));
  return { pos: new THREE.Vector3(at.x, at.y + ORIGIN, at.z), rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan(road.elevationSlope(z)), Math.atan(road.lateralSlope(z)), 0, 'YXZ')) };
}

describe('its place on the roof', () => {
  it('is on the bodywork of every car, its foot flat on it: neither in the air nor sunk in', () => {
    expect(Object.keys(ROOFS).sort()).toEqual([...CAR_IDS].sort());
    for (const id of CAR_IDS) {
      const top = mapOf(id, 'top'), [high, across, along] = ROOFS[id];
      for (let x = -SIZE.foot; x <= SIZE.foot; x += 0.02) for (let z = -SIZE.foot; z <= SIZE.foot; z += 0.02) {
        if (Math.hypot(x, z) > SIZE.foot) continue;
        expect(whatAt(top, SEAT.x + x, SEAT.z + z), id).not.toBe(NOTHING);
        const over = outAt(top, SEAT.x + x, SEAT.z + z) - (high + across * x + along * z);
        expect(over, `${id} at ${x.toFixed(2)} ${z.toFixed(2)}`).toBeGreaterThan(-0.014); expect(over, `${id} at ${x.toFixed(2)} ${z.toFixed(2)}`).toBeLessThan(0.022);
      }
    }
  });
  it('leaves the own lane free in the low camera behind the car, from 35 m on, and stays small', () => {
    const { bomb } = setup(), p = bomb.geometry.getAttribute('position'), setupOut = { distance: 0, height: 0, lookAhead: 0, lookHeight: 0, fov: 0 };
    let right = -9, high = 0;
    for (let i = 0; i < p.count; i++) { right = Math.max(right, p.getX(i)); high = Math.max(high, p.getY(i)); }
    expect(high).toBeLessThan(0.45);
    for (const id of CAR_IDS) {
      const view = closeBehind(SHAPES[id].length, SHAPES[id].height, setupOut), away = view.distance + SEAT.z, side = -(SEAT.x + right);
      expect((side / away) * 35, id).toBeGreaterThan(1.02); // (half of the widest car)
    }
  });
  it('is on top of a car that lies on its roof or its side, not under the road', () => {
    const out = new THREE.Vector3(), pos = new THREE.Vector3(0, 0.8, 0);
    for (const id of CAR_IDS) for (const turn of [Math.PI, Math.PI / 2, -Math.PI / 2]) expect(roofOf(id, pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn), out).y, id).toBeGreaterThan(0.8);
  });
  it('the fuse gets shorter from its end to the neck', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    expect(fuseEnd(0, a).y).toBeCloseTo(SIZE.neck - 0.01); expect(fuseEnd(1, a).distanceTo(fuseEnd(0, b))).toBeGreaterThan(0.12);
    for (let s = 0; s < 1; s += 0.05) expect(fuseEnd(s, a).distanceTo(fuseEnd(s + 0.05, b))).toBeLessThan(0.03);
  });
});

describe('its way', () => {
  it('leaves one roof and lands on the other, never through the road, the vault or a bridge', () => {
    const from = new THREE.Vector3(), to = new THREE.Vector3(), p = new THREE.Vector3();
    for (const z of [OPEN_Z, TUNNEL_Z]) for (const a of CAR_IDS) for (const b of ['ferrari', 'nano', 'scorpio'] as const) for (const [ahead, lane] of [[4.5, 0], [0, 1], [-30, 2], [60, 1]]) {
      const one = place(z, 0), two = place(z + ahead, lane);
      roofOf(a, one.pos, one.rot, from); roofOf(b, two.pos, two.rot, to);
      expect(wayAt(road, from, to, 0, 0, p).distanceTo(from)).toBeLessThan(1e-6); expect(wayAt(road, from, to, 1, 0, p).distanceTo(to)).toBeLessThan(1e-6); expect(wayAt(road, null, to, 1, 0, p).distanceTo(to)).toBeLessThan(1e-6);
      for (let u = 0; u <= 1; u += 0.05) for (const start of [from, null]) {
        wayAt(road, start, to, u, 0, p);
        const along = road.alongAt(p.x, p.z), over = p.y - road.elevation(along);
        expect(over).toBeGreaterThan(0.2); expect(over).toBeLessThan(5.5); // (a bridge hangs at 6.4)
        if (inTunnel(seed, along)) expect(over + SIZE.neck).toBeLessThan(vaultAt(road.offsetAt(p.x, p.z)));
      }
    }
  });
});

interface Page { scene: THREE.Scene; it: BombScene; show: BombShow; glows: Glows; puffs: Puffs; sparks: Sparks; bomb: THREE.InstancedMesh; pieces: THREE.InstancedMesh; scorch: THREE.Mesh }
function setup(): Page {
  const scene = new THREE.Scene(), glows = new Glows(scene, 2), puffs = new Puffs(scene), sparks = new Sparks(scene), it = new BombScene(scene, road, new THREE.MeshBasicMaterial(), glows, puffs, sparks, 8);
  return { scene, it, show: new BombShow(), glows, puffs, sparks, bomb: it.meshes[0] as THREE.InstancedMesh, pieces: it.meshes[1] as THREE.InstancedMesh, scorch: it.meshes[2] };
}
interface View { z?: number; eye?: THREE.Vector3; inside?: number; night?: number; calm?: boolean; few?: boolean; origin?: number; dt?: number; speed?: number }
const CARS: readonly CarId[] = ['ferrari', 'nano', 'wrangler'];
/** One picture at run time `t`: three cars one behind the other. Returns the push on the camera. */
function picture(p: Page, b: BombState | null, t: number, v: View = {}): number {
  const { z = OPEN_Z, origin = 0, dt = 0.02 } = v;
  p.show.at(b, t);
  p.glows.begin();
  let shock = 0;
  if (p.it.begin(p.show)) {
    CARS.forEach((id, slot) => { const c = place(z + slot * 5, slot); c.pos.z -= origin; p.it.car(slot, id, c.pos, c.rot, 0, v.speed ?? 0); });
    shock = p.it.end(v.eye ?? place(z - 6, 0).pos.setZ(place(z - 6, 0).pos.z - origin), v.inside ?? -1, origin, v.night ?? 0, v.calm ?? false, v.few ?? false, fog);
  }
  p.sparks.update(dt);
  p.puffs.update(dt, 1, 1, 1, fog);
  return shock;
}
const at = (m: THREE.InstancedMesh, i = 0): THREE.Vector3 => { const x = new THREE.Matrix4(); m.getMatrixAt(i, x); return new THREE.Vector3().setFromMatrixPosition(x); };
const roof = (slot: number, z = OPEN_Z): THREE.Vector3 => { const c = place(z + slot * 5, slot); return roofOf(CARS[slot], c.pos, c.rot, new THREE.Vector3()); };
const shownOf = (p: Page): boolean[] => [p.bomb.visible, p.pieces.visible, p.scorch.visible];
/** Drawn at 5 s for slot 0, it goes off at 35 s. */
const game = (): BombState => { const b = newBomb(3); draw(b, 0, 5000); return b; };
const gone = (): BombState => { const b = game(); endHold(b, 35_000, true); return b; };

describe('the bomb in the picture', () => {
  beforeEach(() => { WORLD.kdBeacons.value = 0; });

  it('costs nothing while there is none', () => {
    const p = setup();
    for (const [b, t] of [[null, 0], [newBomb(3), 2000]] as const) { expect(picture(p, b, t, { night: 1 })).toBe(0); expect(shownOf(p)).toEqual([false, false, false]); expect(p.glows.count).toBe(0); expect(WORLD.kdBeacons.value).toBe(0); }
    p.show.at(newBomb(3), 2000); expect(p.it.begin(p.show)).toBe(false);
  });
  it('drops on the roof of whoever was drawn, lies there, and is not seen from inside that car', () => {
    const p = setup(), b = game();
    picture(p, b, 5000 + DROP_MS / 2); expect(at(p.bomb).y).toBeGreaterThan(roof(0).y + 1);
    picture(p, b, 5000 + DROP_MS + 900); expect(at(p.bomb).distanceTo(roof(0))).toBeLessThan(1e-3); expect(p.it.shown).toBe(true);
    picture(p, b, 7000, { inside: 0, night: 1 }); expect(p.bomb.visible).toBe(false); expect(p.glows.count).toBe(0); expect(WORLD.kdBeacons.value).toBe(0); expect(p.it.shown).toBe(true);
    picture(p, b, 7000, { inside: 1 }); expect(p.bomb.visible).toBe(true);
  });
  it('flies from roof to roof after a hit, with a tail, and does not jump', () => {
    const p = setup(), b = game();
    picture(p, b, 8990, { calm: true }); const lying = p.glows.count;
    pass(b, 1, 9000);
    let last = roof(0), most = 0;
    for (let t = 9000; t <= 9000 + FLIGHT_MS; t += 10) { picture(p, b, t, { calm: true }); expect(p.bomb.visible).toBe(true); const c = p.it.at.clone(); c.y -= SIZE.middle; expect(c.distanceTo(last)).toBeLessThan(0.4); last = c; most = Math.max(most, p.glows.count); }
    expect(last.distanceTo(roof(1))).toBeLessThan(1e-3); expect(most).toBeGreaterThan(lying + 3);
    picture(p, b, 9000 + 2 * FLIGHT_MS, { calm: true }); expect(p.glows.count).toBe(lying); expect(at(p.bomb).distanceTo(roof(1))).toBeLessThan(1e-3);
  });
  it('its fuse burns down, its lamp ticks; with calm lights it only burns', () => {
    const p = setup(), b = game(), lamp = (): number => Math.floor(p.bomb.instanceColor!.getY(0) / 2) % 8;
    picture(p, b, 6500); const long = p.bomb.geometry.drawRange.count;
    picture(p, b, 15_000); expect(lamp()).toBe(7); picture(p, b, 15_500); expect(lamp()).toBe(0);
    picture(p, b, 15_000, { calm: true }); const calm = lamp(); picture(p, b, 15_500, { calm: true }); expect(lamp()).toBe(calm); expect(calm).toBeGreaterThan(2);
    // (Close to zero the ticks are faster than three a second: it does not go out any more.)
    for (let t = 33_000; t < 35_000; t += 7) { picture(p, b, t); expect(lamp()).toBeGreaterThan(1); }
    expect(p.bomb.geometry.drawRange.count).toBeLessThan(long); expect(p.bomb.geometry.drawRange.count % 3).toBe(0);
  });
  it('far off it is bigger, and by night it throws light; the origin may lie anywhere', () => {
    const p = setup(), b = game(), size = (): number => { const m = new THREE.Matrix4(); p.bomb.getMatrixAt(0, m); return m.getMaxScaleOnAxis(); };
    picture(p, b, 9000, { night: 1 }); expect(size()).toBeCloseTo(1); expect(WORLD.kdBeacons.value).toBe(1);
    picture(p, b, 9000, { eye: place(OPEN_Z - 150, 0).pos }); expect(size()).toBeGreaterThan(2); expect(WORLD.kdBeacons.value).toBe(0);
    picture(p, b, 9000, { origin: 1000 }); const q = roof(0); q.z -= 1000; expect(at(p.bomb).distanceTo(q)).toBeLessThan(1e-3);
  });
});

describe('the bang', () => {
  beforeEach(() => { WORLD.kdBeacons.value = 0; });

  it('throws pieces that stay on the road and under a vault, and is over after six seconds, smoke and sparks as well', () => {
    for (const z of [OPEN_Z, TUNNEL_Z]) for (const few of [false, true]) for (const speed of [0, 65]) {
      const p = setup(), b = gone(), wrong: number[][] = [];
      picture(p, game(), 34_990, { z, few, speed });
      for (let ago = 0; ago < 6000; ago += 40) {
        picture(p, b, 35_000 + ago, { z, few, speed, dt: 0.04 });
        expect(p.bomb.visible).toBe(false); expect(p.pieces.count).toBe(few ? PIECES_LOW : PIECES);
        for (let i = 0; i < p.pieces.count; i++) {
          const c = at(p.pieces, i), along = road.alongAt(c.x, c.z), off = road.offsetAt(c.x, c.z), over = c.y - road.elevation(along);
          if (!(over > 0.03 && Math.abs(off) < ROAD.outerEdge && (!inTunnel(seed, along) || over < vaultAt(off) - 0.2))) wrong.push([z, ago, i, over, off]);
        }
        if (ago === 2000) { expect(p.scorch.visible).toBe(true); expect(p.puffs.alive).toBeGreaterThan(3); expect(WORLD.kdBeacons.value).toBe(1); }
      }
      expect(wrong).toEqual([]); expect(p.puffs.alive).toBe(0); expect(p.sparks.active).toBe(0);
      picture(p, b, 41_100, { z }); expect(shownOf(p)).toEqual([false, false, false]); expect(p.glows.count).toBe(0); expect(WORLD.kdBeacons.value).toBe(0);
    }
  });
  it('is felt once, when the sound gets there, weaker from further off and not at all from far away', () => {
    const felt = (away: number): [number, number, number] => { const p = setup(), b = gone(); let n = 0, when = 0, hard = 0; for (let ago = 0; ago < 3000; ago += 10) { const k = picture(p, b, 35_000 + ago, { eye: place(OPEN_Z - away, 0).pos }); if (k > 0) { n++; when = ago; hard = k; } } return [n, when, hard]; };
    const [n, when, hard] = felt(100); expect(n).toBe(1); expect(when).toBeGreaterThan(270); expect(when).toBeLessThan(330); expect(shakeAmplitude(hard)).toBeGreaterThan(0.01);
    expect(shockAt(0)).toBeGreaterThan(shockAt(50)); expect(shakeAmplitude(shockAt(3))).toBeGreaterThan(0.1); expect(felt(250)[0]).toBe(0);
  });
  it('news that come a little late show all of it; whoever comes in later sees what is left, without a flash, sparks or a push', () => {
    const late = setup(), b = gone();
    picture(late, b, 35_250); expect(late.sparks.active).toBeGreaterThan(20); expect(late.glows.count).toBeGreaterThan(5);
    const joined = setup(); let push = 0;
    for (let ago = 2500; ago < 4000; ago += 20) push += picture(joined, b, 35_000 + ago);
    expect(push).toBe(0); expect(joined.sparks.active).toBe(0); expect(joined.pieces.visible).toBe(true); expect(joined.scorch.visible).toBe(true);
  });
  it('looks the same on every page, at any rate of pictures', () => {
    const a = setup(), c = setup(), b = gone();
    for (let ago = 0; ago <= 1500; ago += 10) picture(a, b, 35_000 + ago); for (let ago = 0; ago <= 1500; ago += 50) picture(c, b, 35_000 + ago);
    for (let i = 0; i < PIECES; i++) expect(at(a.pieces, i).distanceTo(at(c.pieces, i))).toBeLessThan(1e-4);
  });
  it('flashes gently with calm lights', () => {
    const light = (calm: boolean): number => { const p = setup(); picture(p, gone(), 35_000, { calm }); return WORLD.kdBeaconLit.value[0].x; };
    expect(light(true)).toBeLessThan(0.6 * light(false));
  });
});

describe('afterwards', () => {
  it('nothing is left after clear()', () => {
    const p = setup();
    picture(p, game(), 9000, { night: 1 }); p.it.clear(); expect(shownOf(p)).toEqual([false, false, false]); expect(p.it.shown).toBe(false); expect(WORLD.kdBeacons.value).toBe(0);
    picture(p, gone(), 35_400); expect(p.it.banging).toBe(true); p.it.clear(); expect(shownOf(p)).toEqual([false, false, false]); expect(p.it.banging).toBe(false); expect(WORLD.kdBeacons.value).toBe(0);
    picture(p, null, 0); expect(p.glows.count).toBe(0);
  });
  it('nothing grows over 1000 pictures', () => {
    const p = setup(), children = p.scene.children.length, arrays = [p.bomb.instanceMatrix.array, p.pieces.instanceMatrix.array, p.bomb.geometry, p.pieces.geometry];
    const b = newBomb(3); draw(b, 0, 5000); pass(b, 1, 9000); pass(b, 2, 12_000); endHold(b, 16_000, true);
    for (let i = 0; i < 1000; i++) { picture(p, b, 4000 + i * 20, { night: 1 }); expect(p.glows.count).toBeLessThan(60); }
    expect(p.scene.children.length).toBe(children); expect([p.bomb.instanceMatrix.array, p.pieces.instanceMatrix.array, p.bomb.geometry, p.pieces.geometry].every((x, i) => x === arrays[i])).toBe(true);
    expect(p.bomb.instanceMatrix.updateRanges.length).toBeLessThanOrEqual(1); expect(p.pieces.instanceMatrix.updateRanges.length).toBeLessThanOrEqual(1);
    expect(shownOf(p)).toEqual([false, false, false]);
  });
});
