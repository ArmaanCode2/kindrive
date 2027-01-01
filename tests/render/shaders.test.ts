// The text of every shader of the game, read as the graphics card's compiler reads it: whether its conditions close where they should, and whether every name it uses is declared.
// (Nothing else here compiles a shader. One that fails draws nothing, on one level of quality, perhaps, or in one weather. temp/tools/shaders.mjs asks a real browser.)
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AirVolume } from '../../src/render/airVolume';
import { Glows } from '../../src/render/glows';
import { GroundShadows } from '../../src/render/groundShadows';
import { HazardLights } from '../../src/render/hazardLights';
import { interiorMaterial } from '../../src/render/interior';
import { Mist } from '../../src/render/mist';
import type { Cockpit } from '../../src/render/cockpit';
import { DepthOfField } from '../../src/render/depthOfField';
import { Picture } from '../../src/render/picture';
import { PlantShadows } from '../../src/render/plantShadows';
import { plateMaterial } from '../../src/render/plates';
import { loadCar, showCar } from '../../src/render/playerModels';
import { Puffs } from '../../src/render/puffs';
import { Rain } from '../../src/render/rain';
import { SkidMarks } from '../../src/render/skids';
import { Sky } from '../../src/render/sky';
import { coatOf } from '../../src/render/skins/coat';
import { Windshield } from '../../src/render/windshield';
import { patchSurface, type SurfaceKind } from '../../src/render/worldShading';
import { Road } from '../../src/world/road';
import { Sea } from '../../src/world/sea';

/** What is left of a shader when the compiler has read its conditions: only the lines that count with these names defined. */
function active(source: string, defines: Record<string, string>): string {
  const names = new Map(Object.entries(defines)), out: string[] = [], open: { now: boolean; done: boolean; outer: boolean }[] = [];
  const whole = (text: string): string => text.replace(/^[ \t]*#include +<([\w.]+)>/gm, (_, chunk: string) => whole((THREE.ShaderChunk as Record<string, string>)[chunk]));
  const holds = (test: string): boolean => {
    const js = test.replace(/\/\/.*/, '').replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, n: string) => (names.has(n) ? '1' : '0')).replace(/\b[A-Za-z_]\w*\b/g, (n) => names.get(n) || '0');
    return Boolean(new Function(`return (${js});`)());
  };
  for (const line of whole(source).split('\n')) {
    const [, word, rest = ''] = /^\s*#\s*(ifdef|ifndef|if|elif|else|endif|define|undef)\b(.*)/.exec(line) ?? [], on = open.every((o) => o.now), last = open.at(-1);
    if (word === 'ifdef' || word === 'ifndef' || word === 'if') { const now = on && (word === 'if' ? holds(rest) : names.has(rest.trim().split(/\s/)[0]) === (word === 'ifdef')); open.push({ now, done: now, outer: on }); }
    else if (word === 'elif') { last!.now = last!.outer && !last!.done && holds(rest); last!.done ||= last!.now; }
    else if (word === 'else') { last!.now = last!.outer && !last!.done; last!.done = true; }
    else if (word === 'endif') open.pop();
    else if (on) { if (word === 'define') { const [, name, value] = /^\s*(\w+)(?:\([^)]*\))?\s*(.*)/.exec(rest)!; names.set(name, value); } else if (word === 'undef') names.delete(rest.trim()); out.push(line.replace(/\/\/.*/, '')); }
  }
  expect(open).toHaveLength(0);
  return out.join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
}
/** Every name of ours a shader uses and nowhere declares: such a one does not compile, and what it draws is not there. */
function undeclared(text: string): string[] {
  const known = new Set([...text.matchAll(/#define\s+(\w+)/g)].map((m) => m[1]));
  for (const m of text.matchAll(/\b(?:void|float|u?int|bool|[iub]?vec[234]|mat[234]|sampler\w+)\s+(?=\w)/g)) {
    // From the type to the end of what it declares: each name after a comma that stands in no bracket is one of its.
    let depth = 0, word = true;
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (word) { const name = /^\s*(\w+)/.exec(text.slice(i, i + 80)); if (name) known.add(name[1]); word = false; }
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') { if (--depth < 0) break; }
      else if (c === ';' || c === '{') break;
      else if (c === ',' && depth === 0) word = true;
    }
  }
  return [...new Set([...text.matchAll(/\b(?:kd|vKd|[tuv])[A-Z]\w*/g)].map((m) => m[0]))].filter((n) => !known.has(n));
}

const KINDS: readonly SurfaceKind[] = ['road', 'decor', 'prop', 'plant', 'leaf', 'town', 'paint', 'traffic', 'glass', 'screen', 'faded', 'works'];
/** What three.js tells every shader of a lit surface, and what it adds for the sun's map: not there on Low, nor when a player switches shadows off. */
const LIT = { NUM_DIR_LIGHTS: '1', NUM_SPOT_LIGHTS: '0', NUM_POINT_LIGHTS: '0', NUM_RECT_AREA_LIGHTS: '0', NUM_HEMI_LIGHTS: '1', NUM_CLIPPING_PLANES: '0', USE_FOG: '', USE_COLOR: '', TONE_MAPPING: '' };
const SHADOWS = { USE_SHADOWMAP: '', SHADOWMAP_TYPE_PCF: '', NUM_DIR_LIGHT_SHADOWS: '1' }, NO_SHADOWS = { NUM_DIR_LIGHT_SHADOWS: '0' };
const TONE = 'uniform float toneMappingExposure;\n#include <tonemapping_pars_fragment>\n';

describe('every shader', () => {
  it('of a surface declares what it uses: each kind, with shadows and without, one of a kind and many', () => {
    const surfaces: [string, THREE.Material][] = KINDS.map((k) => [k, patchSurface(new THREE.MeshLambertMaterial(k === 'road' || k === 'works' ? { map: new THREE.Texture() } : {}), k)]);
    surfaces.push(['plate', plateMaterial(new THREE.Texture())]);
    for (const id of ['brz', 'm4'] as const) for (const [k, m] of surfaces.filter(([k]) => k === 'paint' || k === 'faded')) surfaces.push([`${k} of the ${id}`, coatOf(m, id)]); // (a paint of its own; and pictures)
    for (const [kind, m] of surfaces) {
      const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
      m.onBeforeCompile(shader as never, null as never);
      for (const [light, lit] of [['shadows', SHADOWS], ['no shadows', NO_SHADOWS]] as const) for (const [number, many] of [['one', {}], ['many', { USE_INSTANCING: '', USE_INSTANCING_COLOR: '' }]] as const) {
        const map: Record<string, string> = (m as THREE.MeshLambertMaterial).map ? { USE_MAP: '', USE_UV: '', MAP_UV: 'uv' } : {};
        const defines: Record<string, string> = { ...LIT, ...lit, ...many, ...map, ...(m.defines as Record<string, string>) };
        for (const text of [shader.vertexShader, TONE + shader.fragmentShader]) expect([kind, light, number, undeclared(active(text, defines))]).toEqual([kind, light, number, []]);
      }
    }
  });

  it('of its own declares what it uses: sky, sea, rain, glows, fog, shadows, hazard lights, the finished picture, with each set of its conditions', async () => {
    await loadCar('brz', 2); showCar('brz'); // (the hazard lights have the shape of a car's lamps)
    const renderer = { toneMapping: 0, extensions: { has: () => true }, getContext: () => ({}) } as unknown as THREE.WebGLRenderer, scene = new THREE.Scene(), glass = new THREE.Group();
    const cockpit = { root: new THREE.Group(), mirrorMat: new THREE.MeshBasicMaterial(), mirrorSurfaces: [], rainGlass: { hide: () => {} } } as unknown as Cockpit;
    const owners: Record<string, unknown> = {
      sky: new Sky(), sea: new Sea(new Road(1), scene), rain: new Rain(scene), puffs: new Puffs(scene), glows: new Glows(scene, 2), hazards: new HazardLights(scene), skids: new SkidMarks(scene, 4), windshield: new Windshield(glass),
      groundShadows: new GroundShadows(scene, 4), plantShadows: new PlantShadows(scene, 4), airVolume: new AirVolume(renderer), picture: new Picture(renderer), depthOfField: new DepthOfField(renderer), mist: new Mist(cockpit), interior: interiorMaterial(), 'interior that moves': interiorMaterial(THREE.FrontSide, true),
    };
    let read = 0;
    for (const [name, owner] of Object.entries(owners)) {
      const found = shadersIn(owner);
      expect([name, found.length > 0]).toEqual([name, true]);
      for (const m of found) {
        const own = m.defines as Record<string, string>;
        // Its own set, and that with what the game switches while it runs turned round: screen colours made here (Low) or by the last pass, and the glow.
        for (const turned of [null, 'TONE_MAPPING', 'BLOOM', 'USE_INSTANCING_COLOR']) {
          const defines: Record<string, string> = { ...own, TONE_MAPPING: '' };
          if (turned !== null) { if (turned in defines) delete defines[turned]; else defines[turned] = ''; }
          for (const text of [m.vertexShader, TONE + m.fragmentShader]) { read++; expect([name, turned, undeclared(active(text, defines))]).toEqual([name, turned, []]); }
        }
      }
    }
    expect(read).toBeGreaterThan(50);
  });

  it('would be told of here if a condition closed in the wrong place', () => {
    expect(undeclared(active('#ifdef A\nfloat kdOne = 1.0, kdTwo = max( 1.0, 2.0 ), kdThree;\n#endif\nfloat x = kdOne + kdTwo + kdThree;', {}))).toEqual(['kdOne', 'kdTwo', 'kdThree']);
    expect(undeclared(active('#ifdef A\nfloat kdOne = 1.0, kdTwo = max( 1.0, 2.0 ), kdThree;\n#endif\nfloat x = kdOne + kdTwo + kdThree;', { A: '' }))).toEqual([]);
    expect(() => active('#ifdef A\nfloat x;', {})).toThrow();
  });
});

/** Every shader material something is made of, however deep. */
function shadersIn(owner: unknown): THREE.ShaderMaterial[] {
  const found = new Set<THREE.ShaderMaterial>(), seen = new Set<unknown>();
  const look = (v: unknown, deep: number): void => {
    if (typeof v !== 'object' || v === null || seen.has(v) || deep > 5 || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (v instanceof THREE.ShaderMaterial) { found.add(v); return; }
    if (v instanceof THREE.Texture || v instanceof THREE.BufferGeometry || v instanceof Road) return;
    for (const x of Object.values(v)) look(x, deep + 1);
  };
  look(owner, 0);
  return [...found];
}
