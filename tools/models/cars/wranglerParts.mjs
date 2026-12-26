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
        plate(B, moved(P, 0, low, 0.004), box(0.12, 0.044, 0.006, 3), L.clear, { d: 0.0155, b: 0.002 }); for (let i = 0; i < 7; i++) nub(B, moved(P, (i - 3) * 0.0155, low, 0.0195), 0.0125, 0.038, 0.005, L.bowl); lathe(B, moved(P, 0, low, 0.0205), [[0.009, 0], [0.008, 0.008], [0, 0.0105]], L.halo, { n: 14 });
      } else if (level === 2) { frame(B, moved(P, 0, up, 0.008), box(0.108, 0.114, 0.012, 2), box(0.076, 0.082, 0.008, 2), MAT.led, { d: 0.012, b: 0.002 }); nub(B, moved(P, 0, up, 0.008), 0.045, 0.05, 0.01, L.glow); nub(B, moved(P, 0, low, 0.004), 0.12, 0.044, 0.0165, L.clear, 0.95); }
      else { nub(B, moved(P, 0, up, 0.034), 0.112, 0.118, 0.004, L.glow); nub(B, moved(P, 0, low, 0.034), 0.12, 0.044, 0.004, L.clear); }
      upTo(1, () => plate(B, beside(s, 0.7945, 1.0185, -1.7025), box(0.03, 0.12, 0.004, 2), L.wine, { d: 0.0035, b: 0.0015 }));
    }
    // ---- a step along the sill: a bent tube with two treads on it, and what holds it.
    upTo(2, () => {
      const line = curve([[s * 0.76, 0.43, 0.7], [s * 0.85, 0.405, 0.64], [s * 0.886, 0.4, 0.52], [s * 0.888, 0.4, 0.3], [s * 0.888, 0.4, 0], [s * 0.886, 0.4, -0.24], [s * 0.85, 0.405, -0.35], [s * 0.76, 0.43, -0.41]]);
      tube(B, line, 0.0275, L.steel, { n: 26, around: 10, ends: false });
      for (const z of [0.28, -0.1]) { const T = (u, v, w = 0) => [s * (0.874 + v), 0.4275 + w, z + u]; upTo(1, () => { plate(B, T, box(0.3, 0.05, 0.01, 3), L.flap, { d: 0.006, b: 0.002 }); }); upTo(0, () => { for (let i = 0; i < 9; i++) for (const v of [-0.012, 0.012]) nub(B, moved(T, (i - 4) * 0.031, v, 0.006), 0.022, 0.008, 0.003, L.clad); }); }
      for (const z of [0.46, 0.08, -0.2]) tube(B, (t) => [s * mix(0.7, 0.88, t), mix(0.45, 0.395, t), z], [0.012, 0.016], L.steel, { n: 1, around: 6, ends: false });
    });
    // ---- mud flaps behind the wheels, bolted on.
    upTo(2, () => { for (const [z, x, y0, y1, lean] of [[0.78, 0.785, 0.3, 0.56, -0.08], [-1.535, 0.785, 0.31, 0.64, 0.06]]) {
      const F = behind(s * x, (y0 + y1) / 2, z, lean); for (const w of [1, -1]) nub(B, on(F(0, 0, 0), { turn: w > 0 ? 0 : Math.PI, lean: w * lean }), 0.235, y1 - y0, 0.004, L.flap, 0.98);
      upTo(0, () => { for (const w of [1, -1]) for (let i = 0; i < 4; i++) nub(B, on(F((i - 1.5) * 0.05, -0.045, w * 0.0035), { turn: w > 0 ? 0 : Math.PI, lean: w * lean }), 0.008, 0.15, 0.0035, L.flap); for (const u of [-0.09, 0, 0.09]) lathe(B, moved(F, u, (y1 - y0) / 2 - 0.03, 0.0035), [[0.009, 0], [0.008, 0.004], [0, 0.005]], L.pipe, { n: 10 }); });
    } });
  }

  // The aerial on Low: one blade. The thin rod of the model breaks into dots there.
  if (level === 2) { const A = (u, v, w = 0) => [-0.79 + 0.03 * w + u, 1.046 + w, 0.644 - 0.05 * w + v]; nub(B, A, 0.034, 0.034, 0.03, L.clad); nub(B, A, 0.013, 0.013, 0.89, L.steel, 0.4); }
  if (level > 2) afar({ ...k, L });

  // ---- what is behind the seven slots: the dark, and a net of wire that follows the face of the grille.
  const face = curve([[0.725, 1.816], [0.82, 1.808], [0.92, 1.792], [1.0, 1.772], [1.075, 1.744]]), at = (y) => face((y - 0.725) / 0.35)[1] - 0.004;
  sheet(B, level > 1 ? 4 : 8, n(6, 2), (u, v) => { const y = mix(0.735, 1.075, v), x = mix(-0.35, 0.35, u); return [x, y, at(y) - 0.05]; }, L.hole, { face: [0, 0.9, 4] });
  for (const s of [1, -1]) sheet(B, 1, n(6, 2), (u, v) => { const y = mix(0.735, 1.075, v); return [s * 0.349, y, at(y) - 0.052 + 0.062 * u]; }, L.hole, { face: [0, 0.9, 1.8] }); // (closed at both ends, or one looks through the last slot past it)
  for (const x of [-0.302, -0.202, -0.101, 0, 0.101, 0.202, 0.302]) {
    if (level > 2) continue;
    const rows = [30, 20, 9][level], cols = [4, 3, 0][level], wire = [0.0015, 0.0022, 0.0045][level], wide = 0.031;
    const strip = (a, b, turn) => { const q = turn ? [[wire, 0], [-wire, 0]] : [[0, wire], [0, -wire]], z = (p) => at(p[1]); k.quad(B, ...[[a, q[0]], [b, q[0]], [b, q[1]], [a, q[1]]].map(([p, o]) => { const e = [p[0] + o[0], p[1] + o[1]]; return [e[0], e[1], z(e)]; }), [0, 0.15, 1], [0, 0.15, 1], [0, 0.15, 1], [0, 0.15, 1], L.mesh); };
    for (let i = 0; i < rows; i++) { const y = mix(0.752, 1.066, i / (rows - 1)); strip([x - wide, y], [x + wide, y], false); }
    for (let i = 0; i < cols; i++) { const u = x + mix(-0.021, 0.021, i / (cols - 1)); for (let j = 0; j < n(5, 3); j++) { const m = n(5, 3); strip([u, mix(0.745, 1.07, j / m)], [u, mix(0.745, 1.07, (j + 1) / m)], true); } }
  }

  // ---- a flat holder for the number plate under the bumper (render/plates.ts), the same on every level.
  nub(B, ahead(0, 0.462, 1.9), 0.462, 0.116, 0.086, L.clad, 0.97);

  // ---- dark sheets behind the gaps beside the bonnet, ahead of the doors, over them and over the rear window: the panels are thin shells, and one sees the sky through the gaps.
  upTo(2, () => {
    const under = curve([[0.42, 0.742, 1.19], [0.6, 0.735, 1.19], [0.8, 0.718, 1.187], [1.0, 0.698, 1.152], [1.2, 0.682, 1.128], [1.4, 0.652, 1.1], [1.6, 0.624, 1.092], [1.71, 0.602, 1.07]]);
    for (const s of [1, -1]) {
      sheet(B, level > 1 ? 4 : 8, 1, (u, v) => { const [z, x, top] = under(u); return [s * x, mix(1.0, top, v), z]; }, L.hole, { face: [s * 6, 1.1, 1] });
      sheet(B, 1, 1, (u, v) => [s * 0.752, mix(0.58, 1.2, v), mix(0.37, 0.5, u)], L.hole, { face: [s * 6, 1, 0.4] });
      sheet(B, level > 1 ? 3 : 6, 1, (u, v) => { const z = mix(0.2, -0.64, u); return [s * mix(0.718, 0.655, v), mix(1.7, 1.752 + 0.02 * Math.min(1, 2 * u), v), z]; }, L.hole, { face: [s * 6, 0.2, -0.2] });
    }
    // (Over the rear wheels; from low down one looks past the arch there.)
    for (const s of [1, -1]) sheet(B, 1, 1, (u, v) => [s * 0.7, mix(0.78, 1.06, v), mix(-0.4, -1.62, u)], L.hole, { face: [s * 6, 0.9, -1] });
    // (Behind the cap of the tank, which sits in a hole on the left side.)
    if (level > 1) sheet(B, 1, 1, (u, v) => [0.755, mix(0.92, 1.16, v), mix(-1.4, -1.63, u)], L.hole, { face: [6, 1, -1.5] });
    // (Over the front wheels on Low, where little is left of what is under the bonnet.)
    if (level > 1) for (const s of [1, -1]) sheet(B, 1, 1, (u, v) => [s * mix(0.585, 0.665, u), mix(1.22, 1.7, v), mix(-1.676, -1.622, v)], L.hole, { face: [0, 1.4, -9] }); // (beside the rear window)
    if (level > 1) for (const s of [1, -1]) sheet(B, 1, 1, (u, v) => [s * mix(0.63, 0.575, u), mix(0.72, 1.035, v), mix(0.72, 1.74, u)], L.hole, { face: [s * 6, 0.9, 1.2] });
    sheet(B, 1, 1, (u, v) => [mix(-0.07, 0.07, u), mix(1.66, 1.735, v), mix(0.355, 0.307, v)], L.hole, { face: [0, 2, 9] }); // (where the foot of the mirror sits in the windscreen)
    sheet(B, 2, 1, (u, v) => [mix(-0.6, 0.6, u), mix(1.67, 1.765, v), mix(-1.642, -1.605, v)], L.hole, { face: [0, 1, -9] });
  });

  // ---- the vent in the cowl before the windscreen: black, with ribs across. (The model has strips there that sink into the paint.)
  upTo(2, () => { const Q = (u, v, w = 0) => { const z = 0.688 + v; return [u, 1.2812 - 0.066 * (z - 0.6) - 0.055 * u * u + w, z]; }, wide = 0.45; const line = []; for (const [v, d] of [[-0.052, 1], [0.052, -1]]) for (let i = 0; i <= 6; i++) line.push([d * (i / 6 - 0.5) * wide, v]);
    plate(B, Q, line, L.clad, { d: 0.0035, b: 0.0015, n: 1 }); upTo(1, () => { for (let i = 0; i < 17; i++) nub(B, (u, v, w) => Q((i - 8) * 0.0255 + u + v * 0.12, v, 0.0034 + w), 0.011, 0.084, 0.0045, L.hole, 0.8); }); });

  // ---- the third brake light: a row of small lamps on its arm over the spare wheel.
  { const P = behind(0, 1.4605, -1.809); if (level < 2) { frame(B, P, box(0.186, 0.058, 0.01, 3), box(0.166, 0.038, 0.006, 3), L.clad, { d: 0.016, b: 0.003 }); plate(B, P, box(0.17, 0.042, 0.004, 1), L.wine, { d: 0.004, b: 0.001 }); } else nub(B, moved(P, 0, 0, -0.004), 0.186, 0.058, 0.012, L.clad, 0.9); if (level < 2) for (let i = 0; i < 6; i++) nub(B, moved(P, (i - 2.5) * 0.0265, 0, 0.004), 0.021, 0.027, 0.008, MAT.led); else nub(B, moved(P, 0, 0, 0.004), 0.15, 0.028, 0.008, MAT.led); }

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
 * A wheel in the car's space, for the front left one with its middle at `at`: a rim with a lip, five wide spokes whose faces shine and whose sides are dark, nuts, a smooth cap (no
 * sign on it), and behind the spokes a brake disc with its caliper (that one does not turn: MAT.caliper).
 */
export function wheel(k, L, at) {
  const { level, lathe, block, plate, upTo, n } = k, W = 'wheel', P = on(at, { turn: Math.PI / 2 }), dish = (u, v) => 0.021 * Math.min(1, Math.hypot(u, v) / 0.22) ** 1.6, S = (u, v, w = 0) => P(u, v, w + 0.074 + dish(u, v));
  lathe(W, P, level < 2 ? [[0.2385, 0.09], [0.2385, 0.111], [0.2345, 0.1165], [0.2285, 0.1165], [0.2235, 0.111], [0.2205, 0.1]] : [[0.2385, 0.095], [0.2345, 0.1165], [0.2205, 0.1]], L.alloy, { n: 52 });
  lathe(W, P, level < 2 ? [[0.2205, 0.1], [0.2105, 0.072], [0.2055, 0.02], [0.206, -0.1]] : [[0.2205, 0.1], [0.206, -0.06]], L.pocket, { n: 50 });
  const star = (grow = 0) => { const out = []; for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * 2 * Math.PI / 5, c = Math.cos(a), s = Math.sin(a), put = (r, b) => out.push([c * r - s * b, s * r + c * b]), arc = (t) => { const g = t * 0.225, r = 0.2215; put(Math.cos(g) * r, Math.sin(g) * r); };
    const side = level < 1 ? [[0.086, 0.0345], [0.13, 0.0318], [0.17, 0.0322], [0.197, 0.037], [0.211, 0.0435]] : level < 2 ? [[0.086, 0.0345], [0.17, 0.0322]] : [[0.086, 0.0338]];
    for (const [r, b] of side) put(r, -b - grow); for (const t of level < 1 ? [-1, -0.4, 0.4, 1] : [-1, 1]) arc(t); for (const [r, b] of [...side].reverse()) put(r, b + grow);
    const g = a + Math.PI / 5, q = 0.0735 + grow; out.push([Math.cos(g) * q, Math.sin(g) * q]); } return out; };
  // (The dark sides of the spokes. On Low only these: what lies under the metal is not seen.)
  if (level < 2) plate(W, (u, v, w) => S(u, v, w - 0.034), star(), L.pocket, { d: 0.036, b: 0.001, n: 1 });
  else { const o = star(), mid = P(0, 0, 0); o.forEach((p, i) => { const q = o[(i + 1) % o.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, m = P((q[1] - p[1]) / l, (p[0] - q[0]) / l, 0).map((x, j) => x - mid[j]); k.quad(W, S(...p, -0.034), S(...q, -0.034), S(...q, 0.001), S(...p, 0.001), m, m, m, m, L.pocket); }); }
  plate(W, S, star(-0.0006), L.alloy, { d: 0.0075, b: 0.003, n: 2 });
  // A dark groove down each spoke. (On Low the spokes run straight from the hub to the edge: over the dish, and the grooves with them.)
  const flat = (u, v) => { const [a, b] = [dish(0.0924, 0), dish(0.2215, 0)]; return 0.0012 + a + (b - a) * (u - 0.086) / 0.13 - dish(u, v); };
  upTo(2, () => { for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * 2 * Math.PI / 5, c = Math.cos(a), s = Math.sin(a), G = (u, v, w = 0) => S(c * u - s * v, s * u + c * v, w + 0.0071 + (level > 1 ? flat(u, v) : 0)); plate(W, G, corners([[0.094, -0.0075], [0.194, -0.0165], [0.194, 0.0165], [0.094, 0.0075]], level < 2 ? 0.006 : 0, n(4)), L.pocket, { d: 0.0009, b: 0.0006, n: 1, sides: false }); } });
  lathe(W, P, level < 2 ? [[0.034, 0.078], [0.034, 0.0905], [0.0315, 0.0935], [0.0285, 0.0935], [0.027, 0.0925], [0.018, 0.0955], [0, 0.097]] : [[0.034, 0.078], [0.031, 0.0935], [0, 0.097]], L.alloy, { n: level === 1 ? 25 : 28 });
  upTo(1, () => {
    for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + i * 2 * Math.PI / 5, N = (u, v, w = 0) => S(Math.cos(a) * 0.0615 + u, Math.sin(a) * 0.0615 + v, w + 0.0075); upTo(0, () => lathe(W, N, [[0.0135, 0], [0.0132, 0.0012], [0.0098, 0.0014]], L.pocket, { n: 16 })); k.lathe(W, N, [[0.0098, 0], [0.0098, 0.013], [0.0075, 0.0165], [0, 0.0175]], MAT.disc, { n: level ? 13 : 6 }); }
    const D = (u, v, w = 0) => P(u, v, w - 0.012); lathe(W, D, [[0.157, -0.014], [0.157, 0.006], [0.155, 0.008], [0.093, 0.008], [0.088, 0.014], [0.086, 0.036], [0.08, 0.041], [0.03, 0.043]], (i) => (i < 3 ? MAT.disc : L.pocket), { n: level ? 32 : 40 });
    block(W, (u, v, w = 0) => D(u - 0.137, v + 0.045, w + 0.012), 0.062, 0.13, 0.055, 0.012, MAT.caliper, { nv: 2, warp: ([u, v, w]) => [u + 1.9 * v * v, v, w] });
  });
  if (level > 1) lathe(W, P, [[0.21, 0.0], [0.05, 0.01]], L.hole, { n: 24 });
}
