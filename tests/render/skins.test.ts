// Cars with pictures on their paint (skins/): only those have any, whoever drives them; and nothing on them runs from one picture into another.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { geometry, join, slab, MAT } from '../../src/render/heroCars';
import { OWN_LOOKS, unpackMesh, type CarPack, type CarParts, type Look, type Raw } from '../../src/render/models/pack';
import { slotColor, worn } from '../../src/render/playerColors';
import { loadCar, packOf, playerCar, playerWheel } from '../../src/render/playerModels';
import { codeOf, hasSkin, isPictured, loadSkin, PICTURED, skinFits, wovenOf, WEAVES } from '../../src/render/skins';
import { coatOf } from '../../src/render/skins/coat';
import { patchSurface } from '../../src/render/worldShading';
import { CAR_IDS } from '../../src/vehicle/cars';

const fine = { m4: () => import('../../src/render/models/m4Fine'), amg: () => import('../../src/render/models/amgFine') } as Record<string, () => Promise<{ PARTS: CarParts }>>;
const mid = { m4: () => import('../../src/render/models/m4Mid'), amg: () => import('../../src/render/models/amgMid') } as Record<string, () => Promise<{ PARTS: CarParts }>>;
beforeAll(async () => { for (const id of CAR_IDS) await loadCar(id, 2); });

describe('the paint', () => {
  it('is the driver\'s on every other car, and its own on these, for every player', () => {
    for (const id of CAR_IDS) for (let slot = 0; slot < 8; slot++) expect(worn(id, slotColor(slot))).toBe(PICTURED.includes(id) ? 0xffffff : slotColor(slot));
  });
  it('is the one material of all other cars, and one of its own for each of these, made once', () => {
    const base = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'paint'), faded = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'faded');
    for (const id of CAR_IDS) if (!isPictured(id)) expect(coatOf(base, id)).toBe(base);
    const [a, b] = PICTURED.map((id) => coatOf(base, id) as THREE.MeshLambertMaterial);
    expect(a).not.toBe(b); expect(coatOf(base, PICTURED[0])).toBe(a); expect(coatOf(faded, PICTURED[0])).not.toBe(a);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey()); expect(a.customProgramCacheKey()).not.toBe(base.customProgramCacheKey()); // (one more shader, not one for each car)
    expect(a.defines).toHaveProperty('KD_SKIN'); expect(base.defines).not.toHaveProperty('KD_SKIN');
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
