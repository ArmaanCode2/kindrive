import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BEADS, dropPixels, DROPS, PaintWater } from '../../src/render/paintDrops';
import { patchSurface, WORLD, type SurfaceKind } from '../../src/render/worldShading';
import { MODELS } from '../../src/traffic/conveyor';

const run = (w: PaintWater, seconds: number, rain: number, speed = 0): void => { for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60, rain, speed); };

const SUN = { dirX: 0.6, dirY: 0.8, dirZ: 0, disc: 1 };
describe('water on the cars', () => {
  it('is there from the start in the rain, and gathers within two seconds when it begins', () => {
    const w = new PaintWater(); w.update(1 / 60, 1, 0); expect(w.water).toBe(1);
    w.reset(); w.update(1 / 60, 0, 0); expect(w.water).toBe(0);
    run(w, 0.3, 1); expect(w.water).toBeGreaterThan(0.1); expect(w.water).toBeLessThan(0.3);
    run(w, 1.7, 1); expect(w.water).toBe(1);
  });
  it('dries off in about ten seconds, the runs first, and is all gone then', () => {
    const w = new PaintWater(); w.update(0, 1, 0); run(w, 4, 0);
    expect(w.water).toBeGreaterThan(0.5); expect(w.runs).toBeLessThan(0.05);
    run(w, 7, 0); expect(w.water).toBe(0); expect(w.runs).toBe(0);
  });
  it('is less in steady rain than in a downpour, and stands still in a pause', () => {
    const w = new PaintWater(); w.update(0, 0.5, 0); expect(w.water).toBeGreaterThan(0.6); expect(w.water).toBeLessThan(1);
    const before = w.water; w.update(0, 0, 0); expect(w.water).toBe(before);
  });
  it('is blown back at speed, whichever way the car goes', () => {
    const w = new PaintWater(); w.update(0, 1, 0); expect(w.wind).toBe(0);
    run(w, 5, 1, 40); expect(w.wind).toBeCloseTo(1, 2); w.reset(); w.update(0, 1, -40); expect(w.wind).toBe(1);
  });
  it('asks nothing of the shader in dry weather and on Low', () => {
    const w = new PaintWater(); w.update(0, 0, 30); w.show(2, SUN); expect(DROPS.kdBeads.value.x).toBe(0);
    w.reset(); w.update(0, 1, 0); w.show(0, SUN); expect(DROPS.kdBeads.value.x).toBe(0);
    w.show(1, SUN); expect(DROPS.kdBeads.value.x).toBe(1); expect(DROPS.kdBeads.value.w).toBe(0); w.show(2, SUN); expect(DROPS.kdBeads.value.w).toBe(1);
    w.show(2, SUN, true); expect(DROPS.kdBeads.value.w).toBe(2); w.show(1, SUN, true); expect(DROPS.kdBeads.value.w).toBe(-1); // (on show: bigger, and on Medium still the simpler ones)
    expect(WORLD.kdBeads).toBe(DROPS.kdBeads); expect(DROPS.kdDrops.value).not.toBeNull();
    w.reset(); w.update(0, 0, 0); w.show(0, SUN);
  });
  it('runs back by the way the car has come, and goes on at the start of every kilometre', () => {
    const w = new PaintWater(); run(w, 40, 1, 30); expect(w.gone).toBeCloseTo(0.2, 2); w.update(0, 1, 30); const at = w.gone; w.update(0, 1, 60); expect(w.gone).toBe(at);
  });
  it('changes the size of the beads from the menu to the drive only while no water is drawn, and has it back soon', () => {
    const w = new PaintWater(), b = DROPS.kdBeads.value, frame = (onShow: boolean, flying: boolean): void => { w.update(1 / 60, 1, 0); w.show(2, SUN, onShow, flying); };
    frame(true, false); expect(b.w).toBe(2); expect(b.x).toBe(1); // the menu: at once
    w.reset(); frame(false, true); expect(b.w).toBe(2); expect(b.x).toBe(1); // the first picture of the drive still has the menu's view
    let last = b.w, changed = 0, full = 0;
    for (let i = 1; i <= 120; i++) { frame(false, i < 90); if (b.w !== last) { changed++; expect(b.x).toBeLessThan(0.02); expect(b.y).toBeLessThan(0.02); last = b.w; } if (!full && changed && b.x === 1) full = i; }
    expect(changed).toBe(1); expect(b.w).toBe(1); expect(full).toBeGreaterThan(0); expect(full).toBeLessThan(90);
    frame(true, false); expect(b.w).toBe(2); expect(b.x).toBe(1); // back in the menu, with a cut: at once
    frame(false, true); for (let i = 0; i < 5; i++) frame(false, true); frame(false, false); expect(b.w).toBe(2); expect(b.x).toBeLessThan(1); // whoever hurries does not see them jump either
    for (let i = 0; i < 100; i++) frame(false, false); expect(b.w).toBe(1); expect(b.x).toBe(1);
    const dry = new PaintWater(); dry.update(0, 0, 0); dry.show(2, SUN, true); dry.show(2, SUN, false, true); expect(b.w).toBe(1); // nothing to see: at once
  });
  it('knows where the daylight comes from: the sun, or from further up when clouds hide it', () => {
    const w = new PaintWater(), day = DROPS.kdDay.value; w.show(2, SUN); const high = day.y; expect(Math.hypot(day.x, day.y, day.z)).toBeCloseTo(1, 6); expect(day.x).toBeGreaterThan(0);
    w.show(2, { ...SUN, disc: 0 }); expect(day.y).toBeGreaterThan(high); expect(Math.hypot(day.x, day.y, day.z)).toBeCloseTo(1, 6);
  });
});

describe('the picture of the beads', () => {
  const px = dropPixels(5), n = BEADS.size;
  it('has room between them, leans outward in every one, and knows the number of a bead beyond its edge', () => {
    let wet = 0, lean = 0;
    for (let i = 0; i < n * n; i++) {
      if (px[i * 4 + 2] === 0) continue;
      wet++; lean += px[i * 4] - 127.5;
      const x = i % n, y = (i - x) / n;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(px[(((y + dy + n) % n) * n + ((x + dx + n) % n)) * 4 + 3]).toBeGreaterThan(0);
    }
    expect(wet / (n * n)).toBeGreaterThan(0.15); expect(wet / (n * n)).toBeLessThan(0.5);
    expect(Math.abs(lean / wet)).toBeLessThan(3); // (no side is preferred: far away the paint is flat)
  });
  it('is the same every time', () => { expect(dropPixels(5)).toEqual(px); });
});

describe('the shader', () => {
  const compile = (kind: SurfaceKind) => {
    const m = patchSurface(new THREE.MeshLambertMaterial(), kind), shader = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    m.onBeforeCompile(shader as never, null as never); return shader;
  };
  /** The lines that are left of a shader for this kind, as its #ifdefs have it. */
  const live = (text: string, kind: SurfaceKind, more: string[] = []): string[] => {
    const on = { ...patchSurface(new THREE.MeshLambertMaterial(), kind).defines!, ...Object.fromEntries(more.map((x) => [x, ''])) }, open: boolean[] = [], out: string[] = [];
    const holds = (rule: string): boolean => rule.split('||').some((any) => any.split('&&').every((x) => { const m = /(!\s*)?defined\(\s*(\w+)\s*\)/.exec(x); return m !== null && (m[2] in on) !== !!m[1]; }));
    for (const line of text.split('\n')) {
      const m = /^\s*#(ifdef|ifndef|if|elif|else|endif)\b\s*([^/]*)/.exec(line);
      if (!m) { if (open.every(Boolean)) out.push(line); continue; }
      const [, what, rule] = m, last = open.length - 1;
      if (what === 'endif') open.pop(); else if (what === 'else') open[last] = !open[last]; else if (what === 'elif') open[last] = !open[last] && holds(rule); else open.push(what === 'if' ? holds(rule) : (rule.trim() in on) === (what === 'ifdef'));
    }
    return out;
  };
  it('has the water on every kind of paint and glass, behind one question, and nowhere else', () => {
    for (const kind of ['paint', 'faded', 'traffic', 'glass', 'screen'] as const) {
      const { fragmentShader: f, vertexShader: v, uniforms } = compile(kind);
      expect(f.split('if ( kdBeads.x > 0.0 ) {')).toHaveLength(3); expect(v).toContain('vViewPosition = position;'); expect(uniforms.kdDrops).toBe(DROPS.kdDrops);
      expect(f.indexOf('textureLod( kdDrops')).toBeGreaterThan(f.indexOf('if ( kdBeads.x > 0.0 )'));
    }
    for (const kind of ['road', 'decor', 'prop', 'works'] as const) expect(compile(kind).fragmentShader).not.toContain('uniform vec4 kdBeads');
  });
  it('takes the place from the mesh as it was made, so dents and wrecks keep their beads, and gives no corner of a car more to carry', () => {
    expect(THREE.ShaderLib.lambert.vertexShader).toContain('vViewPosition = - mvPosition.xyz;'); // (a new three.js may have moved it)
    // The numbers each corner hands on, besides three's own: as few as there were before, or fewer.
    const numbers = (kind: SurfaceKind): number => {
      let n = 0;
      for (const line of live(compile(kind).vertexShader, kind)) { const d = /^\s*(?:flat )?varying (float|vec[234]) (vKd[^;]*);/.exec(line); if (d) n += (d[1] === 'float' ? 1 : Number(d[1][3])) * d[2].split(',').length; }
      return n;
    };
    expect(numbers('road')).toBe(6); expect(numbers('paint')).toBe(10); expect(numbers('traffic')).toBe(9); expect(numbers('glass')).toBe(9);
    for (const kind of ['paint', 'traffic', 'glass', 'screen', 'faded'] as const) expect(compile(kind).vertexShader.replace(/#ifdef KD_TOWN[\s\S]*?#endif/g, '')).not.toMatch(/flat varying/); // (a geometry shader for every triangle, on Windows)
    for (const kind of ['paint', 'traffic', 'glass'] as const) { const { vertexShader: v } = compile(kind); expect(v).not.toContain('- mvPosition.xyz'); expect(v).not.toContain('kdBeads'); expect(v).not.toContain('<shadowmap_vertex>'); }
    expect(compile('road').vertexShader).toContain('- mvPosition.xyz');
  });
  it('knows where a triangle faces when three shades flat, though the place on the car travels in the slot three takes for it', () => {
    expect(THREE.ShaderChunk.normal_fragment_begin).toContain('dFdx( vViewPosition )'); // (what an own windscreen, made ahead with an empty shape, would use: it became a white wall)
    for (const kind of ['paint', 'traffic', 'glass', 'screen', 'faded'] as const) {
      const f = compile(kind).fragmentShader, at = ['#define vViewPosition ( - ( viewMatrix * vec4( vKdWorld, 1.0 ) ).xyz )', '#include <normal_fragment_begin>', '#undef vViewPosition', 'vec3 kdP = vViewPosition'].map((x) => f.indexOf(x));
      expect(at[0]).toBeGreaterThan(0); expect([...at].sort((a, b) => a - b)).toEqual(at);
    }
    expect(compile('road').fragmentShader).not.toContain('#define vViewPosition');
  });
  it('has the light of its own lamps only on what is as wide as a car: lorries and buses have theirs elsewhere', () => {
    const wide = Number(/kdOwn = step\( abs\( kdP\.x \), ([\d.]+) \)/.exec(compile('traffic').fragmentShader)![1]);
    for (const m of MODELS) if (m.length > 6) expect(m.width / 2).toBeGreaterThan(wide); else expect(m.width / 2).toBeLessThan(wide);
  });
  it('sparkles only under lamps that burn, and works out no glint of the sun when there is none', () => {
    const { fragmentShader: f } = compile('glass'), lit = f.indexOf('kdBurnsAt( vKdLane.y ) * kdLit'); expect(lit).toBeGreaterThan(f.indexOf('float kdBurnsAt(')); expect(f.indexOf('float kdBurnsAt(')).toBeGreaterThan(0);
    const paint = f.slice(f.indexOf('vec3 kdLook = clamp( vKdFinish')); // (from where the paint is lit)
    for (const line of paint.split('\n')) if (/pow\( kdSpec/.test(line)) expect(line).toContain('if ( kdDisc > 0.0 )');
  });
  it('asks how things run on from pixel to pixel only before a pixel can be left out: after that the answer is not defined', () => {
    for (const kind of ['paint', 'traffic', 'glass', 'screen', 'faded'] as const) for (const flat of [[], ['FLAT_SHADED']]) {
      const f = compile(kind).fragmentShader, main = f.slice(f.indexOf('void main()')).replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin), lines = live(main, kind, [...flat, 'DOUBLE_SIDED']);
      const steps = lines.flatMap((x, i) => (/dFd[xy]\(|fwidth\(/.test(x) ? [i] : [])), gone = lines.findIndex((x) => /\bdiscard\b/.test(x));
      expect(steps.length).toBeGreaterThan(flat.length ? 2 : 0); expect(gone >= 0).toBe(kind === 'screen' || kind === 'faded');
      if (gone >= 0) for (const at of steps) expect(at, `${kind}: ${lines[at]}`).toBeLessThan(gone);
      for (const at of steps) if (/kdAt|kdSee/.test(lines[at])) expect(lines[at]).toContain('if ( kdBeads.x > 0.0 ) {'); // (in dry weather nobody asks)
    }
  });
  it('has a running drop wherever one was when the way or the clock starts again, in every lane', () => {
    // The first lines of kdRunning, as they stand in the shader, worked out here: is there a drop at this place of this lane?
    const f = compile('paint').fragmentShader, code = f.slice(f.indexOf('vec4 kdRunning('), f.indexOf('float bend = abs(')), numbers = /vec3 h = fract\( lane \* vec3\( ([\d., ]+) \) \+ 0\.5 \)/.exec(code)![1].split(',').map(Number);
    const rows = /float rows = (.*?), y = /.exec(code)![1], y = /, y = (.*?), row = floor\( y \);/.exec(code)![1], rule = /if \( (.*?) > share \) return/.exec(code)![1];
    const fract = (x: number): number => x - Math.floor(x), mod = (x: number, by: number): number => x - by * Math.floor(x / by);
    const there = new Function('fract', 'mod', 'floor', 'lane', 'h', 'q', 'way', 'lengths', 'share', `const rows = ${rows}, y = ${y}, row = floor(y); return !(${rule} > share);`) as (...a: unknown[]) => boolean;
    for (const lengths of [22, 55]) for (const share of [0.3, 0.62, 0.95]) {
      let wet = 0, dry = 0;
      for (let lane = -45; lane <= 45; lane++) { const h = numbers.map((n) => fract(lane * n + 0.5)); for (let along = -2.6; along < 2.6; along += 0.13) {
        const at = (way: number): boolean => there(fract, mod, Math.floor, lane, { x: h[0], y: h[1], z: h[2] }, { x: 0, y: along }, way, lengths, share);
        expect(at(1), `lane ${lane}, ${along.toFixed(2)} m`).toBe(at(0)); if (at(0)) wet++; else dry++;
      } }
      expect(wet / (wet + dry)).toBeCloseTo(share, 1);
    }
    expect(1000 % Number(/mod\( floor\( kdLife \), ([\d.]+) \)/.exec(f)![1])).toBe(0); // (the rings go by the seconds of the clock, which starts again after 1000)
  });
  it('lets every pattern go on when the clock and the road start again after 1000', () => {
    const f = compile('paint').fragmentShader, lengths = [...f.matchAll(/\? ([\d.]+) : ([\d.]+), \( kdBack/g)].flatMap((x) => [Number(x[1]), Number(x[2])]);
    expect(lengths).toHaveLength(2); for (const x of lengths) expect(x % 1).toBe(0);
  });
});
