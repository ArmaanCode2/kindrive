// Number plates: where they sit on the six cars at every level of detail, what is written on them and how, and what a room full
// of them draws.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bodyMap } from '../../src/render/bodyMap';
import { GHOST_OPACITY } from '../../src/render/ghostWreck';
import { capitals, closeUp, fitted, NAME, NARROW, NO_NAME, PLATE, PlatePicture, ROWS, runsLeft } from '../../src/render/platePicture';
import { FAR, FRAME, hanging, PLACES, plateGeometry, plateMaterial, Plates, type PlatePlace } from '../../src/render/plates';
import { PlayerCarView } from '../../src/render/playerCarView';
import { loadCar, playerCar, type Level } from '../../src/render/playerModels';
import { buildKit } from '../../src/render/policeKit';
import { mapOf, placesOf, SIDES, type Maps } from '../../src/render/policePaint';
import { dented, patchSurface } from '../../src/render/worldShading';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ORIGIN } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();
beforeAll(async () => { await Promise.all(CAR_IDS.flatMap((id) => [loadCar(id, 0), loadCar(id, 1)])); }, 60000);

/** How far the bodywork is behind the face of a plate, metres, everywhere behind the plate and its holder: the least, and the middle one along its two short edges, which are what one sees from beside the car. */
function gaps(id: (typeof CAR_IDS)[number], level: Level, end: 'front' | 'rear'): { least: number; beside: number } {
  const o: PlatePlace = PLACES[id][end], { body, glass } = playerCar(id, level), step = 0.005, m = bodyMap(body, glass, end, step), dir = end === 'front' ? 1 : -1, k = o.wide / PLATE.wide;
  const hx = (PLATE.wide / 2 + FRAME.wide) * k, hy = (PLATE.high / 2 + FRAME.wide) * k * Math.cos(o.lean), beside: number[] = [];
  let least = Number.POSITIVE_INFINITY;
  const gap = (y: number, z: number): number => o.z[level] - Math.tan(o.lean) * (y - o.y) - z * dir;
  for (let j = 0; j < m.nv; j++) for (let i = 0; i < m.nu; i++) {
    const x = Math.abs(m.u0 + i * step), y = m.v0 + j * step, z = m.out[j * m.nu + i];
    if (x > hx || Math.abs(y - o.y) > hy) continue;
    const g = z === z ? gap(y, z) : 9;
    least = Math.min(least, g);
    if (x > hx - step) beside.push(g);
  }
  const p = body.getAttribute('position'); // (and nothing thinner than the steps of the map)
  for (let i = 0; i < p.count; i++) if (p.getZ(i) * dir > 1 && Math.abs(p.getX(i)) < hx && Math.abs(p.getY(i) - o.y) < hy) least = Math.min(least, gap(p.getY(i), p.getZ(i)));
  beside.sort((a, b) => a - b);
  return { least, beside: beside[beside.length >> 1] };
}

describe.each(CAR_IDS)('the plates of the %s', (id) => {
  it('sit right before the bodywork at every level of detail: nothing sticks through, and their holders reach into it', () => {
    for (const level of [0, 1, 2, 3] as const) for (const end of ['front', 'rear'] as const) {
      const { least, beside } = gaps(id, level, end), at = `${end}, level ${level}`;
      expect(least, at).toBeGreaterThan(0.0015); expect(least, at).toBeLessThan(0.006);
      if (level < 3) expect(beside, at).toBeLessThan(FRAME.deep); // (from 110 m on nobody sees that)
    }
  });
  it('and as a police car the front one hangs on its push bar, between the uprights and under the lamps', () => {
    const maps = Object.fromEntries(SIDES.map((s) => [s, mapOf(id, s)])) as Maps, kit = buildKit(maps, placesOf(maps)), lamp = kit.lamps.find((l) => l.ahead)!, o = PLACES[id].police, k = o.wide / PLATE.wide;
    const bar = lamp.z - 0.012; // the face of the bar across (policeKit.ts)
    for (const z of o.z) { expect(z - bar, id).toBeGreaterThan(0.001); expect(z - bar, id).toBeLessThan(0.006); }
    expect((PLATE.wide / 2 + FRAME.wide) * k).toBeLessThan(0.225); // between the uprights
    expect(o.y + (PLATE.high / 2 + FRAME.wide) * k, id).toBeLessThan(lamp.y - 0.035); expect(o.y, id).toBeGreaterThan(0.36);
  });
});

describe('the plate itself', () => {
  const g = plateGeometry(), p = g.getAttribute('position'), uv = g.getAttribute('uv'), n = g.getAttribute('normal');
  it('is a face with the whole picture on it, a holder round it and two lamps over it, all seen from outside', () => {
    const box = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute), kinds = new Set<number>();
    expect(box.max.x).toBeCloseTo(PLATE.wide / 2 + FRAME.wide, 4); expect(box.min.y).toBeCloseTo(-PLATE.high / 2 - FRAME.wide, 4); expect(box.min.z).toBeCloseTo(-FRAME.deep, 4);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3(), t = g.index!;
    for (let i = 0; i < t.count; i += 3) {
      const [i0, i1, i2] = [t.getX(i), t.getX(i + 1), t.getX(i + 2)]; a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1).sub(a); c.fromBufferAttribute(p, i2).sub(a);
      if (b.cross(c).length() < 1e-9) continue;
      out.fromBufferAttribute(n, i0).add(a.fromBufferAttribute(n, i1)).add(a.fromBufferAttribute(n, i2)); expect(b.dot(out), `triangle ${i / 3}`).toBeGreaterThan(0);
    }
    for (let i = 0; i < p.count; i++) if (uv.getX(i) > -1) { expect(uv.getX(i)).toBeCloseTo(0.5 + p.getX(i) / PLATE.wide, 5); expect(uv.getY(i)).toBeCloseTo(0.5 + p.getY(i) / PLATE.high, 5); expect(p.getZ(i)).toBe(0); } else kinds.add(uv.getX(i));
    expect(kinds.size).toBe(3); expect(t.count / 3).toBeLessThan(420);
  });

  const compiled = (m: THREE.MeshLambertMaterial) => {
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    m.onBeforeCompile(shader as never, null as never);
    return shader;
  };
  it('is paint like the car it is on, with every addition in its place', () => {
    const m = plateMaterial(null), { vertexShader: v, fragmentShader: s, uniforms } = compiled(m);
    // First where it is on the car, then the dents of the car, then where that is in the world.
    const order = ['attribute vec4 platePlace', 'vKdAcross = normalMatrix', 'transformed.yz += platePlace.xy', 'kdDent =', '#include <project_vertex>'].map((x) => v.indexOf(x));
    expect(order.every((x) => x > 0)).toBe(true); expect([...order].sort((a, b) => a - b)).toEqual(order);
    const steps = ['varying float vKdPart', 'textureGrad( map', '#include <normal_fragment_begin>', 'cross( normal, kdSide )', 'vec3 kdLocal =', 'float kdBeam = kdHead', '#include <opaque_fragment>'].map((x) => s.indexOf(x));
    expect(steps.every((x) => x > 0)).toBe(true); expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    for (const name of ['kdHead', 'kdHeadPos', 'kdHeadDir', 'kdCarLights']) expect(uniforms).toHaveProperty(name);
    expect(m.defines).toHaveProperty('KD_PAINT'); expect(m.defines).not.toHaveProperty('KD_STILL'); expect(m.customProgramCacheKey()).not.toBe(patchSurface(new THREE.MeshLambertMaterial(), 'paint').customProgramCacheKey());
  });
  it('leaves out the very pixels that its car leaves out when one can drive through it', () => {
    const car = compiled(patchSurface(new THREE.MeshLambertMaterial(), 'faded')).fragmentShader, own = compiled(plateMaterial(null)).fragmentShader, pattern = /kdStep = (\( \( kdX[^;]*);/;
    expect(pattern.exec(own)![1]).toBe(pattern.exec(car)![1]); expect(car).toContain('+ 0.5 > opacity * 16.0'); expect(own).toContain('+ 0.5 > vKdPlate.z * 16.0');
  });
});

describe('Plates', () => {
  const wheels = [0, 1, 2, 3].map((i) => ({ x: i % 2 ? -0.78 : 0.78, y: -0.2, z: i < 2 ? 1.36 : -1.36, spin: 0, steer: 0, slide: 0 })), turned = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 0.5), pos = new THREE.Vector3(2, 1, 30);
  const view = (slot: number): PlayerCarView => { const v = new PlayerCarView(new THREE.MeshLambertMaterial(), false, 0xffffff, new THREE.MeshLambertMaterial()); v.setCar(CAR_IDS[slot % CAR_IDS.length]); v.update(pos, turned, wheels, new THREE.Vector3(), 1 / 60); return v; };
  const scene = new THREE.Scene(), plates = new Plates(scene), m = new THREE.Matrix4(), read = (name: string, i: number): number[] => { const a = plates.mesh.geometry.getAttribute(name); return [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)]; };

  it('of eight cars are one draw, and none without a car', () => {
    plates.begin(); plates.end(); expect(plates.mesh.visible).toBe(false);
    plates.begin(); for (let slot = 0; slot < 8; slot++) plates.car(slot, view(slot), 0, 0); plates.end();
    expect(scene.children).toEqual([plates.mesh]); expect(plates.mesh.visible).toBe(true); expect(plates.mesh.count).toBe(16);
    plates.begin(); for (let slot = 0; slot < 12; slot++) plates.car(slot, view(slot), 0, 0); plates.end(); expect(plates.mesh.count).toBe(16);
  });
  it('are where the car is, each with its own row, front and rear', () => {
    const v = view(2); v.motion.offset.set(0, 0, 0); plates.begin(); plates.car(5, v, 0.5, 0); plates.end();
    plates.mesh.getMatrixAt(0, m); const at = new THREE.Vector3(0, ORIGIN, 0).applyMatrix4(m); expect(at.distanceTo(v.bodyPos)).toBeLessThan(1e-5);
    const o = PLACES[v.carId]; expect(read('platePlace', 0)[1]).toBeCloseTo(o.front.z[v.level], 5); expect(read('platePlace', 1)[1]).toBeCloseTo(-o.rear.z[v.level], 5); expect(read('plateState', 0)).toEqual([5, 1, 0, 0.5]); expect(read('plateState', 1)).toEqual([5, 1, 0, 0.5]);
  });
  it('fade with their car, and carry its dents', () => {
    const v = view(1); v.setFaded(true); v.setDent(0.3); plates.begin(); plates.car(1, v, 0, 0); plates.end();
    expect(read('plateState', 0)[1]).toBeCloseTo(GHOST_OPACITY); expect(plates.mesh.instanceColor!.getX(0)).toBe(dented(1, 0.3)); expect(read('plateState', 0)[2]).toBe(0); // (a crack does not cost a screw)
    expect(read('platePlace', 0)[1]).toBeGreaterThan(PLACES[v.carId].front.z[v.level]); expect(read('platePlace', 1)[1]).toBeCloseTo(-PLACES[v.carId].rear.z[v.level], 5);
  });
  it('are bigger from far off, and as they are from near by', () => {
    const v = view(2), size = (far: number): number => { v.setDistance(far); plates.begin(); plates.car(2, v, 0, 0); plates.end(); return read('platePlace', 1)[3] * PLATE.wide; }, own = PLACES[v.carId].rear.wide;
    expect(size(0)).toBeCloseTo(own); expect(size(FAR.plate[0])).toBeCloseTo(own); expect(size(30)).toBeCloseTo(own * (1 + FAR.bigger)); expect(read('platePlace', 1)[1]).toBeCloseTo(-PLACES[v.carId].rear.z[v.level] - FAR.off, 4);
    let last = 0; for (let far = 0; far < 40; far += 0.5) { const now = size(far); expect(now).toBeGreaterThanOrEqual(last); expect(now - last).toBeLessThan(last ? 0.012 : 1); last = now; } // (by degrees: nobody sees it grow)
  });
  it('of a police car hang on the push bar', () => {
    const v = view(0); v.setPolice(0); plates.begin(); plates.car(0, v, 0, 0); plates.end(); expect(read('platePlace', 0)[1]).toBeCloseTo(PLACES[v.carId].police.z[2], 5);
  });
  it('of a wreck: the one in front hangs from a screw, and both fold as the wreck does, which is drawn from its middle', () => {
    plates.begin(); plates.wreck(3, 'brz', pos, turned, 2, false, 9, 4); plates.wreck(4, 'brz', pos, turned, 2, true, 9, 4); plates.end();
    expect(plates.mesh.count).toBe(4); expect(Math.abs(read('plateState', 0)[2])).toBeGreaterThan(0.2); expect(read('plateState', 1)[2]).toBe(0);
    // In the world both are at the same height, whichever way it is worked out.
    const high = (i: number): number => { plates.mesh.getMatrixAt(i, m); return new THREE.Vector3(0, read('platePlace', i)[0], 0).applyMatrix4(m).y; }; expect(high(1)).toBeCloseTo(high(3), 5);
    expect(read('platePlace', 1)[0]).toBeCloseTo(PLACES.brz.rear.y - ORIGIN, 5); expect(read('platePlace', 3)[0]).toBeCloseTo(PLACES.brz.rear.y, 5);
  });
  it('falls from its screw, swings and comes to rest', () => {
    for (let slot = 0; slot < 8; slot++) {
      expect(Math.abs(hanging(slot, 0))).toBeLessThan(0.001); expect(hanging(slot, 0)).not.toBe(0); const rest = hanging(slot, 9); expect(Math.abs(rest)).toBeGreaterThan(0.2); expect(Math.abs(rest)).toBeLessThan(0.45);
      let most = 0; for (let t = 0; t < 2; t += 0.02) most = Math.max(most, Math.abs(hanging(slot, t))); expect(most).toBeGreaterThan(Math.abs(rest) * 1.2); expect(most).toBeLessThan(0.75);
    }
  });
});

describe('the name on it', () => {
  it('fills the plate when it is short, gets narrower when it is long, and then smaller: it is never wider or higher than its place', () => {
    for (const [wide, high, capital] of [[60, 72, 70], [420, 72, 70], [760, 74, 70], [1500, 92, 70], [9000, 400, 70], [20, 900, 70], [0, 0, 70]]) {
      const [across, tall] = fitted(wide, high, capital);
      expect(wide * across).toBeLessThanOrEqual(NAME.wide + 1e-6); expect(high * tall).toBeLessThanOrEqual(NAME.high + 1e-6); expect(across).toBeGreaterThan(0); expect(across / tall).toBeGreaterThanOrEqual(NARROW - 1e-9); expect(across).toBeLessThanOrEqual(tall);
    }
    expect(fitted(200, 72, 70)[1] * 70).toBeCloseTo(NAME.capital); expect(fitted(200, 72, 70)[0]).toBe(fitted(200, 72, 70)[1]); // (three letters: as high as there is room, and not squeezed)
    // Its place is clear of the sign, the screws and the rim.
    const right = PLATE.wide * 1000; expect(NAME.x - NAME.wide / 2).toBeGreaterThan(75); expect(NAME.x + NAME.wide / 2).toBeLessThan(right / 2 + PLATE.screw * 1000 - 5); expect(NAME.y + NAME.high / 2).toBeLessThan(PLATE.high * 1000 - 8);
  });
  it('is shown alone from far off, all of it, inside the plate and without the sign', () => {
    for (const [wide, high] of [[404, 40], [404, 78], [150, 64], [285, 64], [20, 64], [404, 6]]) {
      const [x, y, w, h] = closeUp(wide, high), W = PLATE.wide * 1000, H = PLATE.high * 1000, left = NAME.x - wide / 2, top = 1 - NAME.y / H;
      expect(x - w / 2).toBeLessThan(left / W); expect(x + w / 2).toBeGreaterThan((left + wide) / W); expect(y - h / 2).toBeLessThan(top - high / 2 / H); expect(y + h / 2).toBeGreaterThan(top + high / 2 / H);
      expect(x - w / 2).toBeGreaterThan(70 / W); for (const v of [x + w / 2, y + h / 2]) expect(v).toBeLessThanOrEqual(1); expect(y - h / 2).toBeGreaterThanOrEqual(0);
      expect(w / h).toBeGreaterThan(0.7); expect(w / h).toBeLessThan(1.45); // (the letters keep their shape, more or less)
    }
    expect(closeUp(150, 64)[3]).toBeLessThan(0.8); // a third bigger and more
  });
  it('stands in capitals where every computer has them, and other scripts stay as they are', () => {
    expect(['Ann', 'Groß', 'dœ', 'Жук', 'ανα', 'გიო', 'Łuk🚗x', '山田', 'xX_7_Xx'].map(capitals)).toEqual(['ANN', 'GROß', 'DŒ', 'ЖУК', 'ΑΝΑ', 'გიო', 'ŁUK🚗X', '山田', 'XX_7_XX']);
  });
  it('runs from right to left when its first letter does', () => {
    expect(['Ann', 'שלום', '7 سارة!', '🚗 Ben', 'Ann سارة', '123', ''].map(runsLeft)).toEqual([false, true, true, false, false, false, false]);
  });

  /** A page with a canvas that notes what is drawn on it. */
  const page = (letters: Promise<unknown> = Promise.resolve()) => {
    const calls: { name: string; args: unknown[] }[] = [];
    const g = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => (k in o ? o[k] : (...args: unknown[]) => { calls.push({ name: k, args }); return k === 'measureText' ? { actualBoundingBoxLeft: 0, actualBoundingBoxRight: 60 * String(args[0]).length, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 0 } : { addColorStop: () => {} }; }), set: (o, k: string, v) => { o[k] = v; return true; } });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g }), fonts: { load: () => letters } });
    const texts = (): unknown[] => calls.splice(0).filter((c) => c.name === 'fillText').map((c) => c.args[0]).filter((t) => t !== 'K');
    return { calls, texts };
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is painted only when it is another one, in its own row, and all again when the letters have come', async () => {
    let come = (): void => {}; const { calls, texts } = page(new Promise<void>((r) => { come = r; })), picture = new PlatePicture();
    expect(texts()).toEqual(Array.from({ length: ROWS }, () => NO_NAME));
    picture.name(3, 'Ben'); const version = picture.texture!.version, clip = calls.findIndex((c) => c.name === 'clip'), first = calls.findIndex((c) => c.name === 'fillText');
    expect(calls.find((c) => c.name === 'rect')!.args).toEqual([0, 3 * PLATE.pixels[1], PLATE.pixels[0], PLATE.pixels[1]]); expect(clip).toBeGreaterThan(-1); expect(first).toBeGreaterThan(clip);
    expect(texts()).toEqual(['BEN']);
    picture.name(3, 'Ben'); picture.name(9, 'Nobody'); expect(texts()).toEqual([]); expect(picture.texture!.version).toBe(version);
    come(); await Promise.resolve(); await Promise.resolve();
    expect(texts()).toEqual(Array.from({ length: ROWS }, (_, i) => (i === 3 ? 'BEN' : NO_NAME))); expect(picture.texture!.version).toBeGreaterThan(version);
    picture.name(3, ''); expect(texts()).toEqual([NO_NAME]);
  });
});
