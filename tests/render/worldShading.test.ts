import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newLight, lightOf } from '../../src/render/atmosphere';
import { Glows } from '../../src/render/glows';
import { RoadLights } from '../../src/render/roadLights';
import { trafficCar } from '../../src/render/carModel';
import { REBASE_DISTANCE } from '../../src/game/simulation';
import { dented, GROUND_SCALES, LAMP, PARS, patchSurface, REFLECTOR, SWAY_PER_METRE, updateWorks, updateWorld, WORLD, type SurfaceKind } from '../../src/render/worldShading';
import { TUBE_GLSL } from '../../src/render/worksGlsl';
import { lampOff } from '../../src/world/lamps';
import { firstWorks, workNear } from '../../src/world/works';
import { TUBE_LAMP } from '../../src/world/worksGeometry';
import { conditionsAt, newConditions } from '../../src/world/conditions';
import { Road, roadLineAt } from '../../src/world/road';

/** What three hands to onBeforeCompile. */
const compile = (kind: SurfaceKind) => {
  const m = patchSurface(new THREE.MeshLambertMaterial(), kind);
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  m.onBeforeCompile(shader as never, null as never);
  return { m, shader };
};

describe('patchSurface', () => {
  it('finds every place in three\'s Lambert shader it adds to (a new three.js may move them)', () => {
    const { shader } = compile('road');
    for (const text of ['kdPlace', 'vKdLane = vec2( roadX']) expect(shader.vertexShader).toContain(text);
    for (const text of ['kdLampAt(', 'kdPuddle =', 'kdLocal =', 'uniform sampler2D kdMirror']) expect(shader.fragmentShader).toContain(text);
    expect(shader.uniforms.kdWet).toBe(WORLD.kdWet);
  });
  it('gives every kind of surface its own program', () => {
    const keys = (['road', 'decor', 'works', 'prop', 'paint', 'traffic', 'glass', 'screen', 'faded'] as const).map((k) => compile(k).m.customProgramCacheKey());
    expect(new Set(keys).size).toBe(9);
  });
  it('dents travel with the colour: front and rear come back out of it, and the paint stays what it was', () => {
    for (const red of [0, 0.004, 0.37, 1]) for (const front of [0, 0.3, 1]) for (const rear of [0, 0.8, 1]) {
      const v = Math.fround(dented(red, front, rear)), dent = Math.floor(v * 0.5); // as the shader takes it apart
      expect(dent % 8).toBe(Math.round(front * 7)); expect(Math.floor(dent / 8)).toBe(Math.round(rear * 7)); expect(v - 2 * dent).toBeCloseTo(red, 4);
    }
    expect(dented(0.5, 0)).toBe(0.5); // a whole car keeps its colour as it is
  });
  it('leaves out pixels of a car one can drive through, and breaks only the windscreen', () => {
    expect(compile('faded').m.defines).toHaveProperty('KD_FADE'); expect(compile('screen').m.defines).toHaveProperty('KD_SCREEN'); for (const k of ['paint', 'traffic', 'glass'] as const) { expect(compile(k).m.defines).not.toHaveProperty('KD_FADE'); expect(compile(k).m.defines).not.toHaveProperty('KD_SCREEN'); }
  });
  it('paints only the paint of a car, lights its lamps, and turns the wheels of traffic', () => {
    const paint = compile('paint').shader, traffic = compile('traffic').shader;
    for (const s of [paint, traffic]) { expect(s.vertexShader).toContain('mix( vec3( 1.0 ), mod( instanceColor, 2.0 ), surface.w )'); expect(s.vertexShader).not.toContain('#include <color_vertex>'); expect(s.fragmentShader).toContain('vKdSurface.y * max( kdCarLights, 0.42 )'); }
    expect(traffic.vertexShader).toContain('kdRim'); expect(traffic.vertexShader).toContain('kdTurn');
  });
});

describe('patterns on road and grass', () => {
  it('go on across chunks and kilometre marks: every scale fits the distance the origin moves by', () => {
    for (const [name, k] of Object.entries(GROUND_SCALES) as [string, number][]) { const turns = k * REBASE_DISTANCE; if (Math.abs(turns - Math.round(turns)) > 1e-9) throw new Error(`${name} breaks at every kilometre`); }
    const { vertexShader, fragmentShader } = compile('road').shader;
    expect(vertexShader).toContain('vKdLane = vec2( roadX, vKdWorld.z )'); // not the place in the chunk, which starts again every 100 m
    expect(fragmentShader).not.toContain('position.z');
    const phase = (REBASE_DISTANCE * SWAY_PER_METRE) / (2 * Math.PI); expect(phase).toBeCloseTo(Math.round(phase), 6);
  });
  it('never take the power of a negative number (black or white blocks on some graphics cards)', () => {
    for (const kind of ['road', 'paint'] as const) expect(compile(kind).shader.fragmentShader).not.toMatch(/pow\( 1\.0 - max/);
  });
  it('plants and ripples go on when the clock starts again after 1000 s', () => {
    const { fragmentShader } = compile('road').shader, { vertexShader } = compile('plant').shader;
    for (const [, k] of vertexShader.matchAll(/kdBeat \* ([\d.]+)/g)) expect(Number(k) % 1).toBe(0);
    const speeds = [...fragmentShader.matchAll(/kdTime \* ([\d.]+)/g)].map((x) => Number(x[1]) * 1000);
    expect(speeds.length).toBeGreaterThan(3); for (const v of speeds) expect(v).toBeCloseTo(Math.round(v), 6);
  });
});

describe('updateWorld', () => {
  it('fits the road around the camera closely where the lamps light cars and trees', () => {
    const road = new Road(3), l = lightOf(conditionsAt(1, { weather: 'rain', time: 'night' }, 0, newConditions()), newLight());
    let worst = 0;
    for (let z = 0; z < 6000; z += 97) {
      updateWorld(l, 1, 1, 0, 0, road, z, 0);
      for (let ahead = -100; ahead <= 900; ahead += 50) worst = Math.max(worst, Math.abs(roadLineAt(WORLD.kdRoadAt.value, WORLD.kdRoadFrom.value, z + ahead) - road.lateral(z + ahead)));
    }
    expect(worst).toBeLessThan(0.6);
  });
});

describe('tunnels and high bridges in the shaders', () => {
  it('are told only where they are near: the two nearest, in the coordinates of the picture, with the way the road turns there', () => {
    const road = new Road(4), { tunnel, bridge } = firstWorks(4), w = workNear(4, tunnel + 50, 0)!, { from, to } = w;
    updateWorks(road, 500, 0, 250, 0); expect(WORLD.kdTubes.value).toBe(0); expect(WORLD.kdDecks.value).toBe(0);
    updateWorks(road, tunnel - 200, 2000, 250, 0); expect(WORLD.kdTubes.value).toBe(250);
    const t = WORLD.kdTube.value[0], s = road.lateralSlope(from); expect([t.x, t.y]).toEqual([from - 2000, to - 2000]); expect(t.z).toBeCloseTo(s / Math.hypot(1, s), 9);
    // (The empty place: nothing lies between its ends.)
    expect(WORLD.kdTube.value[1].x).toBeGreaterThan(WORLD.kdTube.value[1].y);
    // A point beside the road lies as far inside as its distance along the road says, whichever way the mouth is turned.
    for (const off of [-13, 0, 13]) for (const into of [4, 20]) { const p = road.pointAt(from + into, off); expect(Math.abs(p.z - 2000 - t.x + (p.x - road.lateral(p.z)) * t.z - into)).toBeLessThan(0.4 + 0.1 * into); }
    updateWorks(road, bridge, 0, 250, 0); expect(WORLD.kdDecks.value).toBe(1);
    const day = WORLD.kdTubeColor.value.x; updateWorks(road, bridge, 0, 250, 1); expect(WORLD.kdTubeColor.value.x).toBeGreaterThan(day);
  });
  it('every surface asks a uniform first, and what the sea takes from here knows no lane', () => {
    for (const kind of ['road', 'decor', 'prop', 'paint', 'works'] as const) { const { fragmentShader } = compile(kind).shader; expect(fragmentShader).toContain('if ( kdTubes > 0.0 ) kdEnter('); expect(fragmentShader).toContain('reflectedLight.indirectDiffuse *= ( 1.0 - 0.97 * kdCover ) * kdOpenSky'); }
    expect(PARS).toContain(TUBE_GLSL.trim()); expect(PARS.replace(/varying vec2 vKdLane;\n/, '')).not.toContain('vKdLane'); // (sea.ts takes that line out)
    expect((REBASE_DISTANCE / TUBE_LAMP.spacing) % 1).toBe(0); // the lamps stay where they are when the origin moves
  });
});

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
  return [...new Set([...text.matchAll(/\b(?:kd|vKd)[A-Z]\w*/g)].map((m) => m[0]))].filter((n) => !known.has(n));
}

describe('every shader', () => {
  it('declares what it uses, with shadows and without (Low, or switched off in the settings)', () => {
    const light = { NUM_DIR_LIGHTS: '1', NUM_SPOT_LIGHTS: '0', NUM_HEMI_LIGHTS: '1', USE_FOG: '', USE_COLOR: '', USE_INSTANCING: '', USE_INSTANCING_COLOR: '', TONE_MAPPING: '', RECIPROCAL_PI: '0.3183' };
    const shadows = { USE_SHADOWMAP: '', SHADOWMAP_TYPE_PCF: '', NUM_DIR_LIGHT_SHADOWS: '1' };
    for (const kind of ['road', 'decor', 'prop', 'plant', 'leaf', 'town', 'paint', 'traffic', 'glass', 'screen', 'faded', 'works'] as const) for (const more of [{ NUM_DIR_LIGHT_SHADOWS: '0' }, shadows]) {
      const { m, shader } = compile(kind), defines = { ...light, ...more, ...(m.defines as Record<string, string>) }, tone = 'uniform float toneMappingExposure;\n#include <tonemapping_pars_fragment>\n';
      for (const text of [shader.vertexShader, tone + shader.fragmentShader]) expect([kind, more === shadows, undeclared(active(text, defines))]).toEqual([kind, more === shadows, []]);
    }
    // (And it is told when one is missing.)
    expect(undeclared(active('#ifdef A\nfloat kdOne = 1.0, kdTwo = max( 1.0, 2.0 ), kdThree;\n#endif\nfloat x = kdOne + kdTwo + kdThree;', {}))).toEqual(['kdOne', 'kdTwo', 'kdThree']);
  });
});

describe('the shared numbers', () => {
  it('are not hidden by a name of the shader\'s own: it would read that instead, and nobody would be told', () => {
    for (const kind of ['road', 'prop', 'plant', 'leaf', 'town', 'paint', 'traffic', 'glass', 'screen', 'faded', 'works'] as const) {
      const { shader } = compile(kind), all = shader.vertexShader + shader.fragmentShader;
      for (const name of Object.keys(WORLD).filter((n) => new RegExp(`^\\s*uniform [^;]*\\b${n}\\b`, 'm').test(all))) expect(all, `${kind}: ${name}`).not.toMatch(new RegExp(`^(?!\\s*uniform).*\\b(float|int|bool|vec[234])\\s+([^;()]*,\\s*)?${name}\\s*[=;,]`, 'm'));
    }
  });
});

describe('reflectors', () => {
  it('are never drawn smaller than about a pixel, and as much weaker: far ones do not blink', () => {
    const { shader } = compile('prop');
    // The same least size in both shaders, and only one kind of surface pays for it.
    expect(shader.vertexShader).toContain(`kdPixel * ${REFLECTOR.pixels.toFixed(1)} * distance(`); expect(shader.fragmentShader).toContain(`kdPixel * ${REFLECTOR.pixels.toFixed(1)} * distance(`);
    for (const kind of ['plant', 'leaf', 'town', 'paint'] as const) expect(compile(kind).shader.vertexShader).not.toContain('kdLeast');
    for (const rows of [720, 918, 1440]) for (const far of [5, 40, 100, 200, 400]) {
      const least = ((2 * Math.tan(Math.PI / 6)) / rows) * far * REFLECTOR.pixels, wide = REFLECTOR.wide * Math.max(1, least / REFLECTOR.wide), high = REFLECTOR.high * Math.max(1, least / REFLECTOR.high), weaker = Math.min(1, REFLECTOR.wide / least) * Math.min(1, REFLECTOR.high / least);
      expect(Math.min(wide, high) / (least / REFLECTOR.pixels)).toBeGreaterThan(1.99);
      expect(wide * high * weaker).toBeCloseTo(REFLECTOR.wide * REFLECTOR.high, 8); // the same light in all
    }
  });
});

describe('RoadLights', () => {
  const setup = () => { const glows = new Glows(new THREE.Scene(), 2); glows.begin(); return { glows, lights: new RoadLights(glows) }; };
  const at = new THREE.Vector3(5, 0, 40), straight = new THREE.Quaternion();
  const burning = (seed: number, from: number, to: number) => { let n = 0; for (let post = Math.ceil(from / LAMP.spacing - 0.5); (post + 0.5) * LAMP.spacing <= to; post++) if (!lampOff(new Road(seed).seed, post)) n++; return n; };
  it('lights two lamps on every post in range that is not broken, none by day', () => {
    const { glows, lights } = setup();
    lights.lamps(new Road(1), 0, 500, 0, 0); expect(glows.count).toBe(0);
    lights.lamps(new Road(1), 0, 500, 0, 1); expect(glows.count).toBe(2 * burning(1, 0, 500));
    const { from, to } = workNear(4, firstWorks(4).tunnel + 50, 0)!, before = glows.count; lights.lamps(new Road(4), from - 100, to, 0, 1); expect(glows.count - before).toBe(2 * burning(4, from - 100, from)); // (none in a tunnel)
  });
  it('gives a near car four lights, a far one two, and by day only brake lights', () => {
    const { glows, lights } = setup(); lights.level = 1;
    lights.car(trafficCar('sedan'), at, straight, 30, 0); expect(glows.count).toBe(4);
    lights.car(trafficCar('sedan'), at, straight, 400, 0); expect(glows.count).toBe(6);
    lights.level = 0;
    lights.car(trafficCar('sedan'), at, straight, 30, 0); expect(glows.count).toBe(6);
    lights.car(trafficCar('sedan'), at, straight, 30, 1); expect(glows.count).toBe(8);
  });
  it('tells a car that brakes from one that does not, also 150 m and more away: several times the red light', () => {
    const red = (far: number, brake: number) => {
      let sum = 0;
      const lights = new RoadLights({ add: (_x: number, _y: number, _z: number, size: number, r: number, g: number) => { if (r > 4 * g) sum += r * size * size; }, addPool: () => {}, addStreak: () => {} } as unknown as Glows);
      lights.level = 1;
      lights.car(trafficCar('sedan'), at, straight, far, brake);
      return sum;
    };
    for (const far of [40, 100, 150, 200, 300]) expect(red(far, 1) / red(far, 0), `${far} m`).toBeGreaterThan(8);
  });
  it('lets the headlights of who is behind us shine on our back at night: the nearer and straighter the more, not from beside, from the front or by day', () => {
    const { lights } = setup(), own = new THREE.Vector3(0, 0.5, 100), back = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), p = new THREE.Vector3();
    const from = (x: number, z: number, dark = 1, rot = straight): number => { lights.level = 1; lights.dark = dark; lights.follow(own, straight); lights.car(trafficCar('sedan'), p.set(x, 0, z), rot, 20, 0); return WORLD.kdBehind.value.w; };
    expect(from(0, 88)).toBeGreaterThan(from(0, 80));
    expect(from(0, 88)).toBeGreaterThan(from(3, 88));
    for (const none of [from(0, 60), from(7, 90), from(0, 112), from(0, 88, 0), from(0, 88, 1, back)]) expect(none).toBe(0);
    let last = 0; for (let z = 60; z < 95; z += 0.25) { const now = from(0.5, z); expect(Math.abs(now - last)).toBeLessThan(0.05); last = now; } // it comes by degrees
    // The brightest of several; and in the next picture the search starts anew.
    lights.follow(own, straight); lights.car(trafficCar('sedan'), p.set(0, 0, 80), straight, 20, 0); lights.car(trafficCar('sedan'), p.set(3.7, 0, 90), straight, 20, 0);
    expect(WORLD.kdBehind.value.x).toBe(0); expect(WORLD.kdBehind.value.z).toBeGreaterThan(80);
    lights.follow(own, straight); expect(WORLD.kdBehind.value.w).toBe(0);
  });
  it('turns as pale in rain as what it shines on, also on Low, where each material makes its own screen colours', () => {
    const scene = new THREE.Scene(); void new Glows(scene, 2);
    const uniforms = scene.children.map((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms);
    expect(uniforms).toHaveLength(2); for (const u of uniforms) expect(u.kdPale).toBe(WORLD.kdPale);
  });
  it('never writes past its buffers', () => {
    const { glows, lights } = setup(); lights.level = 1;
    for (let i = 0; i < 2000; i++) lights.car(trafficCar('sedan'), at, straight, 30, 1);
    expect(() => glows.end(0, new THREE.Fog(0, 1, 2), 1080, 60)).not.toThrow();
  });
});
