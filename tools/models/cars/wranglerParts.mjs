// What is made by hand on the outside of the Wrangler, for each level by itself (wranglerCraft.mjs): its model has pictures where lamps, mesh and spare wheel are, and the game
// has no pictures on cars. Metres, in the car's space (+X left, +Y up, +Z ahead). No sign or name of any maker is on it.
import { MAT } from '../materials.mjs';
import { corners, curve, mix, moved, on } from './wranglerCraft.mjs';

/** On something that looks ahead, behind, or to the car's side (s: 1 left): u to the right of who stands before it, v up, w toward him. */
const ahead = (x, y, z, lean = 0) => on([x, y, z], { turn: Math.PI, lean }), behind = (x, y, z, lean = 0) => on([x, y, z], { lean }), beside = (s, x, y, z, lean = 0) => on([s * x, y, z], { turn: s * Math.PI / 2, lean });

/** Where the lamps sit: middles as the holes in the paint have them. */
const HEAD = [0.479, 0.9865, 1.752], TURN = [0.5115, 0.8065, 1.816], FOG = [0.226, 0.62, 2.058], TAIL = [0.7205, 1.0165, -1.7];
/** The spare wheel: its middle, on the tailgate. */
export const SPARE = [0, 1.015, -1.86];

export function outside(k, L) {
  const { level, lathe, block, plate, frame, tube, sheet, box, nub, n, upTo } = k, B = 'body';
  for (const s of [1, -1]) {
    // ---- a headlamp: chrome ring, ring of light, a bowl with flutes, a lens held by a cross.
    {
      const P = ahead(s * HEAD[0], HEAD[1], HEAD[2]);
      lathe(B, P, level < 1 ? [[0.0958, -0.004], [0.0958, 0.007], [0.0925, 0.0115], [0.0885, 0.0115], [0.0862, 0.006], [0.0858, -0.004]] : level < 2 ? [[0.0958, -0.002], [0.0945, 0.0105], [0.0885, 0.0115], [0.0858, -0.004]] : [[0.0958, 0], [0.092, 0.0115], [0.0858, 0]], MAT.chrome, { n: 48 });
      upTo(2, () => lathe(B, P, level < 1 ? [[0.0858, -0.004], [0.0835, 0.0015], [0.079, 0.0015], [0.0768, -0.005]] : level < 2 ? [[0.0858, -0.004], [0.081, 0.002], [0.0768, -0.005]] : [[0.0858, 0], [0.0768, 0]], L.halo, { n: 48 }));
      if (level < 2) {
        lathe(B, P, [[0.0768, -0.005], [0.0735, -0.007], [0.0725, -0.022]], L.dark, { n: 48 });
        const deep = curve([[0.0725, -0.022], [0.066, -0.039], [0.052, -0.055], [0.036, -0.064], [0.027, -0.066]]), flutes = 24;
        sheet(B, n(flutes * 4), n(5), (u, v) => { const a = u * 2 * Math.PI, [r, h] = deep(v), fold = 0.0022 * Math.abs(Math.sin(a * flutes / 2)) * Math.sin(Math.PI * Math.min(1, v * 1.15)); return P(Math.cos(a) * r, Math.sin(a) * r, h + fold); }, L.bowl, { face: P(0, 0, 0.3) });
        for (let i = 0; i < 4; i++) { const Q = moved(P, 0, 0, -0.018, Math.PI / 4 + i * Math.PI / 2); nub(B, moved(Q, 0.052, 0, -0.012), 0.046, 0.0085, 0.017, L.socket, 0.55); upTo(0, () => nub(B, moved(Q, 0.052, 0, 0.005), 0.037, 0.0024, 0.0008, L.halo)); }
        lathe(B, P, [[0.0315, -0.066], [0.0315, -0.018], [0.0295, -0.0125], [0.0262, -0.0125], [0.0245, -0.018]], L.socket, { n: 32 });
        lathe(B, P, [[0.0245, -0.018], [0.0205, -0.0105], [0.0125, -0.0055], [0, -0.004]], MAT.head, { n: 28 });
      } else {
        lathe(B, P, level > 2 ? [[0.0858, 0], [0.034, -0.02]] : [[0.0768, -0.005], [0.05, -0.03], [0.034, -0.03]], L.bowl, { n: 48 }); lathe(B, P, level > 2 ? [[0.034, -0.02], [0, -0.006]] : [[0.034, -0.03], [0.03, -0.012], [0, -0.006]], MAT.head, { n: 28 });
      }
    }
    // ---- round and orange below it, stepped like the real glass; and the same on the side of the arch.
    const steps = (P, r, size) => lathe(B, P, level < 1 ? [[r, 0.004], [r * 0.94, 0.0085], [r * 0.77, 0.0095], [r * 0.755, 0.0115], [r * 0.55, 0.0125], [r * 0.535, 0.0145], [r * 0.3, 0.0155], [0, 0.016]].map(([a, h]) => [a, h * size]) : level < 2 ? [[r, 0.004], [r * 0.8, 0.0095], [r * 0.55, 0.0125], [0, 0.016]].map(([a, h]) => [a, h * size]) : [[r, 0.003], [r * 0.6, 0.012 * size], [0, 0.015 * size]], L.amber, { n: 28 });
    { const P = ahead(s * TURN[0], TURN[1], TURN[2]); upTo(2, () => lathe(B, P, level < 2 ? [[0.0475, -0.006], [0.0475, 0.0055], [0.0445, 0.009], [0.041, 0.0065], [0.0405, 0.002]] : [[0.0475, 0], [0.0445, 0.009], [0.041, 0.003]], L.dark, { n: 32 })); steps(P, level > 2 ? 0.047 : 0.041, 1); }
    { const P = beside(s, 0.9145, 0.905, 1.7465); upTo(1, () => lathe(B, P, [[0.034, -0.004], [0.034, 0.004], [0.0315, 0.006], [0.0285, 0.004]], L.dark, { n: 28 })); upTo(2, () => steps(P, 0.029, 0.8)); }
    // ---- a fog lamp in the bumper.
    { const P = ahead(s * FOG[0], FOG[1], FOG[2]);
      upTo(2, () => lathe(B, P, level < 2 ? [[0.0478, -0.004], [0.0478, 0.009], [0.045, 0.0125], [0.0418, 0.009], [0.0412, 0.001]] : [[0.0478, 0.006], [0.0412, 0.015]], L.socket, { n: 32 }));
      upTo(1, () => { lathe(B, P, [[0.0412, 0.004], [0.0375, -0.012], [0.028, -0.023], [0.015, -0.027]], L.bowl, { n: 32 }); lathe(B, P, [[0.0165, -0.027], [0.0165, -0.006], [0.0125, -0.0005], [0, 0.0015]], MAT.head, { n: 20 }); nub(B, moved(P, 0, 0, -0.015), 0.078, 0.006, 0.007, L.socket); });
      if (level > 1) { const up = level > 2 ? 0 : 0.0105; lathe(B, P, [[level > 2 ? 0.0478 : 0.0412, 0.004 + up], [0.02, up - 0.001]], L.bowl, { n: 28 }); lathe(B, P, [[0.02, up - 0.001], [0, up + 0.0025]], MAT.head, { n: 20 }); } // (on Low before the simple bumper, which bulges a little)
    }
    // ---- a tail lamp: a black frame that stands out, a red box with a frame of light and a bulb in its bowl, a clear one for going back.
    { const P = behind(s * TAIL[0], TAIL[1], TAIL[2]), up = 0.0245, low = -0.066;
      if (level < 3) { frame(B, P, box(0.15, 0.206, 0.02, 4), box(0.124, 0.18, 0.012, 4), L.clad, { d: 0.042, b: 0.007, n: 2 }); plate(B, moved(P, 0, up, 0.004), box(0.126, 0.134, 0.004, 2), L.wine, { d: 0.004, b: 0.001 });
        // (Toward the middle of the car the bodywork stands further out than the back of the lamp: there it is covered.)
        sheet(B, 1, 1, (u, v) => [s * mix(0.6575, 0.692, u), TAIL[1] + up + mix(-0.067, 0.067, v), TAIL[2] - mix(0.0187, 0.0098, u)], L.wine, { face: [s * 0.67, 1, -9] }); } else nub(B, P, 0.15, 0.206, 0.034, L.clad, 0.9);
      if (level < 3) { if (level < 2) plate(B, moved(P, 0, up - 0.069, 0.006), box(0.126, 0.007, 0.001, 1), L.clad, { d: 0.026, b: 0.002 }); else nub(B, moved(P, 0, up - 0.069, 0.006), 0.126, 0.007, 0.026, L.clad, 0.9); }
      if (level < 2) {
        frame(B, moved(P, 0, up, 0.008), box(0.112, 0.118, 0.018, 5), box(0.0965, 0.1025, 0.0125, 5), MAT.led, { d: 0.016, b: 0.003 });
        frame(B, moved(P, 0, up, 0.008), box(0.0935, 0.0995, 0.011, 4), box(0.083, 0.089, 0.008, 4), L.wine, { d: 0.012, b: 0.002 });
        lathe(B, moved(P, 0, up, 0.008), [[0.0385, 0], [0.0385, 0.014], [0.036, 0.0165], [0.032, 0.0135], [0.021, 0.004], [0.011, 0.001]], L.glow, { n: 32 }); lathe(B, moved(P, 0, up, 0.008), [[0.0115, 0], [0.0115, 0.009], [0.008, 0.0135], [0, 0.015]], MAT.led, { n: 18 });
        plate(B, moved(P, 0, low, 0.004), box(0.12, 0.044, 0.006, 3), L.clear, { d: 0.0155, b: 0.002 }); for (let i = 0; i < 7; i++) nub(B, moved(P, (i - 3) * 0.0155, low, 0.0195), 0.0125, 0.038, 0.005, L.clear); lathe(B, moved(P, 0, low, 0.0205), [[0.009, 0], [0.008, 0.008], [0, 0.0105]], L.socket, { n: 14 }); // (no lamp of the game says that a car goes back: it stays dark)
      } else if (level === 2) { frame(B, moved(P, 0, up, 0.008), box(0.108, 0.114, 0.012, 2), box(0.076, 0.082, 0.008, 2), MAT.led, { d: 0.012, b: 0.002 }); nub(B, moved(P, 0, up, 0.008), 0.045, 0.05, 0.01, L.glow); nub(B, moved(P, 0, low, 0.004), 0.12, 0.044, 0.0165, L.clear, 0.95); }
      else { nub(B, moved(P, 0, up, 0.034), 0.112, 0.118, 0.004, L.glow); nub(B, moved(P, 0, low, 0.034), 0.12, 0.044, 0.004, L.clear); }
      upTo(1, () => plate(B, beside(s, 0.7945, 1.0185, -1.7025), box(0.03, 0.12, 0.004, 2), L.wine, { d: 0.0035, b: 0.0015 }));
    }
    // ---- a step along the sill: a bent tube with two treads on it, and what holds it.
    upTo(2, () => {
      const line = curve([[s * 0.76, 0.43, 0.7], [s * 0.85, 0.405, 0.64], [s * 0.886, 0.4, 0.52], [s * 0.888, 0.4, 0.3], [s * 0.888, 0.4, 0], [s * 0.886, 0.4, -0.24], [s * 0.85, 0.405, -0.35], [s * 0.76, 0.43, -0.41]]);
      tube(B, line, 0.0275, L.clad, { n: 26, around: 10, ends: false });
      for (const z of [0.28, -0.1]) { const T = (u, v, w = 0) => [s * (0.874 + v), 0.4275 + w, z + u]; upTo(1, () => { plate(B, T, box(0.3, 0.05, 0.01, 3), L.clad, { d: 0.006, b: 0.002 }); }); upTo(0, () => { for (let i = 0; i < 9; i++) for (const v of [-0.012, 0.012]) nub(B, moved(T, (i - 4) * 0.031, v, 0.006), 0.022, 0.008, 0.003, L.clad); }); }
      for (const z of [0.46, 0.08, -0.2]) tube(B, (t) => [s * mix(0.7, 0.88, t), mix(0.45, 0.395, t), z], [0.012, 0.016], L.clad, { n: 1, around: 6, ends: false });
    });
    // ---- mud flaps behind the wheels, bolted on.
    upTo(2, () => { for (const [z, x, y0, y1, lean] of [[0.78, 0.785, 0.3, 0.56, -0.08], [-1.535, 0.785, 0.31, 0.64, 0.06]]) {
      const F = behind(s * x, (y0 + y1) / 2, z, lean); for (const w of [1, -1]) nub(B, on(F(0, 0, 0), { turn: w > 0 ? 0 : Math.PI, lean: w * lean }), 0.235, y1 - y0, 0.004, L.flap, 0.98);
      upTo(0, () => { for (const w of [1, -1]) for (let i = 0; i < 4; i++) nub(B, on(F((i - 1.5) * 0.05, -0.045, w * 0.0035), { turn: w > 0 ? 0 : Math.PI, lean: w * lean }), 0.008, 0.15, 0.0035, L.flap); for (const u of [-0.09, 0, 0.09]) lathe(B, moved(F, u, (y1 - y0) / 2 - 0.03, 0.0035), [[0.009, 0], [0.008, 0.004], [0, 0.005]], L.pipe, { n: 10 }); });
    } });
  }

  // The wiper of the rear window on Medium: its knob and its arm. (Made simple from the model a splinter of it hung in the window.)
  if (level === 1) { nub(B, behind(0.2, 1.65, -1.66), 0.056, 0.05, 0.064, L.clad, 0.8); nub(B, (u, v, w) => [0.2 - w, 1.66 + v, -1.71 + 0.108 * w + u], 0.018, 0.024, 0.35, L.clad, 0.45); }

  // The aerial on Medium and Low: one blade. The thin rod of the model breaks into dots there.
  if (level === 1 || level === 2) { const A = (u, v, w = 0) => [-0.79 + 0.03 * w + u, 1.046 + w, 0.644 - 0.05 * w + v]; nub(B, A, 0.034, 0.034, 0.03, L.clad); nub(B, A, level > 1 ? 0.013 : 0.0095, level > 1 ? 0.013 : 0.0095, 0.89, L.steel, 0.4); }
  if (level === 2) simple(k, L);
  if (level > 2) afar({ ...k, L });

  // ---- what is behind the seven slots: the dark, and a net of wire that follows the face of the grille.
  const face = curve([[0.725, 1.816], [0.82, 1.808], [0.92, 1.792], [1.0, 1.772], [1.075, 1.744]]), at = (y) => face((y - 0.725) / 0.35)[1] - 0.004;
  sheet(B, level > 1 ? 4 : 8, n(6, 2), (u, v) => { const y = mix(0.735, 1.075, v), x = mix(-0.35, 0.35, u); return [x, y, at(y) - 0.05]; }, L.hole, { face: [0, 0.9, 4] });
  for (const s of [1, -1]) sheet(B, 1, n(6, 2), (u, v) => { const y = mix(0.735, 1.075, v); return [s * 0.349, y, at(y) - 0.052 + 0.062 * u]; }, L.hole, { face: [0, 0.9, 1.8] }); // (closed at both ends, or one looks through the last slot past it)
  for (const x of [-0.302, -0.202, -0.101, 0, 0.101, 0.202, 0.302]) {
    if (level > 1) continue;
    const rows = [30, 20][level], cols = [4, 3][level], wire = [0.0015, 0.0022][level], wide = 0.031;
    const strip = (a, b, turn) => { const q = turn ? [[wire, 0], [-wire, 0]] : [[0, wire], [0, -wire]], z = (p) => at(p[1]); k.quad(B, ...[[a, q[0]], [b, q[0]], [b, q[1]], [a, q[1]]].map(([p, o]) => { const e = [p[0] + o[0], p[1] + o[1]]; return [e[0], e[1], z(e)]; }), [0, 0.15, 1], [0, 0.15, 1], [0, 0.15, 1], [0, 0.15, 1], L.mesh); };
    for (let i = 0; i < rows; i++) { const y = mix(0.752, 1.066, i / (rows - 1)); strip([x - wide, y], [x + wide, y], false); }
    for (let i = 0; i < cols; i++) { const u = x + mix(-0.021, 0.021, i / (cols - 1)); for (let j = 0; j < n(5, 3); j++) { const m = n(5, 3); strip([u, mix(0.745, 1.07, j / m)], [u, mix(0.745, 1.07, (j + 1) / m)], true); } }
  }

  // ---- a flat holder for the number plate under the bumper (render/plates.ts), the same on every level.
  nub(B, ahead(0, 0.462, 1.9), 0.462, 0.116, 0.086, L.clad, 0.97);

  // ---- dark sheets behind the gaps beside the bonnet, ahead of the doors, and over them: the panels are thin shells, and one sees the sky through the gaps.
  upTo(2, () => {
    const under = curve([[0.42, 0.742, 1.19], [0.6, 0.735, 1.19], [0.8, 0.718, 1.187], [1.0, 0.698, 1.152], [1.2, 0.682, 1.128], [1.4, 0.652, 1.1], [1.6, 0.624, 1.092], [1.71, 0.602, 1.07]]);
    for (const s of [1, -1]) {
      sheet(B, level > 1 ? 4 : 8, 1, (u, v) => { const [z, x, top] = under(u); return [s * x, mix(1.0, top, v), z]; }, L.hole, { face: [s * 6, 1.1, 1] });
      sheet(B, 1, 1, (u, v) => [s * 0.752, mix(0.58, 1.2, v), mix(0.37, 0.5, u)], L.hole, { face: [s * 6, 1, 0.4] });
      sheet(B, level > 1 ? 3 : 6, 1, (u, v) => { const z = mix(0.2, -0.64, u); return [s * mix(0.718, 0.655, v), mix(1.7, 1.752 + 0.02 * Math.min(1, 2 * u), v), z]; }, L.hole, { face: [s * 6, 0.2, -0.2] });
    }
    // (Over the rear wheels; from low down one looks past the arch there.)
    for (const s of [1, -1]) sheet(B, 1, 1, (u, v) => [s * 0.7, mix(0.78, 1.06, v), mix(-0.4, -1.62, u)], L.hole, { face: [s * 6, 0.9, -1] });
    // (The backs of the arches, behind the front wheels and ahead of the rear ones: the model has none, and one saw the paint beside the door through them in a thin red line.)
    for (const [way, x0, x1, line] of [[1, 0.735, 0.897, [[0.55, 0.712, 0.79], [0.6, 0.738, 0.79], [0.7, 0.788, 0.848], [0.8, 0.852, 0.905], [0.9, 0.918, 0.972], [0.96, 0.965, 1.024], [1.0, 1.01, 1.07]]], [-1, 0.8, 0.9, [[0.55, -0.42, -0.485], [0.6, -0.455, -0.505], [0.7, -0.52, -0.557], [0.8, -0.59, -0.625], [0.9, -0.665, -0.702], [0.95, -0.712, -0.76], [0.985, -0.76, -0.82]]]])
      for (const s of [1, -1]) sheet(B, 1, 1, (u, v) => { const [y, a, b] = curve(line)(v); return [s * mix(x0, x1, u), y, mix(a, b, u)]; }, L.hole, { face: [s * 0.8, 0.5, way * 5], vs: [0, 0.2, 0.45, 0.7, 1] });
    // (Behind the cap of the tank, which sits in a hole on the left side.)
    if (level > 1) sheet(B, 1, 1, (u, v) => [0.755, mix(0.92, 1.16, v), mix(-1.4, -1.63, u)], L.hole, { face: [6, 1, -1.5] });
    // (Over the front wheels on Medium and Low, where little is left of what is under the bonnet.)
    if (level > 0) for (const s of [1, -1]) { sheet(B, 1, 1, (u, v) => [s * mix(0.63, 0.575, u), mix(mix(0.55, 0.72, u), 1.035, v), mix(0.72, 1.74, u)], L.hole, { face: [s * 6, 0.9, 1.2] }); sheet(B, 1, 1, (u, v) => [s * 0.7, mix(0.81, 0.93, v), mix(1.6, 1.85, u)], L.hole, { face: [s * 6, 0.9, 1.7] }); } // (from the side one saw through under both arches)
    sheet(B, 2, 1, (u, v) => [mix(-0.6, 0.6, u), mix(1.67, 1.765, v), mix(-1.642, -1.605, v)], L.hole, { face: [0, 1, -9] }); // (behind the hinges of the rear window)
    // (The front arches from below, on Medium and Low: from behind one saw the sky through them.)
    if (level > 0) for (const s of [1, -1]) sheet(B, 1, 4, (u, v) => { const [z, y] = curve([[1.16, 0.985], [1.4, 0.985], [1.62, 0.968], [1.745, 0.915], [1.775, 0.828]])(v); return [s * mix(0.575, 0.905, u), y, z]; }, L.hole, { face: [s * 0.75, 0.5, 1.3] });
    sheet(B, 1, 1, (u, v) => [mix(-0.07, 0.07, u), mix(1.66, 1.735, v), mix(0.355, 0.307, v)], L.hole, { face: [0, 2, 9] }); // (where the foot of the mirror sits in the windscreen)
  });

  // ---- the black border printed on the rear window. (The model has it in steps round the hinges, which look torn.)
  { const z = (u, v) => curve([[1.714], [1.7115], [1.7065], [1.7], [1.6925], [1.6835], [1.6735], [1.664], [1.6555]])((v - 1.195) / 0.509)[0] - 0.0135 * (u / 0.6) ** 2, Q = (u, v, w = 0) => [-u, v, -z(u, v) - w];
    const line = (low, up, y0, y1, r) => { const c = corners([[-low, y0], [low, y0], [up, y1], [-up, y1]], r, n(7)), m = c.length / 4; return c.flatMap((p, i) => { const q = c[(i + 1) % c.length], cuts = i % m === m - 1 ? [n(10, 2), n(6), n(10, 2), n(6)][(i - m + 1) / m] : 1; return Array.from({ length: cuts }, (_, j) => mix(p, q, j / cuts)); }); };
    const [a, b] = [line(0.6165, 0.5775, 1.193, 1.7058, 0.028), line(0.553, 0.514, 1.21, 1.662, 0.05)], way = [0, 0.12, -0.99];
    a.forEach((p, i) => { const j = (i + 1) % a.length; k.quad(B, Q(...p, 0.0025), Q(...a[j], 0.0025), Q(...b[j], 0.0025), Q(...b[i], 0.0025), way, way, way, way, L.band); });
    // (And a dark ring 2 cm behind it, out under the hard top: between the two one saw the sky in thin white lines.)
    upTo(2, () => { const rows = [[0.678, 1.158], [0.672, 1.45], [0.648, 1.742]], ring = (o) => [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]].map(([i, j]) => { const [x, y] = rows[j], side = i - 1; return [side * (x - o * 0.085), j === 0 ? y + o * 0.044 : j === 2 ? y - o * 0.058 : y]; }), [c, d] = [ring(0), ring(1)], R = ([u, v]) => { const q = Q(u, v, -0.022); return [q[0], q[1], q[2] + 0.75 * Math.max(0, v - 1.704)]; };
      c.forEach((p, i) => { const j = (i + 1) % c.length; k.quad(B, R(p), R(c[j]), R(d[j]), R(d[i]), way, way, way, way, L.hole); }); }); }

  // ---- dark behind the gap over the seven slots: from low down one saw the sky through it, under the bonnet and out at its side. (Its lower edge stays over the bowls of the headlamps.)
  upTo(1, () => sheet(B, 8, 1, (u, v) => { const x = mix(-0.58, 0.58, u), q = (x / 0.55) ** 2; return [x, mix(1.085, 1.146 - 0.03 * q, v), 1.737 - 0.034 * q]; }, L.hole, { face: [0, 1, 6] }));

  // ---- the vent in the cowl before the windscreen: black, with ribs across. (The model has strips there that sink into the paint.)
  upTo(2, () => { const Q = (u, v, w = 0) => { const z = 0.688 + v; return [u, 1.2812 - 0.066 * (z - 0.6) - 0.055 * u * u + w, z]; }, wide = 0.45; const line = []; for (const [v, d] of [[-0.052, 1], [0.052, -1]]) for (let i = 0; i <= 6; i++) line.push([d * (i / 6 - 0.5) * wide, v]);
    plate(B, Q, line, L.clad, { d: level > 1 ? 0.007 : 0.0035, b: 0.0015, n: 1 }); upTo(1, () => { for (let i = 0; i < 17; i++) nub(B, (u, v, w) => Q((i - 8) * 0.0255 + u + v * 0.12, v, 0.0034 + w), 0.011, 0.084, 0.0045, L.hole, 0.8); }); });

  // ---- the third brake light: a row of small lamps on its arm over the spare wheel.
  { const P = behind(0, 1.4605, -1.809); if (level < 2) { frame(B, P, box(0.186, 0.058, 0.01, 3), box(0.166, 0.038, 0.006, 3), L.clad, { d: 0.016, b: 0.003 }); plate(B, P, box(0.17, 0.042, 0.004, 1), L.wine, { d: 0.004, b: 0.001 }); } else nub(B, moved(P, 0, 0, -0.004), 0.186, 0.058, 0.012, L.clad, 0.9); if (level < 2) for (let i = 0; i < 6; i++) nub(B, moved(P, (i - 2.5) * 0.0265, 0, 0.004), 0.021, 0.027, 0.008, L.stop); else nub(B, moved(P, 0, 0, 0.004), 0.15, 0.028, 0.008, L.stop); }

  // ---- the spare wheel: a tyre with blocks on its tread, a ring of steel, and a cover in the car's colour with a flat middle for the number plate.
  { const P = behind(...SPARE), round = level === 1 ? 82 : 64;
    lathe(B, P, level < 1 ? [[0.3, -0.08], [0.37, -0.082], [0.392, -0.062], [0.399, -0.045], [0.3995, 0.14], [0.393, 0.166], [0.377, 0.186], [0.352, 0.194]] : level < 3 ? [[0.3, -0.08], [0.388, -0.068], [0.3985, -0.045], [0.3995, 0.14], [0.385, 0.178], [0.352, 0.194]] : [[0.3, -0.07], [0.402, -0.05], [0.4, 0.15], [0.352, 0.194]], MAT.rubber, { n: round });
    if (level < 3) lathe(B, P, level < 1 ? [[0.354, 0.186], [0.354, 0.206], [0.349, 0.2125], [0.338, 0.2125], [0.332, 0.206]] : [[0.354, 0.186], [0.35, 0.212], [0.332, 0.21]], L.alloy, { n: round });
    lathe(B, P, level < 1 ? [[0.333, 0.2], [0.3285, 0.2205], [0.32, 0.23], [0.306, 0.2355], [0.29, 0.236], [0.2805, 0.2325], [0.2735, 0.2318], [0.266, 0.2355], [0.25, 0.2405], [0.2, 0.2455], [0.1, 0.249], [0, 0.25]] : level < 2 ? [[0.333, 0.2], [0.326, 0.2245], [0.31, 0.235], [0.29, 0.236], [0.2765, 0.2318], [0.262, 0.237], [0.2, 0.2455], [0, 0.25]] : level === 2 ? [[0.333, 0.2], [0.322, 0.229], [0.292, 0.236], [0.276, 0.232], [0.25, 0.2405], [0, 0.25]] : [[0.36, 0.19], [0.3, 0.236], [0, 0.25]], MAT.paint, { n: round });
    if (level < 2) { // Three rows of blocks, the middle one half a block on.
      const count = level ? 30 : 42, r0 = 0.398, r1 = 0.4075;
      for (const [w0, w1, shift] of level ? [[-0.048, 0.03, 0], [0.058, 0.144, 0.5]] : [[-0.052, 0.002, 0], [0.018, 0.078, 0.5], [0.094, 0.146, 0]]) for (let i = 0; i < count; i++) {
        const a0 = ((i + shift) / count) * 2 * Math.PI, a1 = a0 + (2 * Math.PI / count) * 0.74, c = (a, r, w) => P(Math.cos(a) * r, Math.sin(a) * r, w), slant = w0 > 0 && shift ? 0.025 : 0.012, A0 = a0 + slant, A1 = a1 + slant, mid = c((a0 + a1) / 2, 0.2, (w0 + w1) / 2);
        for (const q of [[c(a0, r1, w0), c(a1, r1, w0), c(A1, r1, w1), c(A0, r1, w1)], [c(a0, r0, w0), c(a0, r1, w0), c(A0, r1, w1), c(A0, r0, w1)], [c(a1, r0, w0), c(a1, r1, w0), c(A1, r1, w1), c(A1, r0, w1)], [c(A0, r0, w1), c(A1, r0, w1), c(A1, r1, w1), c(A0, r1, w1)], [c(a0, r0, w0), c(a1, r0, w0), c(a1, r1, w0), c(a0, r1, w0)]]) {
          const e = q[1].map((x, j) => x - q[0][j]), f = q[3].map((x, j) => x - q[0][j]); let m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...m), o = q[0].map((x, j) => (q[0][j] + q[2][j]) / 2 - mid[j]); m = m.map((x) => x / l * (m[0] * o[0] + m[1] * o[1] + m[2] * o[2] < 0 ? -1 : 1)); k.quad(B, ...q, m, m, m, m, MAT.rubber);
        }
      }
    }
  }
}

/** On Low: the front bumper, bent round the nose like the real one, what hangs under it, the axles, and the wipers. Made simple from the model they fall to splinters. */
function simple({ bins, quad, tube, lathe }, L) {
  const B = 'body', bow = [[0, 2.065], [0.325, 2.066], [0.347, 2.122], [0.5, 2.113], [0.518, 2.048], [0.62, 2.03], [0.74, 2.002], [0.85, 1.968], [0.9, 1.9], [0.922, 1.82]];
  /** Its cut across: over it, round the edge, the face, and under it. How far back of the face, how high, and which way it looks. */
  const cut = ([x, z]) => { const s = x > 0.88 ? (x - 0.88) / 0.042 : 0, a = Math.max(0, 0.03 * s), p = (back, y, up, on) => ({ y: y < 0.62 ? y + a : y - a, z: Math.max(1.8, z - back), up, on }); return [{ y: 0.706 - a, z: 1.79, up: 1, on: 0.05 }, p(0.03, 0.703, 0.75, 0.65), p(0, 0.677, 0.22, 1), p(0, 0.56, -0.2, 1), p(0.04, 0.534, -0.85, 0.5)]; };
  for (const s of [1, -1]) for (let i = 0; i + 1 < bow.length; i++) {
    const [p, q] = [bow[i], bow[i + 1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]), out = [(p[1] - q[1]) / l, (q[0] - p[0]) / l], [a, b] = [cut(p), cut(q)], at = (x, c) => [s * x, c.y, c.z], n = (c) => [s * out[0] * c.on, c.up, out[1] * c.on];
    for (let j = 0; j < 4; j++) quad(B, at(p[0], a[j]), at(q[0], b[j]), at(q[0], b[j + 1]), at(p[0], a[j + 1]), n(a[j]), n(b[j]), n(b[j + 1]), n(a[j + 1]), L.clad);
  }
  // (Its ends closed, and what of its back stands out past the wheels: from behind it looked like a bent wire.)
  for (const s of [1, -1]) { const c = cut(bow.at(-1)).map((q) => [s * 0.922, q.y, q.z]), out = [s, 0, -0.2], back = [0, -0.1, -1]; quad(B, c[0], c[1], c[2], c[3], out, out, out, out, L.clad); quad(B, c[0], c[3], c[4], c[0].map((x, i) => (x + c[4][i]) / 2), out, out, out, out, L.clad); for (let i = 5; i + 1 < bow.length; i++) if (i !== 6) { const at = (j, e) => { const p = bow[j]; return [s * p[0], cut(p)[e].y, e && j + 1 === bow.length ? 1.8 : 1.79]; }, j = i === 5 ? 7 : i + 1; quad(B, at(i, 0), at(j, 0), at(j, 4), at(i, 4), back, back, back, back, L.clad); } }
  for (const s of [1, -1]) quad(B, [s * 0.64, 0.4, 1.7], [s * 0.64, 0.4, 1.9], [s * 0.64, 0.7, 2.02], [s * 0.64, 0.7, 1.7], [s, 0, 0], [s, 0, 0], [s, 0, 0], [s, 0, 0], L.clad); // (what holds it: seen from the side)
  const chin = [[0, 0], [0.48, -0.013], [0.54, -0.055], [0.625, -0.075], [0.66, -0.24]], low = [[0.54, 1.962, 0.1], [0.45, 1.925, -0.25], [0.362, 1.8, -0.6]];
  for (const s of [1, -1]) for (let i = 0; i + 1 < chin.length; i++) for (let j = 0; j < 2; j++) { const [[x0, d0], [x1, d1]] = [chin[i], chin[i + 1]], a = s * Math.max(0, d0 - d1) / (x1 - x0) * 0.8, [[y0, z0, u0], [y1, z1, u1]] = [low[j], low[j + 1]]; quad(B, [s * x0, y0, z0 + d0], [s * x1, y0, z0 + d1], [s * x1, y1, z1 + d1], [s * x0, y1, z1 + d0], [a, u0, 1], [a, u0, 1], [a, u1, 1], [a, u1, 1], L.clad); }
  for (const [y, z, x, way] of [[0.397, 1.381, 0.19, 1], [0.357, -1.05, 0, -1]]) { tube(B, (t) => [mix(-0.62, 0.62, t), y, z], 0.034, L.under, { n: 1, around: 4, ends: false }); lathe(B, way > 0 ? ahead(x, y - 0.03, z) : behind(x, y - 0.03, z), [[0.105, -0.02], [0.075, 0.075], [0, 0.095]], L.under, { n: 18 }); }
  // (Not what of the wipers looks to the driver: there the game's own move over the glass.)
  const before = bins.body.length;
  for (const [foot, on, from, to] of [[[-0.121, 1.262, 0.655], [-0.47, 1.36, 0.566], [-0.664, 1.352, 0.536], [-0.296, 1.352, 0.561]], [[0.454, 1.262, 0.655], [0.1, 1.36, 0.58], [-0.094, 1.355, 0.566], [0.274, 1.355, 0.563]]]) { tube(B, (t) => mix(foot, on, t), 0.007, L.steel, { n: 1, around: 4, ends: false }); tube(B, (t) => mix(from, to, t), 0.009, L.steel, { n: 1, around: 4, ends: false }); }
  bins.body.push(...bins.body.splice(before).filter((t) => [0.385, 1.51, -0.13].reduce((sum, e, i) => sum + t.n[0][i] * (e - (t.v[0][i] + t.v[1][i] + t.v[2][i]) / 3), 0) < 0));
}

/** What of the black plastic one sees from far away: arches, bumpers, sills, mirrors, and the dark under the car. */
function afar({ L, block, quad }) {
  const B = 'body', box = (x, y, z, w, h, d, mat, warp) => block(B, (u, v, q) => [x + u, y + v, z + q], w, h, d, 0, mat, warp ? { warp } : {});
  // (The lower edge of the bumper stays over the number plate, which is drawn bigger from far off.)
  box(0, 0.63, 1.965, 1.84, 0.18, 0.3, L.clad, ([u, v, w]) => [u, v, w > 0 ? w - 0.05 * Math.abs(u) : w]); box(0, 0.45, 1.86, 1.2, 0.2, 0.2, L.clad); box(0, 0.585, -1.7, 1.86, 0.2, 0.32, L.clad); box(0, 0.55, 0.05, 1.1, 0.3, 3.4, L.under);
  for (const s of [1, -1]) {
    box(s * 0.68, 0.45, 0.1, 0.29, 0.17, 1.4, L.clad); box(s * 0.885, 1.33, 0.33, 0.18, 0.19, 0.08, L.clad); box(s * 0.82, 1.2, 0.38, 0.1, 0.1, 0.08, L.clad);
    for (const line of [[[0.72, 0.54], [0.86, 0.79], [1.0, 0.975], [1.14, 1.035], [1.5, 1.045], [1.74, 0.965], [1.89, 0.87]], [[-0.43, 0.54], [-0.6, 0.8], [-0.74, 0.975], [-0.88, 1.012], [-1.2, 1.012], [-1.37, 0.95], [-1.57, 0.69]]]) for (let i = 0; i + 1 < line.length; i++) {
      const [[z0, y0], [z1, y1]] = [line[i], line[i + 1]], l = Math.hypot(z1 - z0, y1 - y0), n = [0, Math.abs(z1 - z0) / l, (y0 - y1) / l * Math.sign(z1 - z0)], o = [s, 0, 0], a = z0 > 0 && i > 2 ? 0.62 : 0.78, e = 0.938;
      quad(B, [s * a, y0, z0], [s * e, y0, z0], [s * e, y1, z1], [s * a, y1, z1], n, n, n, n, L.clad); quad(B, [s * e, y0, z0], [s * e, y1, z1], [s * e, y1 - 0.08, z1], [s * e, y0 - 0.08, z0], o, o, o, o, L.clad);
    }
  }
}

/**
 * A wheel in the car's space, for the front left one with its middle at `at`: a rim with a lip, five wide solid spokes whose faces shine and whose sides are dark, nuts, a smooth cap (no
 * sign on it), and behind the spokes a brake disc with its caliper (that one does not turn: MAT.caliper).
 */
export function wheel(k, L, at) {
  const { level, lathe, block, upTo, n } = k, W = 'wheel', TURN5 = 2 * Math.PI / 5, P = on(at, { turn: Math.PI / 2 }), dish = (u, v) => 0.021 * Math.min(1, Math.hypot(u, v) / 0.22) ** 1.6, S = (u, v, w = 0) => P(u, v, w + 0.074 + dish(u, v));
  lathe(W, P, level < 2 ? [[0.2385, 0.09], [0.2385, 0.111], [0.2345, 0.1165], [0.2285, 0.1165], [0.2235, 0.111], [0.2205, 0.1]] : [[0.2385, 0.095], [0.2345, 0.1165], [0.2205, 0.1]], L.alloy, { n: 52 });
  lathe(W, P, level < 2 ? [[0.2205, 0.1], [0.2105, 0.072], [0.2055, 0.02], [0.206, -0.1]] : [[0.2205, 0.1], [0.206, -0.06]], L.pocket, { n: 50 });
  // Five wide spokes: each has points up one side, round the rim, and down the other; between two of them lies one point at the hub.
  const side = level < 1 ? [[0.09, 0.0455], [0.13, 0.0435], [0.17, 0.044], [0.197, 0.0475], [0.211, 0.0525]] : level < 2 ? [[0.09, 0.0455], [0.16, 0.0435], [0.205, 0.05]] : [[0.09, 0.0445], [0.19, 0.0455]], ends = level < 1 ? [-1, -0.4, 0.4, 1] : [-1, 1], m = side.length, one = 2 * m + ends.length + 1;
  const star = (less) => { const out = []; for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * TURN5, c = Math.cos(a), s = Math.sin(a), put = (r, b) => out.push([c * r - s * b, s * r + c * b]), g = a + TURN5 / 2, q = 0.086 - less;
    for (const [r, b] of side) put(r, less - b); for (const t of ends) { const e = t * (0.262 - less / 0.22); put(Math.cos(e) * 0.2215, Math.sin(e) * 0.2215); } for (const [r, b] of [...side].reverse()) put(r, b - less); out.push([Math.cos(g) * q, Math.sin(g) * q]); } return out; };
  /** Which way the metal looks at a place: the spokes rise a little toward the rim. */
  const mid = P(0, 0, 0), up = (u, v) => { const r = Math.hypot(u, v) || 1, d = (dish(r + 0.002, 0) - dish(r - 0.002, 0)) / 0.004; return P(-u / r * d, -v / r * d, 1).map((x, i) => x - mid[i]); }, flat = up(0, 0), O = star(0), I = star(level < 2 ? 0.0028 : 0), high = 0.0075;
  O.forEach((p, i) => {
    const j = (i + 1) % O.length, q = O[j], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, out = P((q[1] - p[1]) / l, (p[0] - q[0]) / l, 0).map((x, k) => x - mid[k]), edge = level < 2 ? high - 0.0026 : high, slant = out.map((x, k) => x + flat[k]);
    k.quad(W, S(...p, -0.034), S(...q, -0.034), S(...q, 0.001), S(...p, 0.001), out, out, out, out, L.pocket); k.quad(W, S(...p, 0.001), S(...q, 0.001), S(...q, edge), S(...p, edge), out, out, slant, slant, L.alloy);
    if (level < 2) k.quad(W, S(...p, edge), S(...q, edge), S(...I[j], high), S(...I[i], high), slant, slant, up(...I[j]), up(...I[i]), L.alloy);
  });
  const face = (...l) => { const [a, b, c, d] = l.map((i) => (i < 0 ? [0, 0] : I[i % I.length])), at = [a, b, c, d ?? c]; k.quad(W, ...at.map((p) => S(...p, high)), ...at.map((p) => up(...p)), L.alloy); };
  for (let i = 0; i < 5; i++) { const at = i * one, last = at + one - 2; for (let j = 0; j + 1 < m; j++) face(at + j, at + j + 1, last - j - 1, last - j); face(at + m - 1, at + m, last - m, last - m + 1); if (ends.length > 2) face(at + m, at + m + 1, at + m + 2, at + m + 3); face(-1, at, last); face(-1, last, last + 1); face(-1, last + 1, at + one); }
  lathe(W, P, level < 2 ? [[0.034, 0.078], [0.034, 0.0905], [0.0315, 0.0935], [0.0285, 0.0935], [0.027, 0.0925], [0.018, 0.0955], [0, 0.097]] : [[0.034, 0.078], [0.031, 0.0935], [0, 0.097]], L.alloy, { n: level === 1 ? 25 : 28 });
  upTo(1, () => {
    for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * 2 * Math.PI / 5, N = (u, v, w = 0) => S(Math.cos(a) * 0.0615 + u, Math.sin(a) * 0.0615 + v, w + 0.0075); upTo(0, () => lathe(W, N, [[0.0136, 0.0004], [0.0132, 0.0024], [0.0098, 0.0026]], L.pocket, { n: 16 })); k.lathe(W, N, [[0.0098, 0], [0.0098, 0.013], [0.0075, 0.0165], [0, 0.0175]], MAT.disc, { n: level ? 13 : 6 }); }
    const D = (u, v, w = 0) => P(u, v, w - 0.012); lathe(W, D, [[0.157, -0.014], [0.157, 0.006], [0.155, 0.008], [0.093, 0.008], [0.088, 0.014], [0.086, 0.036], [0.08, 0.041], [0.03, 0.043]], (i) => (i < 3 ? MAT.disc : L.pocket), { n: level ? 32 : 40 });
    block(W, (u, v, w = 0) => D(u - 0.137, v + 0.045, w + 0.012), 0.062, 0.13, 0.055, 0.012, MAT.caliper, { nv: 2, warp: ([u, v, w]) => [u + 1.9 * v * v, v, w] });
  });
  if (level > 1) { lathe(W, P, [[0.21, -0.01], [0.155, -0.005]], L.hole, { n: 24 }); lathe(W, P, [[0.157, -0.005], [0.05, 0.01]], MAT.disc, { n: 24 }); }
}
