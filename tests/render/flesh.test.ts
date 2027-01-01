// Skin (src/render/flesh.ts): the right places of the driver and of every character, and nothing else of them.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHARACTERS_ON, LOOK_IDS, type CharacterId } from '../../src/game/characters';
import { buildAvatarGeometries } from '../../src/render/avatar';
import { isFlesh } from '../../src/render/flesh';
import { withSkin } from '../../src/render/interior';
import { isCharacter, loadPerson, personPack, personShapes } from '../../src/render/people';
import { personMesh, skinnedPerson } from '../../src/render/person';
import { patchSurface, WORLD } from '../../src/render/worldShading';

const WHO = LOOK_IDS.filter(isCharacter) as CharacterId[];
/** Khaki and brass that nobody wears on the head, where more counts as skin. */
const CLOTHES: readonly number[] = [0x8c7355, 0xab905a];
const marks = (g: THREE.BufferGeometry): { at: THREE.Vector3; skin: number; thin: number; x: number; z: number }[] => {
  const p = g.getAttribute('position'), f = g.getAttribute('flesh'), used = new Set<number>(g.index!.array as unknown as number[]); expect(f.count).toBe(p.count);
  return [...used].map((i) => ({ at: new THREE.Vector3().fromBufferAttribute(p, i), skin: f.getX(i), thin: f.getY(i), x: f.getZ(i) * 2 - 1, z: f.getW(i) * 2 - 1 }));
};

describe('the shaders', () => {
  it('find every place in three\'s own that they add to, in the world and in the seats, and say what Low leaves out', () => {
    const world = patchSurface(new THREE.MeshLambertMaterial({ vertexColors: true }), 'person'), seats = withSkin(new THREE.MeshBasicMaterial({ vertexColors: true })), of = (m: THREE.Material, lib: { vertexShader: string; fragmentShader: string }) => { const s = { uniforms: {} as Record<string, unknown>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }; m.onBeforeCompile(s as never, null as never); return s; };
    for (const s of [of(world, THREE.ShaderLib.lambert), of(seats, THREE.ShaderLib.basic)]) {
      expect(s.vertexShader).toContain('vKdFlesh = vec3( flesh.xy'); expect(s.fragmentShader).toContain('kdFlesh * vKdFlesh.x > 0.0'); expect(s.fragmentShader).toContain('vec3 kdSeeped('); expect(s.uniforms.kdFlesh).toBe(WORLD.kdFlesh);
    }
    expect(seats.customProgramCacheKey()).not.toBe(world.customProgramCacheKey());
  });
});

describe('the driver', () => {
  it('has skin on head and neck, without hair, eyes and mouth, and nowhere on the suit; the ears are thin', () => {
    const g = buildAvatarGeometries(), head = marks(g.head);
    for (const body of [g.full, g.torsoLegs, g.arms]) expect(marks(body).every((m) => m.skin === 0)).toBe(true);
    expect(head.some((m) => m.skin === 0)).toBe(true);
    const thin = head.filter((m) => m.thin > 0.5); expect(thin.length).toBeGreaterThan(20);
    for (const m of thin) { expect(m.skin).toBe(1); expect(Math.abs(m.at.x)).toBeGreaterThan(0.06); expect(Math.sign(m.x)).toBe(Math.sign(m.at.x)); expect(Math.abs(m.x)).toBeGreaterThan(0.9); }
  });
  it('is the same when thrown out of the car', () => {
    const f = skinnedPerson().getAttribute('flesh'), m = personMesh();
    for (let i = 0; i < f.count; i++) expect(f.getX(i)).toBe(m.skin[i] === 1 && m.shade[i] > 0.8 ? 1 : 0);
  });
});

describe('the colours of the characters', () => {
  // (Their skin as the hands have it, and as it was rounded for the face.)
  it.each([
    ['jett', 0xf0cbb2, 0xf0cdb4, 0xbe786e, [0x5f5f6e, 0xc8c8d2]], ['gekko', 0xb98460, 0xb9825f, 0x9b5f4b, [0x8c7355, 0xaaa04b, 0x694b2d]], ['neon', 0xb67c5b, 0xb47e5a, 0x995148, [0xab905a, 0xeaeae1]], ['iso', 0xecc6ae, 0xeac6ae, 0xb4786c, [0x8a60ea, 0xeae4e4]], ['sage', 0xf3d3bd, 0xf4d4bc, 0xc45850, [0xb47c60, 0xe8e8e4]],
  ] as const)('%s: face and lips are skin; brass, khaki, copper, hair and eyes are not', (_, skin, face, lips, others) => {
    expect(isFlesh(face, skin, true)).toBe(true); expect(isFlesh(face, skin, false)).toBe(true); expect(isFlesh(lips, skin, true)).toBe(true); expect(isFlesh(lips, skin, false)).toBe(false);
    for (const c of others) { if (!CLOTHES.includes(c)) expect(isFlesh(c, skin, true), c.toString(16)).toBe(false); expect(isFlesh(c, skin, false), c.toString(16)).toBe(false); }
  });
});

describe.runIf(CHARACTERS_ON).each(WHO)('%s', (id) => {
  beforeAll(() => loadPerson(id), 60000);
  it('has a face of skin at every level, with two thin ears, and little of it elsewhere than on the head', () => {
    for (const level of [0, 1, 2] as const) {
      const s = personShapes(id, level), head = marks(s.head), face = head.filter((m) => m.at.z > 0.17 && m.at.y < 0.6 && m.at.y > 0.55), body = marks(s.torsoLegs);
      expect(face.filter((m) => m.skin === 1).length / face.length).toBeGreaterThan(0.8); expect(face.every((m) => m.thin < 0.4)).toBe(true);
      for (const side of [1, -1]) { const ear = head.filter((m) => m.thin > 0.6 && m.at.x * side > 0.07); expect(ear.length, `${level}`).toBeGreaterThan(level === 2 ? 4 : 15); expect(ear.every((m) => m.x * side > 0.8)).toBe(true); }
      expect(body.filter((m) => m.skin === 1).length).toBeLessThan(0.45 * body.length);
      expect(s.skinned.getAttribute('flesh')).toBe(s.head.getAttribute('flesh'));
    }
    expect(personPack(id)!.hand[2]).toBeGreaterThan(0x800000);
  });
});
