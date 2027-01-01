// Number plates: where they sit on the six cars at every level of detail, what is written on them and how, and what a room full
// of them draws.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bodyMap } from '../../src/render/bodyMap';
import { GHOST_OPACITY } from '../../src/render/ghostWreck';
import { capitals, closeUp, fitted, NAME, NARROW, NO_NAME, PLATE, PlatePicture, ROWS, runsLeft } from '../../src/render/platePicture';
import { dentPoint, onBar, onFolds, type Lie } from '../../src/render/plateFolds';
import { biggerFrom, FAR, FRAME, hanging, offFrom, PLACES, plateGeometry, plateMaterial, Plates, type PlatePlace } from '../../src/render/plates';
import { PlayerCarView } from '../../src/render/playerCarView';
import { loadCar, playerCar, type Level } from '../../src/render/playerModels';
import { buildKit } from '../../src/render/policeKit';
import { mapOf, placesOf, SIDES, type Maps } from '../../src/render/policePaint';
import { DENT, patchSurface, setRichShaders } from '../../src/render/worldShading';
import { CAR_IDS } from '../../src/vehicle/cars';
import { ORIGIN, SHAPES } from '../../src/vehicle/shapes';
import { allCars } from '../allCars';

await allCars();
beforeAll(async () => { await Promise.all(CAR_IDS.flatMap((id) => [loadCar(id, 0), loadCar(id, 1)])); }, 60000);

/** How far the bodywork is behind the face of a plate, metres, everywhere behind the plate and its holder: the least, and the middle one along its two short edges, which are what one sees from beside the car. `far`: as it is drawn from so many metres. */
function gaps(id: (typeof CAR_IDS)[number], level: Level, end: 'front' | 'rear', far = 0): { least: number; beside: number } {
  const o: PlatePlace = PLACES[id][end], { body, glass } = playerCar(id, level), step = 0.005, m = bodyMap(body, glass, end, step), dir = end === 'front' ? 1 : -1, k = (o.wide / PLATE.wide) * biggerFrom(far);
  const hx = (PLATE.wide / 2 + FRAME.wide) * k, hy = (PLATE.high / 2 + FRAME.wide) * k * Math.cos(o.lean), beside: number[] = [];
  let least = Number.POSITIVE_INFINITY;
  const gap = (y: number, z: number): number => o.z[level] + offFrom(far) - Math.tan(o.lean) * (y - o.y) - z * dir;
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
  it('and stand free of it when they are drawn bigger, from far off', () => {  // (Every level from everywhere: a wreck keeps the level it was made at.)
    for (const level of [0, 1, 2, 3] as const) for (const far of [6, 7, 8, 10, 12, 16, 20, 26, 40]) for (const end of ['front', 'rear'] as const) expect(gaps(id, level, end, far).least, `${end}, level ${level}, from ${far} m`).toBeGreaterThan(0);
  });
  it('and as a police car the front one hangs on its push bar, between the uprights and under the lamps', () => {
    const maps = Object.fromEntries(SIDES.map((s) => [s, mapOf(id, s)])) as Maps, kit = buildKit(maps, placesOf(maps, id), SHAPES[id].width), lamp = kit.lamps.find((l) => l.ahead)!, o = PLACES[id].police, k = o.wide / PLATE.wide;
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
    const high = plateMaterial(null), plain = high.customProgramCacheKey(); setRichShaders(true); try { expect(high.customProgramCacheKey()).not.toBe(plain); } finally { setRichShaders(false); high.dispose(); }
    const m = plateMaterial(null), { vertexShader: v, fragmentShader: s, uniforms } = compiled(m);
    const order = ['attribute vec4 plateState', 'vKdAcross = normalMatrix', 'transformed.z += plateState.z', '#include <project_vertex>'].map((x) => v.indexOf(x));
    expect(order.every((x) => x > 0)).toBe(true); expect([...order].sort((a, b) => a - b)).toEqual(order);
    const steps = ['varying float vKdPart', 'textureGrad( map', '#include <normal_fragment_begin>', 'cross( normal, kdSide )', 'vec3 kdLocal =', 'float kdBeam = kdHead', '#include <opaque_fragment>'].map((x) => s.indexOf(x));
    expect(steps.every((x) => x > 0)).toBe(true); expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    for (const name of ['kdHead', 'kdHeadPos', 'kdHeadDir', 'kdCarLights']) expect(uniforms).toHaveProperty(name);
    expect(m.defines).toHaveProperty('KD_PAINT'); expect(m.defines).not.toHaveProperty('KD_STILL'); expect(m.customProgramCacheKey()).not.toBe(patchSurface(new THREE.MeshLambertMaterial(), 'paint').customProgramCacheKey());
  });
  it('leaves out the very pixels that its car leaves out when one can drive through it', () => {
    const car = compiled(patchSurface(new THREE.MeshLambertMaterial(), 'faded')).fragmentShader, own = compiled(plateMaterial(null)).fragmentShader, pattern = /kdStep = (\( \( kdX[^;]*);/;
    expect(pattern.exec(own)![1]).toBe(pattern.exec(car)![1]); expect(car).toContain('+ 0.5 > opacity * 16.0'); expect(own).toContain('+ 0.5 > vKdPlate.z * 16.0');
    // (After that the steps from pixel to pixel are undefined.)
    const steps = own.indexOf('dFdx( vMapUv ), kdDy = dFdy( vMapUv )'); expect(steps).toBeGreaterThan(0); expect(steps).toBeLessThan(own.indexOf('vKdPlate.z < 1.0'));
  });
});

describe('a pushed-in front', () => {
  it('folds here as it does in the shader', () => {
    for (const text of ['smoothstep( 0.95, 2.15, abs( transformed.z ) )', 'sin( kdMetalAt.yxz * vec3( 7.3, 9.1, 11.7 ) + kdMetalAt.xyx * vec3( 3.1, 2.3, 4.9 ) + vec3( 0.4, 1.9, 3.3 ) )', 'smoothstep( 0.8, 1.25, abs( transformed.z ) ) * ( 1.0 - smoothstep( 1.45, 2.0, abs( transformed.z ) ) )',
      '0.07 * kdWave.z * kdIn, kdFold * ( 0.075 + 0.05 * kdWave.y ) + 0.05 * kdIn * kdWave.x, - sign( transformed.z ) * kdIn * ( 0.4 + 0.15 * kdWave.x + 0.09 * kdWave.y )']) expect(DENT).toContain(text); // (changed there? then plateFolds.ts, dentPoint, too)
    const p = { x: 0.2, y: 0.5, z: 0.7 }; dentPoint(p, 1); expect(p).toEqual({ x: 0.2, y: 0.5, z: 0.7 }); // (nothing moves behind the front axle)
    const q = { x: 0.2, y: 0.5, z: 2.3 }; dentPoint(q, 1); expect(q.z).toBeLessThan(2.2); expect(q.z).toBeGreaterThan(1.6);
  });
  it('carries its plate: nothing of the bodywork comes through it, and it is not far off either', () => {
    for (const id of CAR_IDS) for (const level of [0, 1, 2] as const) for (const [front, hang, low] of [[0.3, 0, 0], [1, 0.27, 0], [1, -0.4, 0], [1, 0.38, ORIGIN]] as const) {
      const o = PLACES[id].front, k = o.wide / PLATE.wide, wide = (PLATE.wide / 2 + FRAME.wide) * k, high = (PLATE.high / 2 + FRAME.wide) * k, screw = PLATE.screw * k, { body, glass } = playerCar(id, level);
      const lie: Lie = onFolds(body, { x: 0, y: o.y, z: o.z[level] }, wide, high, front, low, hang, screw), at = `${id}, level ${level}, ${front} ${hang}`;
      expect(Math.abs(lie.turn), at).toBeLessThan(0.42); expect(Math.abs(lie.lean), at).toBeLessThan(0.42); expect(lie.z, at).toBeLessThan(o.z[level] + 0.02); expect(lie.z, at).toBeGreaterThan(o.z[level] - 0.65);
      // The same bodywork, folded point by point, seen from ahead.
      const folded = body.clone(), p = folded.getAttribute('position').clone(), q = { x: 0, y: 0, z: 0 };
      for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0.8) { q.x = p.getX(i); q.y = p.getY(i); q.z = p.getZ(i); dentPoint(q, front, low); p.setXYZ(i, q.x, q.y, q.z); }
      folded.setAttribute('position', p);
      const m = bodyMap(folded, glass, 'front', 0.01), c = Math.cos(hang), h = Math.sin(hang), s = Math.sign(hang) * screw, gaps: number[] = [];
      for (let j = 0; j < m.nv; j++) for (let i = 0; i < m.nu; i++) {
        const x = m.u0 + i * m.step - lie.x, y = m.v0 + j * m.step - lie.y, z = m.out[j * m.nu + i], u = c * (x - s) + h * y + s, v = c * y - h * (x - s);
        if (Math.abs(u) < wide && Math.abs(v) < high && z === z && z > 1) gaps.push(lie.z - Math.tan(lie.turn) * x - Math.tan(lie.lean) * y - z);
      }
      gaps.sort((a, b) => a - b); expect(gaps[0], at).toBeGreaterThan(-0.012); expect(gaps[Math.floor(gaps.length / 4)], at).toBeLessThan(hang === 0 ? 0.08 : 0.25); // (one that hangs is free of it below)
    }
  });
  it('and so does a push bar', () => {
    const lie = onBar({ x: 0, y: 0.47, z: 2.2 }, 1, 0.3); expect(lie.z).toBeLessThan(2.1); expect(Math.abs(lie.turn)).toBeLessThan(0.42);
  });
});

describe('Plates', () => {
  const wheels = [0, 1, 2, 3].map((i) => ({ x: i % 2 ? -0.78 : 0.78, y: -0.2, z: i < 2 ? 1.36 : -1.36, spin: 0, steer: 0, slide: 0 })), turned = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, 0.5), pos = new THREE.Vector3(2, 1, 30);
  const view = (slot: number): PlayerCarView => { const v = new PlayerCarView(new THREE.MeshLambertMaterial(), false, 0xffffff, new THREE.MeshLambertMaterial()); v.setCar(CAR_IDS[slot % CAR_IDS.length]); v.update(pos, turned, wheels, new THREE.Vector3(), 1 / 60); return v; };
  const scene = new THREE.Scene(), plates = new Plates(scene), m = new THREE.Matrix4(), read = (name: string, i: number): number[] => { const a = plates.mesh.geometry.getAttribute(name); return [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)]; };
  /** Where a point of plate `i` is on the car (above the road), whose body is drawn at `at`, `rot`. */
  const onCar = (i: number, x = 0, y = 0, z = 0, at: THREE.Vector3 = pos, rot: THREE.Quaternion = turned): THREE.Vector3 => { plates.mesh.getMatrixAt(i, m); const p = new THREE.Vector3(x, y, z).applyMatrix4(m).sub(at).applyQuaternion(rot.clone().invert()); p.y += ORIGIN; return p; };
  const draw = (slot: number, v: PlayerCarView, brake = 0, since = 9): void => { plates.begin(); plates.car(slot, v, brake, since); plates.end(); };

  it('of eight cars are one draw, and none without a car', () => {
    plates.begin(); plates.end(); expect(plates.mesh.visible).toBe(false);
    plates.begin(); for (let slot = 0; slot < 8; slot++) plates.car(slot, view(slot), 0, 0); plates.end();
    expect(scene.children).toEqual([plates.mesh]); expect(plates.mesh.visible).toBe(true); expect(plates.mesh.count).toBe(16);
    plates.begin(); for (let slot = 0; slot < 12; slot++) plates.car(slot, view(slot), 0, 0); plates.end(); expect(plates.mesh.count).toBe(16);
  });
  it('are where the car is, each with its own row, to be read from ahead and from behind', () => {
    const v = view(2), o = PLACES[v.carId]; draw(5, v, 0.5); const on = (i: number, x = 0, y = 0, z = 0) => onCar(i, x, y, z, v.bodyPos, v.bodyRot);
    expect(on(0).distanceTo(new THREE.Vector3(0, o.front.y, o.front.z[v.level]))).toBeLessThan(1e-5); expect(on(1).distanceTo(new THREE.Vector3(0, o.rear.y, -o.rear.z[v.level]))).toBeLessThan(1e-5);
    // The end of the name is on the reader's right: ahead of the car that is its left side, behind it its right one. And the faces look outward, the one that leans back a little up.
    expect(on(0, 0.2).x).toBeGreaterThan(0.1); expect(on(1, 0.2).x).toBeLessThan(-0.1); expect(on(0, 0, 0, 0.1).z).toBeGreaterThan(on(0).z); expect(on(1, 0, 0, 0.1).z).toBeLessThan(on(1).z); expect(on(1, 0, 0, 0.1).y).toBeGreaterThan(on(1).y + 0.02); expect(on(1, 0, 0.05).z).toBeGreaterThan(on(1).z);
    expect(read('plateState', 0)).toEqual([5, 1, 0, -1]); expect(read('plateState', 1)).toEqual([5, 1, 0, 0.5]);
  });
  it('fade with their car, and give way with its front', () => {
    const v = view(1), o = PLACES[v.carId]; v.setFaded(true); v.setDent(0.3); draw(1, v);
    expect(read('plateState', 0)[1]).toBeCloseTo(GHOST_OPACITY); expect(read('plateState', 0)[2]).toBeCloseTo(0.3); expect(read('plateState', 1)[2]).toBe(0);
    expect(onCar(0, 0, 0, 0, v.bodyPos, v.bodyRot).z).toBeLessThan(o.front.z[v.level] - 0.03); expect(onCar(1, 0, 0, 0, v.bodyPos, v.bodyRot).z).toBeCloseTo(-o.rear.z[v.level], 5);
    const level = onCar(0, 0.2, 0, 0, v.bodyPos, v.bodyRot).y - onCar(0, -0.2, 0, 0, v.bodyPos, v.bodyRot).y; expect(Math.abs(level)).toBeLessThan(0.02); // (a crack does not cost a screw)
  });
  it('are bigger from far off, and as they are from near by', () => {
    const v = view(2), size = (far: number): number => { v.setDistance(far); draw(2, v); return onCar(1, PLATE.wide / 2).distanceTo(onCar(1, -PLATE.wide / 2)); }, own = PLACES[v.carId].rear.wide;
    expect(size(0)).toBeCloseTo(own); expect(read('plateView', 1)).toEqual([0.5, 0.5, 1, 1]); expect(size(FAR.plate[0])).toBeCloseTo(own); expect(size(30)).toBeCloseTo(own * (1 + FAR.bigger));
    let last = 0; for (let far = 0; far < 40; far += 0.5) { const now = size(far); expect(now).toBeGreaterThanOrEqual(last - 1e-6); expect(now - last).toBeLessThan(last ? 0.012 : 1); last = now; } // (by degrees: nobody sees it grow)
  });
  it('of our own car too, which is drawn in full from anywhere', () => {
    const v = view(2), size = (far?: number): number => { plates.begin(); plates.car(2, v, 0, 0, far); plates.end(); return onCar(1, PLATE.wide / 2).distanceTo(onCar(1, -PLATE.wide / 2)); };
    v.setDistance(0); const own = size(); expect(own).toBeCloseTo(PLACES[v.carId].rear.wide); expect(size(30)).toBeCloseTo(own * (1 + FAR.bigger)); expect(v.distance).toBe(0);
  });
  it('of a police car hang on the push bar', () => {
    const v = view(0); v.setPolice(0); draw(0, v); expect(onCar(0, 0, 0, 0, v.bodyPos, v.bodyRot).z).toBeCloseTo(PLACES[v.carId].police.z[2], 5);
  });
  it('of a wreck: the one in front hangs from one of its screws, the other one stays where it was', () => {
    for (const [slot, police] of [[3, false], [2, false], [4, true]] as const) {
      plates.begin(); plates.wreck(slot, 'brz', pos, turned, 2, police, 0, 4); plates.end(); const side = Math.sign(hanging(slot, 9)), k = PLACES.brz[police ? 'police' : 'front'].wide / PLATE.wide, before = [1, -1].map((s) => onCar(0, (side * s * PLATE.screw) / 1));
      plates.begin(); plates.wreck(slot, 'brz', pos, turned, 2, police, 9, 4); plates.end(); const after = [1, -1].map((s) => onCar(0, (side * s * PLATE.screw) / 1));
      expect(plates.mesh.count).toBe(2); expect(before[0].distanceTo(after[0])).toBeLessThan(1e-3); expect(before[1].y - after[1].y).toBeGreaterThan(0.08 * k); expect(after[1].y).toBeGreaterThan(0.08); // (not in the road)
      expect(onCar(1).distanceTo(new THREE.Vector3(0, PLACES.brz.rear.y, -PLACES.brz.rear.z[2]))).toBeLessThan(1e-5);
    }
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
  it('is that of everyone in the room, and alone on the road the one we have here, whatever this browser keeps', () => {
    const { texts } = page(), plates = new Plates(new THREE.Scene()), room = { players: [{ id: 0, nickname: 'Ann' }, { id: 2, nickname: 'Ben' }] }; texts();
    const kept = vi.fn(() => 'Another tab'); vi.stubGlobal('localStorage', { getItem: kept });
    plates.names(null, 'Cem', []); expect(texts()).toEqual(['CEM']);
    plates.names(room, 'Cem', []); expect(texts()).toEqual(['ANN', 'BEN']); plates.names(room, 'Cem', []); expect(texts()).toEqual([]);
    plates.names(null, 'Cem', []); expect(texts()).toEqual(['CEM']); plates.names(null, 'Cem 2', []); expect(texts()).toEqual(['CEM 2']); plates.names(null, '', []); expect(texts()).toEqual([NO_NAME]);
    expect(kept).not.toHaveBeenCalled();
  });
  it('stays on a wreck when its driver has left and somebody else has come into that place', () => {
    const { texts } = page(), plates = new Plates(new THREE.Scene()), ann = { id: 0, nickname: 'Ann' }, ben = { id: 2, nickname: 'Ben' }, dan = { id: 2, nickname: 'Dan' }, wreck = [false, false, true]; texts();
    plates.names({ players: [ann, ben] }, '', []); expect(texts()).toEqual(['ANN', 'BEN']);
    for (const players of [[ann, ben], [ann], [ann, dan]]) { plates.names({ players }, '', wreck); expect(texts()).toEqual([]); }
    plates.names({ players: [ann, dan] }, '', []); expect(texts()).toEqual(['DAN']); // (it is gone)
    plates.names(null, '', []); texts(); plates.names({ players: [ann, ben] }, '', wreck); expect(texts()).toEqual(['ANN', 'BEN']); // (we come into a room where it lies there already)
  });
});
