import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newLight, lightOf } from '../../src/render/atmosphere';
import { Glows } from '../../src/render/glows';
import { RoadLights } from '../../src/render/roadLights';
import { trafficCar } from '../../src/render/carModel';
import { REBASE_DISTANCE } from '../../src/game/simulation';
import { dented, GROUND_SCALES, LAMP, patchSurface, SWAY_PER_METRE, updateWorld, WORLD, type SurfaceKind } from '../../src/render/worldShading';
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
    const keys = (['road', 'decor', 'prop', 'paint', 'traffic', 'glass', 'screen', 'faded'] as const).map((k) => compile(k).m.customProgramCacheKey());
    expect(new Set(keys).size).toBe(8);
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
    for (const s of [paint, traffic]) { expect(s.vertexShader).toContain('mix( vec3( 1.0 ), vec3( mod( instanceColor.r, 2.0 ), instanceColor.gb ), surface.w )'); expect(s.vertexShader).not.toContain('#include <color_vertex>'); expect(s.fragmentShader).toContain('vKdSurface.y * max( kdCarLights, 0.42 )'); }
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

describe('RoadLights', () => {
  const setup = () => { const glows = new Glows(new THREE.Scene(), 2); glows.begin(); return { glows, lights: new RoadLights(glows) }; };
  const at = new THREE.Vector3(5, 0, 40), straight = new THREE.Quaternion();
  it('lights two lamps on every post in range, none by day', () => {
    const { glows, lights } = setup();
    lights.lamps(new Road(1), 0, 500, 0, 0); expect(glows.count).toBe(0);
    lights.lamps(new Road(1), 0, 500, 0, 1); expect(glows.count).toBe(2 * (500 / LAMP.spacing));
  });
  it('gives a near car four lights, a far one two, and by day only brake lights', () => {
    const { glows, lights } = setup(); lights.level = 1;
    lights.car(trafficCar('sedan'), at, straight, 30, 0); expect(glows.count).toBe(4);
    lights.car(trafficCar('sedan'), at, straight, 400, 0); expect(glows.count).toBe(6);
    lights.level = 0;
    lights.car(trafficCar('sedan'), at, straight, 30, 0); expect(glows.count).toBe(6);
    lights.car(trafficCar('sedan'), at, straight, 30, 1); expect(glows.count).toBe(8);
  });
  it('never writes past its buffers', () => {
    const { glows, lights } = setup(); lights.level = 1;
    for (let i = 0; i < 2000; i++) lights.car(trafficCar('sedan'), at, straight, 30, 1);
    expect(() => glows.end(0, new THREE.Fog(0, 1, 2), 1080, 60)).not.toThrow();
  });
});
