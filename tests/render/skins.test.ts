// Cars with pictures on their paint (skins/): only those have any, whoever drives them; and nothing on them runs from one picture into another.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LOOKS } from '../../src/render/carModel';
import { GhostWreckView } from '../../src/render/ghostWreck';
import { geometry, join, slab, MAT } from '../../src/render/heroCars';
import { OWN_LOOKS, unpackMesh, type CarPack, type CarParts, type Look, type Raw } from '../../src/render/models/pack';
import { flakePixels, FLAKES, GLOSSY, PAINTS, paintOf } from '../../src/render/paints';
import { slotColor, soloColor, worn } from '../../src/render/playerColors';
import { PlayerCarView } from '../../src/render/playerCarView';
import { loadCar, packOf, playerCar, playerWheel, showCar } from '../../src/render/playerModels';
import { codeOf, hasSkin, isPictured, loadSkin, PICTURED, skinFits, wovenOf, WEAVES } from '../../src/render/skins';
import { coatOf } from '../../src/render/skins/coat';
import { patchSurface } from '../../src/render/worldShading';
import { CAR_IDS, carsOf } from '../../src/vehicle/cars';

const fine = { m4: () => import('../../src/render/models/m4Fine'), amg: () => import('../../src/render/models/amgFine') } as Record<string, () => Promise<{ PARTS: CarParts }>>;
const mid = { m4: () => import('../../src/render/models/m4Mid'), amg: () => import('../../src/render/models/amgMid') } as Record<string, () => Promise<{ PARTS: CarParts }>>;
beforeAll(async () => { for (const id of CAR_IDS) { await loadCar(id, 2); showCar(id); } });

describe('the paint', () => {
  it('is the driver\'s on every other car, and its own on the sports cars, for every player', () => {
    for (const id of CAR_IDS) for (let slot = 0; slot < 8; slot++) expect(worn(id, slotColor(slot))).toBe(PICTURED.includes(id) ? 0xffffff : PAINTS[id]?.color ?? slotColor(slot));
    expect(carsOf('sports').filter((id) => id !== 'nano').sort()).toEqual([...GLOSSY, ...PICTURED].sort()); // (all sports cars but the Nano)
    expect(new Set(GLOSSY.map((id) => PAINTS[id]!.color)).size).toBe(GLOSSY.length);
    expect(soloColor('nano')).toBe(0xe8600f); expect(worn('nano', soloColor('nano'))).toBe(0xe8600f);
  });
  it('is the one material of all other cars, and one of its own for each of these, made once', () => {
    const base = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'paint'), faded = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'faded');
    for (const id of CAR_IDS) if (!isPictured(id) && !GLOSSY.includes(id)) expect(coatOf(base, id)).toBe(base);
    const [a, b] = PICTURED.map((id) => coatOf(base, id) as THREE.MeshLambertMaterial);
    expect(a).not.toBe(b); expect(coatOf(base, PICTURED[0])).toBe(a); expect(coatOf(faded, PICTURED[0])).not.toBe(a);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey()); expect(a.customProgramCacheKey()).not.toBe(base.customProgramCacheKey()); // (one more shader, not one for each car)
    expect(a.defines).toHaveProperty('KD_SKIN'); expect(a.defines).toHaveProperty('KD_GLOSS'); expect(a.defines).not.toHaveProperty('KD_COAT'); for (const k of ['KD_SKIN', 'KD_GLOSS', 'KD_COAT']) expect(base.defines).not.toHaveProperty(k);
  });
  it('without pictures has the same finish: one more shader for all of them, and each its own numbers', () => {
    const base = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'paint'), faded = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'faded'), all = GLOSSY.map((id) => coatOf(base, id) as THREE.MeshLambertMaterial);
    expect(new Set(all).size).toBe(GLOSSY.length); expect(new Set(all.map((m) => m.customProgramCacheKey())).size).toBe(1);
    expect(new Set([base, all[0], coatOf(base, PICTURED[0]), faded, coatOf(faded, GLOSSY[0])].map((m) => m.customProgramCacheKey())).size).toBe(5);
    GLOSSY.forEach((id, i) => {
      expect(coatOf(base, id)).toBe(all[i]); expect(all[i].defines).toHaveProperty('KD_GLOSS'); expect(all[i].defines).toHaveProperty('KD_COAT'); expect(all[i].defines).not.toHaveProperty('KD_SKIN');
      const s = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader }; all[i].onBeforeCompile(s as never, null as never);
      expect(s.uniforms.kdPaint).toBe(paintOf(id)!.kdPaint); expect(s.uniforms.kdPaper).toBeUndefined();
    });
    expect(paintOf('nano')).toBeNull(); expect(paintOf('m4')).toBeNull();
  });
  it('without pictures is not on a police car: that has the paint of all police cars', () => {
    const base = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'paint');
    for (const id of GLOSSY) { expect(worn(id, 0x2f6fde, true)).toBe(0x2f6fde); expect(coatOf(base, id, true)).toBe(base); }
    for (const id of PICTURED) expect(coatOf(base, id, true)).toBe(coatOf(base, id)); // (these have pictures beside the paint)
    const view = new PlayerCarView(base, false, slotColor(3)); view.setCar('brz');
    const body = (): THREE.InstancedMesh => view.root.children[0] as THREE.InstancedMesh;
    expect(body().material).toBe(coatOf(base, 'brz')); expect(view.bodyColor).toBe(PAINTS.brz!.color);
    view.setPolice(3); expect(body().material).toBe(base); expect(view.bodyColor).toBe(slotColor(3));
    view.setPolice(-1); expect(body().material).toBe(coatOf(base, 'brz'));
    const wrecks = new GhostWreckView(new THREE.Group(), 2, base), wreck = wrecks.meshes[LOOKS.length + CAR_IDS.indexOf('brz')], at = new THREE.Vector3(), turn = new THREE.Quaternion();
    for (const [police, paint] of [[-1, coatOf(base, 'brz')], [3, base]] as const) { wrecks.begin(); wrecks.addPlayer(at, turn, slotColor(3), 'brz', police); wrecks.end(); expect(wreck.material).toBe(paint); }
  });
  it('has flakes that lean to all sides alike, or a car far off would look as if the light came from elsewhere', () => {
    const px = flakePixels(1), n = FLAKES.size * FLAKES.size, mean = [0, 0, 0, 0]; for (let i = 0; i < px.length; i++) mean[i % 4] += px[i] / n;
    for (const m of mean) expect(Math.abs(m - 127.5)).toBeLessThan(3);
  });
  it('gives way on a police car: the band is the driver\'s colour alone, whatever the car\'s own paint is', () => {
    const vertex = (m: THREE.Material): string => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader }; m.onBeforeCompile(s as never, null as never); return s.vertexShader; };
    const base = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'paint'), own = /#ifdef KD_SKIN\s+vColor\.rgb = mod\( instanceColor, 2\.0 \);/;
    for (const id of PICTURED) { expect(worn(id, 0x2f6fde, true)).toBe(0x2f6fde); const text = vertex(coatOf(base, id)); expect(text).toMatch(own); expect(text.search(own)).toBeGreaterThan(text.indexOf('mod( instanceColor, 2.0 ), surface.w')); }
  });
  it('waits for its pictures; a car without any has nothing to wait for', () => {
    for (const id of CAR_IDS) { expect(hasSkin(id)).toBe(!isPictured(id)); expect(skinFits(id, true, true)).toBe(!isPictured(id)); }
  });
});

describe('the shapes', () => {
  it('only these say for a point where it lies on a picture', () => {
    for (const id of CAR_IDS) for (const g of [playerCar(id, 2).body, playerCar(id, 2).hood, playerCar(id, 2).whole, playerWheel(id, 2)]) expect(g.getAttribute('skin') !== undefined, id).toBe(isPictured(id));
  });
  it('what has no picture is nothing in a shape that is joined with one that has, wherever it stands in the row', () => {
    const own: Look[] = [{ color: 0xffffff, surface: [0, 0, 0, 0], metal: 0, rough: 1, mark: [1, 0, 0, 0, 0, 1] }];
    const r: Raw = { p: new Float32Array(9), n: new Int8Array(9), m: new Uint8Array(3).fill(OWN_LOOKS), a: new Uint8Array(3).fill(255), t: Uint16Array.of(0, 1, 2), s: Float32Array.of(0.1, 0.2, 0.3, 0.4, 0.5, 0.6) };
    const box = slab(1, 1, 1, 0, 0, 0, MAT.trim), n = box.getAttribute('position').count;
    for (const [parts, at] of [[[box, geometry(r, own)], n], [[geometry(r, own), box], 0]] as const) {
      const s = join(parts).getAttribute('skin'); expect(s.count).toBe(n + 3);
      for (let i = 0; i < s.count; i++) expect(s.getZ(i)).toBe(i >= at && i < at + 3 ? 1 : 0);
      expect(s.getX(at)).toBeCloseTo(0.1); expect(s.getY(at + 2)).toBeCloseTo(0.6);
    }
  });
  for (const id of PICTURED) it(`${id}: every look names a picture the car has, and no more weaves than the shader knows`, () => {
    const p: CarPack = packOf(id), s = p.pictures!; expect(s).toBeDefined(); expect(s.bumps).toHaveLength(s.sheets); expect(s.sheets).toBeLessThanOrEqual(6);
    const looks = p.looks as readonly Look[], { table, at } = wovenOf(looks); expect(table.length).toBeLessThanOrEqual(WEAVES);
    looks.forEach((l, i) => {
      if (!l.mark) return;
      expect(l.mark[0]).toBeGreaterThanOrEqual(l.mark[1] > 0 ? 0 : 1); expect(l.mark[0]).toBeLessThan(2 + s.sheets); if (l.mark[0] === 1) expect(s.livery).toBe(true); expect(l.mark[1]).toBeLessThanOrEqual(s.weaves);
      const code = codeOf(l, at[i]); expect([code % 8, Math.floor(code / 8) % 8, code >= 64]).toEqual([l.mark[0], at[i], l.mark[2] === 1]);
    });
  });
  for (const id of PICTURED) it(`${id}: no triangle reaches from one material or one piece of a picture into another, at any level`, async () => {
    const p = packOf(id), looks = p.looks as readonly Look[];
    for (const [level, parts] of [[0, (await fine[id]()).PARTS], [1, (await mid[id]()).PARTS], [2, p.low], [3, p.far]] as const) for (const [name, q] of Object.entries(parts)) {
      if (!q) continue;
      const r = unpackMesh(q); let mixed = 0, wide = 0, drawn = 0;
      for (let t = 0; t < r.t.length; t += 3) {
        const [a, b, c] = [r.t[t], r.t[t + 1], r.t[t + 2]]; if (r.m[a] !== r.m[b] || r.m[a] !== r.m[c]) { mixed++; continue; }
        if (!r.s || r.m[a] < OWN_LOOKS || !looks[r.m[a] - OWN_LOOKS].mark?.[0]) continue;
        drawn++; const u = [a, b, c].map((i) => r.s![i * 2]), v = [a, b, c].map((i) => r.s![i * 2 + 1]);
        if (Math.max(...u) - Math.min(...u) > 0.45 || Math.max(...v) - Math.min(...v) > 0.45) wide++;
        if ([...u, ...v].some((x) => x < -0.01 || x > 1.01)) wide++;
      }
      expect(mixed / (r.t.length / 3), `${id} level ${level} ${name}: mixed`).toBeLessThan(0.002); expect(wide / Math.max(1, drawn), `${id} level ${level} ${name}: across its picture`).toBeLessThan(Math.max(level === 3 ? 0.03 : 0.01, 3 / Math.max(1, drawn)));
    }
  });
});

describe('the fetching of the pictures', () => {
  afterEach(() => vi.unstubAllGlobals());
  const renderer = { capabilities: { getMaxAnisotropy: () => 8 }, initTexture() {}, copyTextureToTexture() {} } as unknown as THREE.WebGLRenderer;
  it('leaves nothing on the graphics card when a file does not come, and can be asked for again', async () => {
    let open = 0, bad = true; const made = new Set<THREE.Texture>(), gone = new Set<THREE.Texture>(), p = packOf('amg');
    vi.stubGlobal('fetch', async (url: string) => (bad && /sheetLow2/.test(url) ? { ok: false, status: 503 } : { ok: true, blob: async () => url }));
    vi.stubGlobal('createImageBitmap', async () => { let shut = false; open++; return { width: 1024, height: 1024, close: () => { if (!shut) open--; shut = true; } }; });
    const keep = <T extends THREE.Texture>(t: T): void => { made.add(t); t.addEventListener('dispose', () => gone.add(t)); }, init = vi.spyOn(renderer, 'initTexture').mockImplementation(keep), copy = vi.spyOn(renderer, 'copyTextureToTexture').mockImplementation((_from, to) => { keep(to); });
    const ask = (): Promise<void> => loadSkin(renderer, 'amg', p.pictures!, p.looks as readonly Look[], false, false);
    await expect(ask()).rejects.toThrow(/503/); await new Promise((r) => { setTimeout(r, 40); });
    expect(made.size).toBeGreaterThan(0); expect(gone).toEqual(made); expect(open).toBe(0); expect(hasSkin('amg')).toBe(false);
    bad = false; made.clear(); gone.clear(); await ask();
    expect(hasSkin('amg')).toBe(true); expect(made.size).toBe(2); expect(gone.size).toBe(0); expect(open).toBe(0);
    init.mockRestore(); copy.mockRestore();
  });
});
