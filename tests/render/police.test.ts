// Police cars: what says that a car is one, where paint and mountings sit on the four cars, when the lamps burn, and what a
// room full of them draws.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { OTHER, PAINT } from '../../src/render/bodyMap';
import { Glows } from '../../src/render/glows';
import { INSIDES } from '../../src/render/cars';
import { playerCar } from '../../src/render/playerModels';
import { PlayerCarView } from '../../src/render/playerCarView';
import { slotColor } from '../../src/render/playerColors';
import { PoliceCars } from '../../src/render/police';
import { FLASH, lampLevel } from '../../src/render/policeFlash';
import { BADGE_SETS, BEACONS, KIT, lamps, LIVERY, LIVERY_HIGH, LIVERY_WIDE, POLICE_CARS, POLICE_COLOR, POLICE_VERTEX, policed } from '../../src/render/policeGlsl';
import { buildKit, LAMP_GROUPS, type PoliceKit } from '../../src/render/policeKit';
import { fieldOf, Livery, mapOf, placesOf, outAt, SIDES, whatAt, WORD, wordLength, type Maps, type Places } from '../../src/render/policePaint';
import { DENT, dented, WORLD } from '../../src/render/worldShading';
import { CAR_IDS } from '../../src/vehicle/cars';
import { SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();

const SLOTS = 8;

describe('what says that a car is a police car', () => {
  /** As the shader takes the red apart (policeGlsl.ts, worldShading.ts), from the number the graphics card gets. */
  const apart = (v: number) => { const red = Math.fround(v), badge = Math.floor(red / 128) - 1, sets = Math.floor((badge + 0.5) * Math.fround(1 / POLICE_CARS)); return { badge, car: badge - POLICE_CARS * sets, low: sets % 2, slot: Math.floor(sets * 0.5), dent: Math.floor((red % 128) * 0.5), red: red % 2 }; };
  it('travels with its colour: which paint, whose number and the dents come back out of it, and the colour stays what it was', () => {
    for (const red of [0, 0.004, 0.37, 1]) for (const front of [0, 0.3, 1]) for (let slot = 0; slot < SLOTS; slot++) for (let car = 0; car < POLICE_CARS; car++) for (const low of [false, true]) {
      const a = apart(policed(dented(red, front), car, slot, low));
      expect([a.car, a.low, a.slot, a.dent]).toEqual([car, low ? 1 : 0, slot, Math.round(front * 7)]); expect(a.red).toBeCloseTo(red, 2);
    }
    expect(apart(dented(0.6, 1)).badge).toBe(-1); // an ordinary car is none
  });
  it('has room for every car there is, in the number and in the picture', () => {
    expect(CAR_IDS.length).toBeLessThanOrEqual(POLICE_CARS); expect(LIVERY.across * LIVERY.rows).toBeGreaterThanOrEqual(CAR_IDS.length);
    // As big as every graphics card has to take.
    expect(LIVERY_WIDE).toBeLessThanOrEqual(2048); expect(LIVERY_HIGH).toBeLessThanOrEqual(2048); expect((LIVERY.digits + LIVERY.digit) * LIVERY.perMetre).toBeLessThan(LIVERY_HIGH);
    // The shader takes it apart with the same numbers.
    for (const s of [`kdSets = ${BADGE_SETS}`, 'floor( kdSets * 0.5 )', 'mod( kdSets, 2.0 )', `kdBadge - ${POLICE_CARS}.0 * kdSets`, `${POLICE_CARS + 1}.0 )`]) expect(POLICE_VERTEX).toContain(s);
    expect(DENT).toContain(`mod( ${BADGE_SETS}, 2.0 )`); // (and the shader that dents them all: else what is mounted on a wreck folds another way than its bodywork)
    expect(POLICE_COLOR).toContain(`vKdPolice.w < ${POLICE_CARS}.5`);
    // No two cars share a field.
    expect(new Set(CAR_IDS.map((_, i) => fieldOf(i).join())).size).toBe(CAR_IDS.length);
  });
  it('and its lamps with green and blue, in eight steps', () => {
    for (const [a, b, c] of [[0, 0, 0], [1, 0, 0.5], [0.14, 1, 1], [1, 1, 1]]) {
      const v = Math.fround(lamps(0.43, a, b, c)), bits = Math.floor(v * 0.5);
      expect([bits % 8, Math.floor(bits / 8) % 8, Math.floor(bits / 64) % 8]).toEqual([a, b, c].map((x) => Math.round(x * 7))); expect(v % 2).toBeCloseTo(0.43, 3);
    }
  });
});

describe('the lamps', () => {
  const STEP = 1 / 240;
  /** The moments at which something goes from under to over half, in a minute and a half: every order of blinking comes several times. */
  const starts = (f: (t: number) => number): number[] => { const out: number[] = []; let was = 1; for (let t = 0; t < 90; t += STEP) { const v = f(t); if (v >= 0.5 && was < 0.5) out.push(t); was = v; } return out; };
  const mostInASecond = (at: number[]): number => at.reduce((most, t, i) => { let n = 0; for (let k = i; k < at.length && at[k] < t + 1; k++) n++; return Math.max(most, n); }, 0);

  it('of all police cars together come on at most three times in any second: their light meets on one road', () => {
    const all = (t: number): number => { let most = 0; for (let slot = 0; slot < SLOTS; slot++) for (let g = 1; g <= LAMP_GROUPS; g++) most = Math.max(most, lampLevel(g, t, slot)); return most; };
    const at = starts(all); expect(at.length).toBeGreaterThan(150); expect(mostInASecond(at)).toBeLessThanOrEqual(3);
    // And in one colour alone, as red is the worst of them.
    const red = (t: number): number => { let sum = 0; for (let slot = 0; slot < SLOTS; slot++) sum = Math.max(sum, lampLevel(1, t, slot), lampLevel(5, t, slot)); return sum; };
    expect(mostInASecond(starts(red))).toBeLessThanOrEqual(3);
  });
  it('never come on more than three times in any second, nor does the light bar as a whole', () => {
    for (let slot = 0; slot < SLOTS; slot++) {
      for (let g = 1; g <= LAMP_GROUPS; g++) { const at = starts((t) => lampLevel(g, t, slot)); expect(at.length, `lamp ${g}`).toBeGreaterThan(60); expect(mostInASecond(at), `lamp ${g} of ${slot}`).toBeLessThanOrEqual(3); }
      const bar = (t: number): number => { let most = 0; for (let g = 1; g <= LAMP_GROUPS; g++) most = Math.max(most, lampLevel(g, t, slot)); return most; };
      expect(mostInASecond(starts(bar)), `car ${slot}`).toBeLessThanOrEqual(3);
    }
  });
  it('burn long enough each time for 30 pictures a second, and never leave the car dark', () => {
    let on = 0, shortest = 9; for (let t = 5; t < 40; t += STEP) { const v = lampLevel(1, t, 0); expect(v).toBeGreaterThanOrEqual(FLASH.rest); expect(v).toBeLessThanOrEqual(1); if (v >= 0.5) on += STEP; else { if (on > 0) shortest = Math.min(shortest, on); on = 0; } }
    expect(shortest).toBeGreaterThan(0.09);
  });
  it('do not all show the same: half of the cars begin with blue', () => {
    const t = FLASH.hold / 2; expect(lampLevel(1, t, 2)).toBeCloseTo(1); expect(lampLevel(1, t, 1)).toBeCloseTo(FLASH.rest); expect(lampLevel(4, t, 1)).toBeCloseTo(1);
  });
  it('are red on the left and blue on the right in turn', () => {
    const t = FLASH.hold / 2; expect(lampLevel(1, t, 0)).toBeCloseTo(1); expect(lampLevel(4, t, 0)).toBeCloseTo(FLASH.rest); expect(lampLevel(4, t + FLASH.turn / 2, 0)).toBeCloseTo(1); expect(lampLevel(1, t + FLASH.turn / 2, 0)).toBeCloseTo(FLASH.rest);
  });
  it('calm: burn all the time and change so slowly that nothing flashes', () => {
    for (let g = 1; g <= LAMP_GROUPS; g++) for (let t = 0; t < 30; t += 0.1) { const v = lampLevel(g, t, 3, true); expect(v).toBeGreaterThan(0.3); expect(v).toBeLessThan(0.7); expect(Math.abs(lampLevel(g, t + 0.1, 3, true) - v)).toBeLessThan(0.03); }
  });
});

describe('paint and mountings on every car', () => {
  const cars: { id: (typeof CAR_IDS)[number]; maps: Maps; places: Places; kit: PoliceKit }[] = [];
  let sheet: Livery['sheet'];
  beforeAll(() => {
    const livery = new Livery();
    CAR_IDS.forEach((id, i) => { const maps = Object.fromEntries(SIDES.map((s) => [s, mapOf(id, s)])) as Maps, places = placesOf(maps, id); livery.add(i, maps, places); cars.push({ id, maps, places, kit: buildKit(maps, places, SHAPES[id].width) }); });
    livery.numbers(); sheet = livery.sheet;
  });
  const at = (x: number, y: number): number => Math.floor(y * LIVERY.perMetre) * sheet.w + Math.floor(x * LIVERY.perMetre);

  it('find room for the word on both sides, on the bonnet and behind, big enough to read', () => {
    for (const { id, maps, places: p } of cars) {
      expect(p.side.high, id).toBeGreaterThan(0.2); expect(p.bonnet.high, id).toBeGreaterThan(Math.min(0.15, SHAPES[id].width / 10)); /* (a tenth of the car, so nearly half as long as the car is wide) */ expect(p.boot.high, id).toBeGreaterThan(0.1);
      // On the doors: between the wheels, on paint from end to end but for the gaps between the panels.
      const half = (wordLength(WORD) * p.side.high) / 2; expect(p.side.u - half, id).toBeGreaterThan(p.rear); expect(p.side.u + half, id).toBeLessThan(p.front);
      let on = 0, n = 0; for (let u = -half; u <= half; u += 0.03) for (const v of [-0.4, 0, 0.4]) { n++; if (whatAt(maps.left, p.side.u + u, p.side.v + v * p.side.high) === PAINT) on++; } expect(on / n, id).toBeGreaterThan(0.93);
      // Before the windscreen, in the middle; and not on glass.
      expect(Math.abs(p.bonnet.u), id).toBeLessThan(0.03); const b = p.bonnet; expect(b.side === 'front' ? outAt(maps.front, b.u, b.v) : b.v, id).toBeGreaterThan(1); expect([PAINT, OTHER], id).toContain(whatAt(maps[b.side], b.u, b.v));
      expect(p.boot.side === 'top' ? -p.boot.v : 2, id).toBeGreaterThan(1);
    }
  });
  it('wear the word on the boot where that is flat, not up on the roof behind the number', () => {
    expect(cars.filter((c) => c.places.boot.side === 'rear').map((c) => c.id)).toEqual(expect.arrayContaining(['brz', 'alto']));
  });
  it('are white in the middle and dark at both ends, with a band in the player\'s colour all round', () => {
    cars.forEach(({ id, places }, i) => {
      const [x0, y0] = fieldOf(i), x = x0 + LIVERY.z0, band = 0.445 - (places.drop ?? 0);
      for (const side of [y0 + LIVERY.left, y0 + LIVERY.right]) { expect(sheet.white[at(x, side + 0.6)] > 0 || sheet.white[at(x + 0.3, side + band - 0.115)] > 0, id).toBe(true); expect(sheet.white[at(x + 2, side + 0.7)], id).toBeLessThan(0); expect(sheet.white[at(x - 2, side + 0.7)], id).toBeLessThan(0); for (const z of [-2.1, 0, places.blades === undefined ? 2.1 : places.blades - 0.05]) expect(sheet.own[at(x + z, side + band)], id).toBeGreaterThan(0.03); }
      for (const end of [LIVERY.x0, LIVERY.x0 + LIVERY.rear]) expect(sheet.own[at(x0 + end, y0 + LIVERY.ends + band)], id).toBeGreaterThan(0.03);
    });
  });
  it('read the right way on either side: one side is not the mirror picture of the other', () => {
    for (const [i, { places: p }] of cars.entries()) {
      const [x0, y0] = fieldOf(i), x = x0 + LIVERY.z0 + p.side.u, v = y0 + p.side.v, half = (wordLength(WORD) * p.side.high) / 2;
      // The left edge of the P is one upright stroke; the E at the other end is open. Seen from the left the nose is on the left.
      const stroke = (side: number, u: number): number => { let n = 0; for (let k = -0.45; k <= 0.45; k += 0.05) if (sheet.white[at(x + u, side + v + k * p.side.high)] < 0) n++; return n; };
      const inside = half - 0.21 * p.side.high * 0.5, far = half - 0.2 * p.side.high;
      expect(stroke(LIVERY.left, inside)).toBeGreaterThan(17); expect(stroke(LIVERY.left, -far)).toBeLessThan(15); expect(stroke(LIVERY.right, -inside)).toBeGreaterThan(17); expect(stroke(LIVERY.right, far)).toBeLessThan(15);
    }
  });
  it('have a word that is read from ahead whole on the picture from ahead and on the one from above: a steep bonnet takes its paint from both', () => {
    for (const [i, { id, maps, places: { bonnet: b } }] of cars.entries()) {
      if (b.side !== 'front') continue;
      const [x0, y0] = fieldOf(i), half = (wordLength(WORD) * b.high) / 2, seen = { front: 0, top: 0 }, open = { front: 0, top: 0 };
      // The upright stroke of the P is white from end to end, the far edge of the E is not.
      for (const [count, u] of [[seen, b.u - half + 0.105 * b.high], [open, b.u + half - 0.1 * b.high]] as const) for (let k = -0.35; k < 0.36; k += 0.05) {
        const v = b.v + k * b.high, z = outAt(maps.front, u, v); if (sheet.white[at(x0 + LIVERY.x0 + u, y0 + LIVERY.ends + v)] > 0) count.front++; if (sheet.white[at(x0 + LIVERY.z0 + z, y0 + LIVERY.top + LIVERY.x0 + u)] > 0) count.top++;
      }
      expect(seen.front, id).toBe(15); expect(seen.top, id).toBeGreaterThan(12); expect(open.front, id).toBeLessThan(10); expect(open.top, id).toBeLessThan(10);
    }
  });
  it('have eight numbers in the picture, each white on the player\'s colour', () => {
    for (let n = 0; n < 8; n++) { let white = 0, own = 0; for (let y = 0.01; y < 0.48; y += 0.01) for (let x = 0.01; x < 0.51; x += 0.01) { const i = at(n * LIVERY.digit + x, LIVERY.digits + y); if (sheet.white[i] > 0) white++; if (sheet.own[i] > 0) own++; } expect(white, String(n + 1)).toBeGreaterThan(150); expect(own, String(n + 1)).toBeGreaterThan(500); }
  });
  it('carry words and numbers on the paint, not half under it', () => {
    for (const { id, maps, kit } of cars) {
      const p = kit.mesh.getAttribute('position'), a = kit.mesh.getAttribute('axle'), under: number[] = [];
      for (let i = 0; i < p.count; i++) if (a.getX(i) === KIT.word || a.getX(i) === KIT.number) { const deep = outAt(maps.top, p.getX(i), p.getZ(i)) - p.getY(i); if (deep > 0.002 && deep < 0.05) under.push(Math.round(deep * 1000)); } // (more: that is an aerial)
      expect(under.length, `${id}: ${under.join(' ')} mm`).toBeLessThanOrEqual(2);
    }
  });
  it('carry a light bar on the roof, not in it, and a push bar before the nose', () => {
    for (const { id, kit } of cars) {
      const { body, glass } = playerCar(id), box = new THREE.Box3().setFromBufferAttribute(body.getAttribute('position') as THREE.BufferAttribute), roof = new THREE.Raycaster(new THREE.Vector3(0, 3, kit.bar.z), new THREE.Vector3(0, -1, 0));
      const hits = [body, glass].flatMap((g) => roof.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))).map((h) => h.point.y), over = kit.bar.y - Math.max(...hits);
      expect(over, id).toBeGreaterThan(0.05); expect(over, id).toBeLessThan(0.14); expect(Math.abs(kit.bar.z), id).toBeLessThan(0.4);
      const m = new THREE.Box3().setFromBufferAttribute(kit.mesh.getAttribute('position') as THREE.BufferAttribute);
      expect(m.max.z - box.max.z, id).toBeGreaterThan(0.03); expect(m.max.z - box.max.z, id).toBeLessThan(0.2); expect(m.min.y, id).toBeGreaterThan(0.2); expect(Math.max(m.max.x, -m.min.x), id).toBeLessThan(0.85); expect(m.max.y - box.max.y, id).toBeLessThan(0.65);
      expect(kit.mesh.index!.count / 3, id).toBeLessThan(2700);
    }
  });
  it('have six groups of lamps, red on the left and blue on the right, each with its place for a glow', () => {
    for (const { id, kit } of cars) {
      expect(new Set(kit.lamps.map((l) => l.group)), id).toEqual(new Set([1, 2, 3, 4, 5, 6]));
      for (const l of kit.lamps) expect(l.x > 0, `${id} ${l.group}`).toBe([1, 2, 5].includes(l.group));
      const a = kit.mesh.getAttribute('axle'), c = kit.mesh.getAttribute('color'), seen = new Set<number>();
      for (let i = 0; i < a.count; i++) { const code = a.getX(i); seen.add(code); expect(a.getZ(i), id).toBeGreaterThanOrEqual(0); if (code >= 1 && code <= LAMP_GROUPS) expect([1, 2, 5].includes(code) ? c.getX(i) > c.getZ(i) * 5 : c.getZ(i) > c.getX(i) * 5, `${id} ${code}`).toBe(true); }
      for (const code of [0, 1, 2, 3, 4, 5, 6, KIT.own, KIT.number]) expect(seen.has(code), `${id} ${code}`).toBe(true);
    }
  });
});

describe('PoliceCars', () => {
  const material = new THREE.MeshLambertMaterial(), wheels = [0, 1, 2, 3].map((i) => ({ x: i % 2 ? -0.78 : 0.78, y: -0.2, z: i < 2 ? 1.36 : -1.36, spin: 0, steer: 0, slide: 0 }));
  const view = (slot: number, z: number): PlayerCarView => { const v = new PlayerCarView(material, false, slotColor(slot)); v.setCar(CAR_IDS[slot % CAR_IDS.length]); v.update(new THREE.Vector3(0, 0.57, z), new THREE.Quaternion(), wheels, new THREE.Vector3(), 1 / 60); return v; };
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2, -8); camera.lookAt(0, 1, 20); camera.updateMatrixWorld();
  const here = new THREE.Vector3(), straight = new THREE.Quaternion();
  const scene = new THREE.Scene(), glows = new Glows(new THREE.Scene(), 2), police = new PoliceCars(scene, material, new THREE.MeshLambertMaterial(), 8), all = Array.from({ length: SLOTS }, (_, i) => view(i, i * 12));
  const red = (v: PlayerCarView): number => (v.root.children[0] as THREE.InstancedMesh).instanceColor!.getX(0);
  it('flash once as they turn into police, not every time their lights go on', () => {
    const p = new PoliceCars(new THREE.Scene(), material, new THREE.MeshLambertMaterial(), 8), flash = (p as unknown as { flash: Float32Array }).flash;
    p.prepare();
    const step = (mask: number, lights: number): number => { p.begin(mask, lights, false, 100, 1, 1, BEACONS); return flash[2]; }; // (a second each: a flash is over by then)
    expect([step(0b100, 0b100), step(0b100, 0b100), step(0b100, 0), step(0b100, 0b100)]).toEqual([1, 0, 0, 0]);
    expect([step(0, 0), step(0b100, 0b100)]).toEqual([0, 1]);
  });
  /** One picture with these police cars. */
  const picture = (mask: number, lights = mask, bars: number = BEACONS): boolean => {
    glows.begin(); if (!police.begin(mask, lights, false, 100 + FLASH.hold / 2, 1 / 60, 1, bars)) return false;
    all.forEach((v, i) => { police.dress(i, v); police.car(i, v, false, glows, camera); }); police.end(-1, glows, here, straight, null); return true;
  };

  it('without any police nothing is made and nothing is drawn', () => {
    expect(picture(0)).toBe(false); expect(scene.children).toHaveLength(0); expect(WORLD.kdBeacons.value).toBe(0); expect(red(all[2])).toBeLessThan(2);
  });
  it('makes what it needs bit by bit when nobody asked for it before, then shows it', () => {
    const most = 12 + 7 * CAR_IDS.length; let pictures = 0; while (!picture(0b11) && pictures < 2 * most) pictures++; // (seven for each kind of car, and some for all)
    expect(pictures).toBeGreaterThan(5); expect(pictures).toBeLessThan(most); expect(red(all[0])).toBeGreaterThan(128); expect(red(all[2])).toBeLessThan(2);
  });
  it('draws eight police cars in one more draw for each kind of car, and lights the road with the nearest', () => {
    expect(picture(0xff)).toBe(true);
    const drawn = scene.children.filter((m) => m.visible) as THREE.InstancedMesh[]; expect(drawn).toHaveLength(Math.min(SLOTS, CAR_IDS.length)); expect(drawn.reduce((n, m) => n + m.count, 0)).toBe(SLOTS);
    expect(WORLD.kdBeacons.value).toBe(BEACONS); const z = WORLD.kdBeaconAt.value.map((v) => v.z); expect([...z].sort((a, b) => a - b)).toEqual(z); expect(z[0]).toBeLessThan(1); expect(glows.count).toBeGreaterThan(SLOTS * 2);
    picture(0xff, 0xff, 2); expect(WORLD.kdBeacons.value).toBe(2);
  });
  it('with the lights off it is a police car all the same, without any light', () => {
    picture(0xff, 0); expect(WORLD.kdBeacons.value).toBe(0); expect(glows.count).toBe(0); expect(red(all[5])).toBeGreaterThan(128);
  });
  it('gives every car its own paint back when it is over, also one that is not in the picture', () => {
    all[3].setVisible(false); picture(0xff); expect(picture(0)).toBe(true); expect(all.every((v) => red(v) < 2)).toBe(true); expect(scene.children.some((m) => m.visible)).toBe(false); expect(WORLD.kdBeacons.value).toBe(0); expect(picture(0)).toBe(false);
  });
  it('leaves the car two meshes, and its colour and dents what they were', () => {
    const v = view(1, 0), before = red(v); v.setPolice(1); expect(v.root.children).toHaveLength(2); expect(red(v) % 2).toBeCloseTo(before, 2); v.setDent(1); expect(Math.floor((red(v) % 128) / 2)).toBe(7); v.setPolice(-1); v.setDent(0); expect(red(v)).toBeCloseTo(before, 6);
  });
  it('is seen in the painted mirrors of Low when it is behind, and only then', () => {
    const cabin = new THREE.Group(), mirrors = [0, 1, 2].map((i) => { const m = new THREE.Mesh(); m.position.set(i === 0 ? 0 : i === 1 ? 1 : -1, 0.6, 0.4); m.userData.glass = i === 0 ? INSIDES.brz.mirror : INSIDES.brz.doorMirror; cabin.add(m); return m; }), me = 0;
    const behind = (z: number): number => { const v = view(1, z); police.begin(0b10, 0b10, false, 0, 1 / 60, 1, 2); police.car(1, v, false, glows, camera); police.end(me, glows, here, straight, mirrors); const spots = cabin.children[3] as THREE.InstancedMesh | undefined; return spots?.visible ? spots.count : 0; };
    expect(behind(20)).toBe(0); expect(behind(-15)).toBeGreaterThan(0); expect(behind(-15)).toBeLessThanOrEqual(6); expect(behind(30)).toBe(0);
  });
});
