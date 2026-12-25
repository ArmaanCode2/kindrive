// Fog with a body: the same banks for everybody, never less to be seen than before, and the old fog where it cannot be drawn.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AirVolume, BANK, CONE_WIDE, THICK, THIN, volumeLevel } from '../../src/render/airVolume';
import { lightOf, newLight } from '../../src/render/atmosphere';
import { noisePixels, NOISE_SIZE } from '../../src/render/noise';
import { TIERS } from '../../src/render/quality';
import { PARS, VOLUME, WORLD } from '../../src/render/worldShading';
import { newConditions } from '../../src/world/conditions';
import { LAMP } from '../../src/render/worldShading';
import { lampOff } from '../../src/world/lamps';
import { Road } from '../../src/world/road';

/** A graphics card that can (or cannot) draw into pictures of half floats; it notes what is drawn. */
function card(can: { extension?: boolean; complete?: boolean } = {}) {
  const drawn: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  return {
    drawn,
    renderer: {
      extensions: { has: () => can.extension ?? true }, shadowMap: { autoUpdate: true },
      getContext: () => ({ FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, checkFramebufferStatus: () => (can.complete === false ? 3 : 2) }),
      getRenderTarget: () => target, setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target = t; }, render: () => { drawn.push(target ? `${target.width}x${target.height}` : 'canvas'); },
    } as unknown as THREE.WebGLRenderer,
  };
}
type Inside = { uniforms: { uBankAt: { value: THREE.Vector4 }; uPosts: { value: THREE.Vector4[] }; uLamps: { value: number }; uCarAt: { value: THREE.Vector4[] }; uCarLit: { value: THREE.Vector3[] }; uCars: { value: number } } };
const inside = (a: AirVolume): Inside['uniforms'] => (a as unknown as Inside).uniforms;
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 600);

describe('the fog\'s volume', () => {
  it('is there on Medium and High in fog and in lit rain, not on Low, and only for the pictures of its camera', () => {
    expect([TIERS.low, TIERS.mid, TIERS.high].map(volumeLevel)).toEqual(['off', 'mid', 'high']);
    expect(volumeLevel({ ...TIERS.high, hdr: false })).toBe('off');
    expect(volumeLevel({ ...TIERS.high, shadowMapSize: 0 })).toBe('off'); // shadows off in the settings
    const { renderer, drawn } = card(), a = new AirVolume(renderer);
    a.setLevel('high');
    a.begin(0, 0, 1, 0, 0, 600); a.render(camera, 1600, 900);
    expect(drawn).toEqual([]);
    expect(WORLD.kdVolumeDeep.value).toBe(0);
    a.begin(1, 0.1, 1, 0, 0, 600); a.render(camera, 1600, 900);
    expect(drawn).toEqual(['1280x360', '1280x360']);
    expect(WORLD.kdVolumeDeep.value).toBe(32);
    a.begin(1, 0, 1, 0, 0, 600); a.render(camera, 1600, 900); // by day, without lamps, coarser cells do
    expect(drawn.splice(2)).toEqual(['768x162', '768x162']);
    a.end();
    expect(WORLD.kdVolumeDeep.value).toBe(0); // the mirror and the wet road have the fog of before
    a.setLevel('mid'); a.begin(0.3, 0.1, 1, 0, 0, 420); a.render(camera, 1600, 900);
    expect(drawn.slice(2)).toEqual(['768x162', '768x162']);
    // In the haze under clouds there is nothing to see of it by day; it begins with no banks at all, so nothing jumps.
    a.end(); a.begin(0.12, 0, 1, 0, 0, 420); a.render(camera, 1600, 900);
    expect(WORLD.kdVolumeDeep.value).toBe(0);
    a.begin(0.141, 0, 1, 0, 0, 420); expect(WORLD.kdVolumeThin.value).toBeLessThan(0.0005);
    a.begin(0.12, 0.1, 1, 0, 0, 420); a.render(camera, 1600, 900); expect(WORLD.kdVolumeDeep.value).toBe(24); // (among lamps at night there is)
    a.end(); drawn.splice(4);
    a.setLevel('off'); a.begin(1, 0.1, 1, 0, 0, 250); a.render(camera, 1600, 900);
    expect(drawn).toHaveLength(4);
    expect(WORLD.kdVolumeDeep.value).toBe(0);
  });

  it('leaves the fog as it was where a card cannot draw it, says so or not', () => {
    for (const can of [{ extension: false }, { complete: false }]) {
      const { renderer, drawn } = card(can), a = new AirVolume(renderer);
      a.setLevel('high');
      for (let i = 0; i < 3; i++) { a.begin(1, 0.1, 1, 0, 0, 600); a.add(0, 1, 5, 10, 1, 0, 0); a.render(camera, 1600, 900); }
      expect(drawn).toEqual([]);
      expect(a.shown).toBe(false);
      expect(WORLD.kdVolumeDeep.value).toBe(0);
      expect(WORLD.kdVolume.value).toBeNull();
    }
    expect(PARS).toContain('if ( kdVolumeDeep <= 0.0 && kdAirLit > 0.0 ) lit = kdAirLight( w / t, t );'); // the lamps' light in the air, as Medium and High had it
  });

  it('adds up exactly what a lamp leaves on the way: in one piece or in many, however one looks at it', () => {
    // coneBit of the shader, and the same sum in small steps.
    const edge = Math.cos((CONE_WIDE * Math.PI) / 180) ** 2;
    const cone = (q: number[], axis: number[], r: number[], t0: number, t1: number, soft: number): number => {
      const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], b = dot(q, r), c = dot(axis, r), v = dot(axis, q) - b * c, h = Math.max(dot(q, q) - b * b, 0) + soft, a2 = c * c - edge, b2 = v * c;
      let u0 = t0 + b, u1 = t1 + b, d = b2 * b2 - a2 * (v * v - edge * h);
      if (a2 < 0) { if (d <= 0) return 0; d = Math.sqrt(d); u0 = Math.max(u0, (d - b2) / a2); u1 = Math.min(u1, (-d - b2) / a2); if (v + c * 0.5 * (u0 + u1) <= 0) return 0; } else { d = Math.sqrt(Math.max(d, 0)); if (c > 0) u0 = Math.max(u0, (d - b2) / a2); else u1 = Math.min(u1, (-d - b2) / a2); }
      if (u1 <= u0) return 0;
      const sum = (u: number): number => { const s = 1 / Math.sqrt(u * u + h), s3 = s * s * s; return (v ** 3 * u * (s3 + (2 * s) / h)) / (3 * h) - v * v * c * s3 + (v * c * c * u ** 3 * s3) / h + c ** 3 * ((h * s3) / 3 - s) - edge * ((v * u * s) / h - c * s); };
      return Math.max(sum(u1) - sum(u0), 0);
    };
    const steps = (q: number[], axis: number[], r: number[], t0: number, t1: number, soft: number): number => { let s = 0; const n = 20000, dt = (t1 - t0) / n; for (let i = 0; i < n; i++) { const t = t0 + (i + 0.5) * dt, p = [0, 1, 2].map((k) => q[k] + r[k] * t), w = p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2], d = p[0] ** 2 + p[1] ** 2 + p[2] ** 2 + soft; if (w > 0) s += Math.max(w ** 3 / d ** 2.5 - (edge * w) / d ** 1.5, 0) * dt; } return s; };
    const down = [0, -1, 0], norm = (v: number[]): number[] => v.map((x) => x / Math.hypot(...v));
    for (const [q, r] of [[[4, -8, -30], [0, 0, 1]], [[4, -8, -30], [-0.12, 0.2, 1]], [[1, 2, -20], [0.1, -0.3, 1]], [[2, -8, -6], [0, 1, 0]], [[2, 6, -9], [0, -0.9, 0.5]], [[2, -9, 4], [0.1, 1, -0.4]], [[1, -7, -40], [0, 0.05, 1]]] as [number[], number[]][]) {
      const way = norm(r), whole = cone(q, down, way, 0, 80, 1.2);
      expect(whole).toBeCloseTo(steps(q, down, way, 0, 80, 1.2), 4);
      let parts = 0; for (let t = 0; t < 80; t += 3.7) parts += cone(q, down, way, t, Math.min(80, t + 3.7), 1.2);
      expect(parts).toBeCloseTo(whole, 6);
    }
    expect(cone([4, 5, -30], down, [0, 0, 1], 0, 80, 1.2)).toBe(0); // over the lamp there is no light
  });

  it('has the same banks at the same place for everybody in a race, wherever their floating origin is, and others on another road', () => {
    const a = new AirVolume(card().renderer), u = inside(a);
    a.setLevel('high');
    const at = (seed: number, seconds: number, originZ: number): number[] => { a.begin(1, 0, seed, seconds, originZ, 600); const v = u.uBankAt.value, p = 8000 - originZ; return [v.x, v.y + p / BANK.broad, v.z + p / BANK.fine, v.w].map((x) => x - Math.floor(x)); };
    const one = at(77, 30, 0);
    for (const originZ of [2000, 6000]) at(77, 30, originZ).forEach((v, i) => expect(Math.abs(v - one[i]) % 1).toBeCloseTo(0, 6));
    expect(at(78, 30, 0)).not.toEqual(one);
    expect(at(77, 40, 0)).not.toEqual(one); // they drift
  });

  it('lets nobody see less far than 85 % of the fog before, and as far as one needs to stop from 150 km/h', () => {
    // The shader\'s sums, along the road at the height of a car.
    const px = noisePixels(20261222), n = NOISE_SIZE;
    const read = (u: number, v: number, c: number): number => { const x = (u - Math.floor(u)) * n, y = (v - Math.floor(v)) * n; return px[(Math.floor(y) % n) * n * 4 + (Math.floor(x) % n) * 4 + c] / 255; };
    const bank = (x: number, y: number, z: number): number => Math.min(1, Math.max(0, (read((x + 0.8 * y) / BANK.broad, (z - 1.7 * y) / BANK.broad, 0) - 0.502) * BANK.big + (read((z - 1.7 * y) / BANK.fine, (x + 0.8 * y) / BANK.fine, 1) - 0.515) * BANK.small - BANK.free)) * Math.exp(-y * BANK.low);
    const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const l = lightOf({ ...newConditions(), cloud: 0.6, fog: 1, wet: 0.25, hour: 10 }, newLight());
    for (const far of [TIERS.mid.drawDistance, TIERS.high.drawDistance]) {
      const left = (t: number): number => (1 - smooth(far * l.fogNear, far * l.fogFar, t)) * Math.exp(-l.mist * 0.8 * t);
      let before = 0;
      while (left(before) > 0.05) before++;
      let least = 1e9, sum = 0, some = 0, clear = 0;
      const places = 400;
      for (let i = 0; i < places; i++) {
        let more = 0, d = 0;
        for (; d < 400; d++) {
          more += (bank(-6, 1.2, i * 41.7 + d) * THICK) / far;
          if (d === 40) { if (more > 0.35) some++; if (more < 0.05) clear++; }
          if (left(d) ** (1 - THIN) * Math.exp(-more / (1 + more / VOLUME.most)) < 0.05) break;
        }
        least = Math.min(least, d); sum += d;
      }
      expect(least / before).toBeGreaterThan(0.85);
      expect(sum / places / before).toBeGreaterThan(0.95);
      expect(least).toBeGreaterThan((150 / 3.6) ** 2 / (2 * 9)); // a hard brake, as the cars here have it
      // And there is something to see: banks one drives into, and clear air between them.
      expect(some / places).toBeGreaterThan(0.15);
      expect(clear / places).toBeGreaterThan(0.1);
    }
  });

  it('takes the light of the posts that burn, two lamps each, and nothing from one that is off', () => {
    const a = new AirVolume(card().renderer), u = inside(a);
    a.setLevel('high');
    let seed = 1; while (!lampOff(seed, 21)) seed++;
    const road = new Road(seed), z = 21 * LAMP.spacing + 5;
    a.begin(1, 0.1, seed, 0, 1000, 600); a.lamps(road, z, 1, 1000);
    expect(u.uLamps.value).toBe(10);
    const off = u.uPosts.value.filter((p) => Math.floor((p.z + 1000) / LAMP.spacing) === 21);
    expect(off).toHaveLength(2);
    for (const p of off) expect(p.w).toBe(0);
    expect(u.uPosts.value.some((p) => p.w > 0.9)).toBe(true);
    for (const p of u.uPosts.value) expect(p.z + 1000).toBeGreaterThan(z - 21);
  });

  it('takes the strongest lamps of cars, and none goes out at once when a stronger one comes', () => {
    const a = new AirVolume(card().renderer), u = inside(a);
    a.setLevel('high');
    const light = (cars: number[]): number[] => { a.begin(1, 0.1, 1, 0, 0, 600); for (const far of cars) a.add(far, 1, 0, far, 1, 0, 0); a.render(camera, 1600, 900); a.end(); return Array.from({ length: u.uCars.value }, (_, i) => u.uCarLit.value[i].x); };
    expect(light([40, 10, 70])).toHaveLength(3);
    expect(u.uCarAt.value[0].x).toBe(10); // the nearest first
    const many = [12, 18, 25, 31, 38, 44, 52, 60, 66, 75, 90];
    expect(light(many)).toHaveLength(8);
    // One comes from behind and drives on: at no metre does any light jump.
    let last = light([...many]).reduce((s, v) => s + v, 0);
    for (let far = 119.9; far > 8; far -= 0.5) { const now = light([...many, far]).reduce((s, v) => s + v, 0); expect(Math.abs(now - last)).toBeLessThan(0.05); last = now; }
    expect(light([130])).toEqual([]); // too far off
  });
});
