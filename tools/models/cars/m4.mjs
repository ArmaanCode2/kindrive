// What is special about the M4 when it is made from its model (bakeCar.mjs, sheets.mjs): dark red over carbon, red leather, a wing.
import { MAT } from '../materials.mjs';
import { look, numbers } from '../exact.mjs';
import { around, next, seen, simpler, smooth } from '../refine.mjs';
import { layout, placeOn } from '../sheets.mjs';
import { levels, plainWheel, SKY } from './m4Levels.mjs';

const G = 'bBMW_M4CompetitionG82TNR0_2021', W = [1, 1, 1];
const one = (file, w, h = w, more = {}) => ({ file, size: [w, h], ...more });
const pictures = {
  cells: {
    lamp: one('EXT_HL_BLUE_METAL_AO_baseColor.png', 1024), metal: one('EXT_HL_METAL_AO_baseColor.png', 512), tyre: one('EXT_tyre.001_baseColor.png', 1024, 1024, { bumps: 'EXT_tyre.001_normal.png', emboss: 2.2 }),
    engine: one(`${G}EngineA_Material1_baseColor.png`, 512, 512, { bumps: `${G}EngineA_Material1_normal.png` }), leather: { bumps: `${G}InteriorA_Material1_normal.png`, size: [1024, 1024] },
    grille: { bumps: `${G}GrilleNoAlpha9A_Material1_normal.png`, size: [512, 512] }, titanium: one('EXT_EXHAUST_TITANIUM_baseColor.png', 512), mesh: one('EXT_CARBON_baseColor.png', 512),
    disc: one('Brake_Disk.001_baseColor.png', 512, 512, { bumps: 'Brake_Disk.001_normal.png' }), cap: one('apex_rim.001_baseColor.png', 256), maker: one('brake_decals.001_baseColor.png', 512, 128),
    badge: one('RIM_BMW_BADGE_NM_baseColor.png', 512, 512, { bumps: 'RIM_BMW_BADGE_NM_normal.png' }), sign: one(`${G}BadgeA_Material1_baseColor.png`, 256, 256, { bumps: `${G}BadgeA_Material1_normal.png` }), word: one('EXT_BMW_REAR_NM_baseColor.png', 256, 64), lens: one('Material_96_baseColor.png', 256),
  },
  weaves: { carbon: { file: 'Carbonblack_normal.png' }, twill: { file: `${G}Carbon1_Material1_normal.png` }, rim: { file: 'EXT_RIM.001_normal.png' } },
};
/** The fields of that card the car uses, as the screen shows them (0..255). */
const FIELDS = [0, 10, 23, 33, 38, 46, 56, 128], light = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const field = (rgb) => L[`f${FIELDS.reduce((a, b) => (Math.abs(b - rgb[0] * 255) < Math.abs(a - rgb[0] * 255) ? b : a))}`];
const looks = {
  paint: look([0.037, 0.0003, 0.0013], 1, 0.29, 1, { weave: ['carbon', 262, 0.45], paint: true }), carbon: look([0.017, 0.017, 0.017], 1, 0.26, 1, { weave: ['carbon', 124, 0.6] }),
  gloss: look([0.002, 0.002, 0.002], 0, 0.05, 1), black: look([0.003, 0.003, 0.003], 0, 0.8, 0.1), dark: look([0.009, 0.009, 0.009], 0.6, 0.9, 0), chrome: look([0.41, 0.41, 0.41], 1, 0.08, 0.3),
  titanium: look(W, 0.8, 0.25, 0.3, { picture: 'titanium' }), mesh: look(W, 0, 0.1, 0.9, { picture: 'mesh' }), engine: look(W, 0.5, 0.35, 0.3, { picture: 'engine' }),
  badge: look(W, 0.7, 0.2, 0.5, { picture: 'badge' }), sign: look([0.028, 0, 0], 0.5, 0.25, 0.8, { picture: 'sign', over: true }), word: look([0.01, 0.01, 0.01], 0, 0.1, 0.8, { picture: 'word', over: true }),
  signRed: look([1, 0, 0.003], 0.5, 0.45, 0.3), signLight: look([0, 0.196, 1], 0.5, 0.45, 0.3), signDark: look([0.01, 0, 0.8], 0.5, 0.45, 0.3),
  lampBlue: look([0.142, 0.142, 0.142], 0.3, 0.11, 0.9, { picture: 'lamp' }), lampBlack: look([0.06, 0.06, 0.06], 0.2, 0.1, 0.9, { picture: 'lamp' }), lampMetal: look(W, 0.6, 0.1, 0.8, { picture: 'metal' }), house: look([0.019, 0.019, 0.019], 0.2, 0.12, 0.9),
  day: look([1, 0.001, 0], 0, 0.1, 0.8, { lamp: [0, 0.9] }), dayDim: look([1, 0, 0.001], 0, 0.1, 0.8, { lamp: [0, 0.35] }), bulb: look([0.004, 0.004, 0.004], 0, 0.03, 1, { lamp: [0.03, 0] }), lens: look(W, 0.2, 0.05, 1, { picture: 'lens' }),
  // (Behind the smoked cover: the bent line of light is red, the field it stands in is grey.)
  tail: look([0.8, 0, 0.001], 0, 0.1, 0.9, { lamp: [0, 0.9] }), tailIn: look([0.13, 0.13, 0.13], 0, 0.1, 0.9), ribs: look([0.045, 0.045, 0.045], 0, 0.15, 0.5), clear: look([0.1, 0.1, 0.1], 0.2, 0.1, 0.9), plate: look([0.005, 0.005, 0.005], 0.3, 0.24, 0.45),
  slats: look([0.004, 0.004, 0.004], 0.5, 0.52, 0.4), grille: look([0.003, 0.003, 0.003], 0.5, 0.6, 0.1, { picture: 'grille' }), red: look([0.182, 0.001, 0], 0.4, 0.61, 0.4), redGlass: look([0.391, 0, 0.001], 0.3, 0.6, 0.6, { lamp: [0, 0.3] }),
  rim: look([0.05, 0.053, 0.06], 1, 0.12, 0.8, { weave: ['rim', 132, 0.3] }), disc: look(W, 0, 0.29, 0.6, { picture: 'disc' }), cap: look(W, 0, 0.1, 1, { picture: 'cap' }), tyre: look(W, 0, 0.5, 0.12, { picture: 'tyre' }),
  caliper: look([0.004, 0.004, 0.004], 0.37, 0.1, 0.9, { still: true }), maker: look([0.004, 0.004, 0.004], 0.2, 0.2, 0.7, { picture: 'maker', over: true, still: true }),
  leather: look([0.036, 0.0035, 0.0042], 0.5, 0.44, 0.1, { picture: 'leather' }), lining: look([0.024, 0.0023, 0.0028], 0.5, 0.5, 0.06, { picture: 'leather' }), twill: look([0.007, 0.007, 0.007], 0.5, 0.12, 1, { weave: ['twill', 1, 0.6] }), trim: look([0.012, 0.012, 0.012], 0.5, 0.25, 0.5, { weave: ['twill', 1, 0.6] }), belt: look([0.004, 0.004, 0.004], 0.3, 0.52, 0.2),
  under: look([0.006, 0.006, 0.006], 0, 0.9, 0), mirror: look([0.002, 0.002, 0.002], 0.6, 0.1, 0.9),
  seam: look([0.009, 0, 0.0004], 0.6, 0.7, 0.05, { paint: true }),
  // On Low, where nothing has relief: carbon that is quite smooth shows the blue sky as chrome does. The weave spreads it; here a duller coat has to.
  paintLow: look([0.045, 0.0005, 0.0011], 1, 0.36, 0.55, { paint: true }), carbonLow: look([0.02, 0.02, 0.02], 1, 0.42, 0.5), rimLow: look([0.052, 0.055, 0.061], 1, 0.3, 0.5), redFar: look([0.03, 0.002, 0.003], 0.3, 0.6, 0.1), rimFar: look([0.03, 0.032, 0.035], 1, 0.4, 0.3), tyreFar: look([0.006, 0.006, 0.006], 0, 0.6, 0.05),
  // One material of the file takes its colours from a card of plain fields: each is a material here. Darkest first.
  ...Object.fromEntries(FIELDS.map((v) => [`f${v}`, look([light(v), light(v), light(v)], 0.69, 0.12, v > 100 ? 0.3 : 0.6)])),
};
const L = numbers(looks);
// (Measured on its tyre, temp/tools/cars/wheelmiddle.mjs: half a centimetre off, and it would wobble as it rolls. The model's four are not equally big; the game takes the front left one for all.)
const WHEEL = { at: [0.8656, 0.3353, 1.4915], radius: 0.3323, width: 0.2743, side: 1 }, REAR = [0.8594, 0.3349, -1.2965];
const nearWheel = (c) => Math.abs(c[0] - WHEEL.at[0]) < 0.17 && Math.hypot(c[1] - WHEEL.at[1], c[2] - WHEEL.at[2]) < 0.36;
const RIM_AT = [0.3671, 0.8436, 0.3351];
/** Turns with the steering wheel: small pieces round its middle, before the dash. */
const turns = (b) => b.lo[0] > 0.17 && b.hi[0] < 0.57 && b.lo[1] > 0.65 && b.hi[1] < 1.04 && b.lo[2] > 0.25 && b.hi[2] < 0.435;
/** What of the plain black and silver parts is seen from outside: door frames with the mirrors, boot, wipers and gutter, the fin on the roof, all under the bonnet. */
const outer = (b) => Math.max(b.hi[0], -b.lo[0]) > 0.87 || b.hi[2] < -1.13 || b.lo[2] > 0.76 || (b.lo[1] > 1.19 && b.hi[2] < -0.8) || (b.lo[0] * b.hi[0] > 0 && b.lo[1] > 0.86 && b.hi[1] > 1.2);

function sort({ m, o, c, n, box, rgb }) {
  const name = m.replace(G, 'G_'), inside = Math.abs(c[0]) < 0.84 && c[1] > 0.3 && c[2] > -1.75 && c[2] < 0.95, lining = c[1] > 1 && (box.hi[2] - box.lo[2] > 2 || box.lo[1] > 1.08);
  const cabin = (look) => [turns(box) ? 'steering' : lining ? 'shell' : 'cabin', look];
  switch (name) {
    case 'G_PaintTNR_Material_004': return ['body', L.paint];
    case 'Carbonblack': return ['body', L.carbon];
    case 'EXT_EXHAUST_TITANIUM': return ['body', L.titanium];
    case 'EXT_CARBON': return ['body', L.mesh];
    case 'EXT_PLASTIC_GLOSS': case 'EXT_GLOSSY_PL_AO': case 'EXT_PL_AO': return ['body', L.gloss];
    case 'EXT_CHROME_AO': return ['body', L.chrome];
    case 'RIM_BMW_BADGE_NM': return ['body', L.badge];
    case 'INT_ENGINE_BMW_LOGO_RED_AO': return ['body', L.signRed];
    case 'INT_ENGINE_BMW_LOGO_LIGHTBLUE_AO': return ['body', L.signLight];
    case 'INT_ENGINE_BMW_LOGO_DARKBLUE_AO': return ['body', L.signDark];
    case 'EXT_TL_PL_AO': case 'EXT_BLACK': case 'EXT_BLACK_DETAILED_AO': case 'ext_pl_gloss': return ['body', L.black];
    case 'EXT_TL_EMISSIVE_AO': return ['body', L.tail];
    case 'EXT_tl_emissives2': return ['body', L.tailIn];
    case 'Material_72': return ['body', L.ribs]; // (glass ribs before the grey field)
    case 'EXT_BMW_REAR_NM': return ['body', L.word];
    case 'Material_75': return ['body', L.clear];
    case 'EXT_HL_BLUE_METAL_AO': return ['body', L.lampBlue];
    case 'EXT_HL_PLASTIC_AO': return ['body', L.lampBlack];
    case 'EXT_HL_DRL_GLASS_LESS_TRANSPARENT': return ['body', L.dayDim];
    case 'EXT_HL_DRL_FRONT_NM': return ['body', L.day];
    case 'EXT_HL_BULB_GLASS': return ['body', L.bulb];
    case 'EXT_HL_METAL_AO': return ['body', L.lampMetal];
    case 'Lightfr': case 'Material.004': return ['body', L.house];
    case 'Material_96': return ['body', L.lens];
    // (The plate itself is the game's, with the name of whoever drives: here only its holder.)
    case 'Wheel_Paint_Red_61': case 'Wheel_Paint_Red_62': return ['body', L.plate];
    case 'ext_red': return ['body', L.red];
    case 'wmit_red': return ['body', L.redGlass];
    case 'dark': case 'G_Base_Material1': return ['body', L.dark];
    case 'G_GrilleNoAlpha9A_Material1': return c[2] < 0.9 ? cabin(L.grille) : ['body', L.grille];
    case 'G_GrilleNoAlpha5A_Material1': return ['cabin', L.belt];
    case 'G_GrilleNoAlpha6A_Material1': case 'G_GrilleNoAlpha7A_Material1': case 'G_GrilleNoAlpha8A_Material1': return c[2] > 0.95 ? ['body', L.slats] : cabin(L.slats);
    // (What shows in the gap between bonnet and wings is dark, not bright metal: the gap is a hand's breadth deep, and the game has no such shadow in it.)
    case 'G_EngineA_Material1': if (Math.abs(c[0]) > 0.58 && c[1] > 0.66 && c[2] > 0.85 && c[2] < 2) return ['body', L.dark];
      return inside ? cabin(L.engine) : ['body', L.engine];
    // (Two clips right under the skin of the bonnet came through it.)
    case 'G_Coloured_Material_004': if (Math.min(Math.abs(box.lo[0]), Math.abs(box.hi[0])) > 0.69 && box.lo[1] > 0.84 && box.lo[2] > 1 && box.hi[2] < 1.06) return null;
      return /Object_(28|53|64)_/.test(o) && (/Object_(28|64)_/.test(o) || outer(box)) ? ['body', field(rgb)] : cabin(field(rgb));
    case 'G_Carbon1_Material1': return c[2] > 0.95 ? ['body', L.twill] : cabin(L.trim); // (inside with less lacquer: the whole sky lies in it there, and it was blue)
    case 'G_InteriorA_Material1': return cabin(lining ? L.lining : L.leather);
    case 'phong2': return ['cabin', MAT.screen];
    case 'G_BadgeA_Material1': return inside ? cabin(L.sign) : ['body', L.sign];
    // (One smoked cover for each lamp: the file has three behind each other, and the game's glass is as dark as they are together.)
    case 'EXT_TL_GLASS': return ['glass', MAT.glass];
    case 'glasswindshiled': return box.lo[0] < -0.5 && box.hi[0] > 0.5 && box.lo[2] > 0 ? (n[1] + n[2] > 0 ? ['glass', MAT.screen] : null) : ['glass', MAT.glass];
    case 'glass': return ['glass', MAT.glass];
    case 'EXT_RIM.001': return nearWheel(c) ? ['wheel', L.rim] : null;
    case 'EXT_tyre.001': return nearWheel(c) ? ['wheel', L.tyre] : null;
    case 'Brake_Disk.001': return nearWheel(c) ? ['wheel', L.disc] : null;
    case 'apex_rim.001': return nearWheel(c) ? ['wheel', L.cap] : null;
    case 'brake_calipers.001': return nearWheel(c) ? ['wheel', L.caliper] : null;
    case 'brake_decals.001': return nearWheel(c) ? ['wheel', L.maker] : null;
    default: return null;
  }
}

/** Where the heads of those in front may be, looking ahead and round; and of those in the back. */
const EYES = [[0.366, 1.08, -0.08], [0.366, 1.1, -0.04], [0.33, 1.07, -0.05], [0.41, 1.09, -0.1], [0.366, 1.05, -0.12], [-0.366, 1.08, -0.16], [-0.33, 1.06, -0.12], [0.16, 1.08, -0.2], [0.14, 1.06, -0.34]];
const BACK = [[0.27, 1.07, -0.88], [-0.27, 1.07, -0.88], [0.2, 1.05, -0.7], [-0.2, 1.05, -0.7]];
/**
 * The narrow edges of the painted panels, where one ends beside another: a few millimetres wide and bent away from the panel. Under a sharp lacquer they catch the sky as a dotted line of light;
 * a gap between panels is a dark hairline. So they get a dull dark red. A strip that goes on smoothly in its neighbour is no edge, but a part of the panel.
 */
function seams(list) {
  const key = (p) => p.map((x) => Math.round(x * 5000)).join(), cross = (a, b, c) => { const e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]); return [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; };
  const paint = list.filter((t) => t.mat === L.paint).map((t) => { const n = cross(...t.v), area = Math.hypot(...n) || 1e-12, long = [0, 1, 2].map((k) => Math.hypot(...t.v[k].map((x, j) => x - t.v[(k + 1) % 3][j]))); return { t, n: n.map((x) => x / area), high: area / Math.max(...long), long, k: t.v.map(key) }; }), at = new Map();
  for (const q of paint) for (let k = 0; k < 3; k++) { const a = q.k[k], b = q.k[(k + 1) % 3], e = a < b ? `${a}|${b}` : `${b}|${a}`; let l = at.get(e); if (!l) at.set(e, (l = [])); l.push(q); }
  // (A rounded edge is a chain of such strips: along it to the first real panels on both sides.)
  const beside = (q) => { const out = []; for (let k = 0; k < 3; k++) { if (q.long[k] < q.high * 1.5) continue; const a = q.k[k], b = q.k[(k + 1) % 3]; for (const o of at.get(a < b ? `${a}|${b}` : `${b}|${a}`)) if (o !== q) out.push(o); } return out; };
  let n = 0;
  for (const q of paint) {
    if (q.high > 0.0045) continue; const been = new Set([q]); let open = [q], bent = false, smooth = false;
    for (let far = 0; far < 10 && open.length && !smooth; far++) { const next = []; for (const s of open) for (const o of beside(s)) { if (been.has(o)) continue; been.add(o); if (o.high <= 0.0045) next.push(o); else if (q.n[0] * o.n[0] + q.n[1] * o.n[1] + q.n[2] * o.n[2] < 0.8) bent = true; else smooth = true; } open = next; }
    if (bent && !smooth) { q.t.mat = L.seam; n++; }
  }
  return n;
}
/** What of the body is a door mirror. */
const isMirror = (t) => { const c = [0, 1, 2].map((k) => (t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3); return t.mat !== L.paint && Math.abs(c[0]) > 0.764 && c[1] > 0.872 && c[1] < 1.05 && c[2] > 0.4 && c[2] < 0.71; };
/** Leaves out what nobody sees: from outside past everything, from the seats, or only from below (that becomes plain dark). */
function hidden(bins) {
  // (What lies right under the skin of the bonnet: a little deeper, or it comes through where the skin gets simpler.)
  for (const t of bins.body) if ((t.mat === L.dark || t.mat === L.engine || t.mat >= L.f0) && t.v.every(([x, y, z]) => Math.abs(x) < 0.82 && y > 0.655 && z > 0.86 && z < 2.07) && !(t.v[0][1] > 0.86 && t.v[0][2] < 0.95)) t.v = t.v.map(([x, y, z]) => [x, y - 0.016, z]);
  const discs = [], said = {}; for (const [x, y, z] of [WHEEL.at, REAR]) for (const s of [1, -1]) for (const w of [x - 0.11, x + 0.1]) for (let i = 0; i < 20; i++) { const p = (k) => [s * w, y + 0.33 * Math.sin((k * Math.PI) / 10), z + 0.33 * Math.cos((k * Math.PI) / 10)]; discs.push({ v: [[s * w, y, z], p(i), p(i + 1)] }); }
  const inside = [...bins.cabin, ...bins.shell, ...bins.steering], top = seen(bins.body, [...inside, ...discs], around(90, -0.12), []), below = seen(bins.body, [...inside, ...discs], around(30, -1).filter((d) => d[1] < -0.12), []);
  const body = bins.body.filter((_, i) => top[i]), whole = bins.body, near = seen(bins.body, inside, [], EYES, 0.002); next(bins.body, top);
  // What the driver sees of the body from inside, too: the frames of the windows (the game draws only what is ahead of the windscreen and the mirrors: playerModels.ts, hood).
  const frames = bins.body.filter((t, i) => near[i] && t.v.every((p) => Math.abs(p[0]) < 0.98 && p[2] < 0.9 && p[2] > -1.2 && p[1] > 0.82) && !(Math.abs(t.v[0][0]) > 0.76 && t.v[0][2] > 0.35));
  for (const part of ['cabin', 'shell', 'steering']) {
    const rest = [...body, ...(part === 'cabin' ? [...bins.shell, ...bins.steering] : part === 'shell' ? bins.cabin : [])], from = part === 'steering' ? around(70, -0.7).filter((d) => d[2] < 0.35) : around(16, 0);
    const ok = seen(bins[part], part === 'steering' ? [] : rest, from, part === 'steering' ? [] : [...EYES, ...BACK], 0.003); next(bins[part], ok); said[part] = [bins[part].length]; bins[part] = bins[part].filter((_, i) => ok[i]); said[part].push(bins[part].length);
  }
  // (Some sheets of the file look outwards, and the game draws a sheet only from its front.)
  for (const t of bins.cabin) if (t.mat >= L.f0) { const c = [0, 1, 2].map((k) => (t.v[0][k] + t.v[1][k] + t.v[2][k]) / 3), n = [0, 1, 2].map((k) => t.n[0][k] + t.n[1][k] + t.n[2][k]); if ([...EYES, ...BACK].every((e) => (e[0] - c[0]) * n[0] + (e[1] - c[1]) * n[1] + (e[2] - c[2]) * n[2] < 0)) { t.v = [...t.v].reverse(); t.n = [...t.n].reverse().map((q) => q.map((x) => -x)); if (t.s) t.s = [...t.s].reverse(); } }
  for (const t of frames) bins[t.v[0][1] > 1 ? 'shell' : 'cabin'].push({ ...t });
  // And the door mirrors: the world is drawn from half a metre on, and they stand nearer (playerModels.ts, MIRRORS).
  const mirrors = whole.filter((t, i) => near[i] && isMirror(t)); for (const t of mirrors) bins.cabin.push({ ...t });
  const up = bins.body.filter((_, i) => top[i]), under = bins.body.filter((_, i) => !top[i] && below[i]);
  said.body = [bins.body.length, up.length, under.length]; bins.body = [...up, ...simpler(under.map(({ v, n }) => ({ v, n, mat: L.under })), 0.12, 0.02)];
  // A wheel: from its outer side, and the tyre and the barrel of the rim from behind.
  const w = seen(bins.wheel, [], around(150, -1).map(([x, y, z]) => [y, x, z]).filter((d) => d[0] > -0.25), []); said.wheel = [bins.wheel.length]; bins.wheel = bins.wheel.filter((_, i) => w[i]); said.wheel.push(bins.wheel.length, 'frames', frames.length, 'mirrors', mirrors.length);
  console.log('seen', JSON.stringify(said)); const by = {}; for (const [k, l] of Object.entries(bins)) for (const t of l) { const at = `${k} ${Object.keys(looks)[t.mat - 32] ?? t.mat}`; by[at] = (by[at] ?? 0) + 1; } console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k} ${x}`).join(', '));
}

// ---- levels of detail (m4Levels.mjs).
let bins = null;
const of = (part) => () => bins[part], group = (name, mats, counts, more = {}) => ({ name, mats, counts, ...more }), SHEETS = layout(pictures), own = Object.values(looks);
const SIGNS = [L.badge, L.sign, L.word, L.signRed, L.signLight, L.signDark], isLetter = (t) => (t.mat === L.chrome || t.mat === L.gloss) && t.v.every(([x, y, z]) => (x < -0.32 && x > -0.45 && y > 0.87 && y < 0.92 && z < -2.2) || (Math.abs(x) < 0.055 && ((z < -2.24 && y > 0.84 && y < 0.93) || (z > 2.22 && z < 2.3 && y > 0.62 && y < 0.69)))), CORNER = (counts) => group('corner', null, counts, { where: (t) => t.v.every(([x, y, z]) => Math.abs(x) > 0.55 && y > 0.84 && z > 0.2 && z < 0.9), error: [0.0008, 0.002, 0.004] }), LIGHTS = [L.day, L.dayDim, L.tail, L.tailIn, L.ribs, L.redGlass, L.bulb, L.clear];
const COARSE = {
  drawn: (mat) => { const p = own[mat - L.paint]?.picture; return !p ? [0, 0] : pictures.cells[p].file ? true : placeOn(SHEETS.at[p], 0.5, 0.5); },
  low: { [L.paint]: L.paintLow, [L.seam]: L.paintLow, [L.carbon]: L.carbonLow, [L.rim]: L.rimLow, [L.ribs]: L.house },
  away: { [L.titanium]: L.f128, [L.mesh]: L.f10, [L.engine]: L.f23, [L.badge]: L.f56, [L.sign]: L.f56, [L.word]: L.f56, [L.lampBlue]: L.f33, [L.lampBlack]: L.f10, [L.lampMetal]: L.f56, [L.lens]: L.f33, [L.grille]: L.f10, [L.leather]: L.redFar, [L.lining]: L.redFar, [L.twill]: L.f23, [L.trim]: L.f23, [L.belt]: L.f10 },
};

/** The inside from far away, and through the windows of Low: dull, for in bent metal of so few triangles the sky would glitter like splinters of glass. */
const DULL = { ...COARSE.away, ...Object.fromEntries([L.trim, L.carbon, L.mirror, L.grille, L.slats, L.gloss, L.engine, ...FIELDS.map((v) => L[`f${v}`])].map((m) => [m, L.belt])), [L.carbonLow]: L.belt };

export default {
  licence: '"BMW M4 Widebody Modified", https://sketchfab.com/3d-models/bmw-m4-widebody-modified-4738e45152e144abac79da2a2b9a4c49, by VTDAT23, CC BY 4.0; changed.',
  place: { scale: 1, x: 0, y: -0.0025, z: -0.005 }, pictures, looks, sort, wheel: WHEEL, rim: 0.812,
  // The tyre is the model's; as it looks when it turns quickly: wall, shoulder, tread.
  tyre: [[0.805, 0x101010, 0.3], [0.835, 0x1a1a1a, 0.303], [0.87, 0x161616, 0.299], [0.91, 0x101010, 0.288], [0.96, 0x0d0d0d, 0.264], [0.985, 0x0b0b0b, 0.24], [1, 0x0e0e0e, 0.19], [1, 0x0b0b0b, -0.2], [0.95, 0x0b0b0b, -0.285], [0.78, 0x0b0b0b, -0.286]],
  spokes: [1, 0.99, 1, 0.99, 0.96, 0.52, 0.36, 0.28, 0.22, 0.18, 0.16, 0.56, 1, 0.99],
  lamps: { head: { lo: [0.55, 0.56, 1.75], hi: [0.84, 0.69, 2.1] }, tail: { lo: [0.4, 0.77, -2.21], hi: [0.78, 0.86, -1.9] } },
  steering: { at: RIM_AT, tilt: 0.3805, radius: 0.168 },
  // (Smooth where the file has two normals a few degrees apart at one point: lacquer is a mirror, and shows each as a thin line.)
  extra: ({ bins: b }) => { bins = b; hidden(b); console.log('edges of panels', seams(b.body)); smooth(b.body, 0.9); smooth(b.wheel, 0.95); smooth(b.cabin, 0.92); },
  counts: {
    body: levels(of('body'), [
      group('signs', null, [2000, 800, 720, 60], { where: (t) => SIGNS.includes(t.mat) || isLetter(t), error: [0.001, 0.001, 0.002, 0.03] }), group('lights', LIGHTS, [6500, 2300, 900, 110], { error: [0.002, 0.004, 0.008, 0.05] }),
      // (The thin strip under the headlamps: a few millimetres higher, and it hides half of the light.)
      group('strip', [L.paint], [400, 120, 60, 0], { where: (t) => t.v.every(([x, y, z]) => Math.abs(x) < 0.76 && y > 0.53 && y < 0.5735 && z > 2.045 && z < 2.255), error: [0.0004, 0.001, 0.002] }),
      group('exhaust', [L.titanium], [4600, 1300, 420, 0], { error: [0.0006, 0.0015, 0.004] }),
      // (The skin first: its lacquer is a mirror, and where the normals are a little off its lines of light bend. What lies behind grilles gets the rest.)
      group('paint', [L.paint, L.seam], [15000, 8800, 4500, 1700], { soft: [0.9, 0.9, 0.7], error: [0.002, 0.005, 0.012, 0.2], seams: 1 }),
      group('wing', null, [3200, 1100, 620, 130], { where: (t) => t.v.every(([, y, z]) => y > 0.95 && z < -1.72), error: [0.001, 0.002, 0.004, 0.05] }), group('carbon', [L.carbon, L.twill], [13200, 4300, 1560, 640], { soft: [0.7, 0.6, 0.4], error: [0.003, 0.008, 0.02, 0.2] }),
      // (The frames of the windows: when a corner of one goes, a dark triangle lies over half of the glass. So Low has those of Medium; temp/tools/cars/clearsight.mjs measures it.)
      group('frames', null, [3200, 1170, 1170, 800], { where: (t) => t.v.every(([, y, z]) => y > 0.9 && z > -1.72 && z < 1), error: [0.001, 0.002, 0.002, 0.01] }),
      group('all', null, [22100, 6530, 3140, 460]),
    ], { sky: SKY.body, ...COARSE }),
    glass: [4000, 1800, 600, 150],
    wheel: levels(of('wheel'), [
      group('tyre', [L.tyre], [1900, 1100, 640, 0], { soft: [0.4, 0.2, 0.1], error: [0.001, 0.002, 0.003], own: (k) => (k === 3 ? plainWheel({ tyre: L.tyreFar, rim: L.rimFar, dark: L.f0 }) : null) }),
      group('rim', [L.rim], [8600, 3600, 1050, 0], { soft: [0.4, 0.4, 0.2], error: [0.002, 0.004, 0.006] }), group('cap', [L.cap], [200, 200, 60, 0], { error: [0.001, 0.001, 0.002] }), group('brakes', null, [4200, 800, 260, 0]),
    ], { sky: SKY.wheel, ...COARSE }),
    cabin: levels(of('cabin'), [group('mirrors', null, [1200, 700, 260, 0], { where: isMirror, error: [0.001, 0.002, 0.004] }), group('signs', SIGNS, [400, 200, 60, 0], { error: [0.001, 0.001, 0.002] }), CORNER([2600, 1500, 760, 0]), group('all', null, [55000, 20600, 7000, 1200])], { sky: SKY.cabin, ...COARSE, last: DULL }),
    steering: levels(of('steering'), [group('signs', SIGNS, [500, 300, 150, 0], { error: [0.001, 0.001, 0.002] }), group('hub', null, [600, 420, 320, 0], { where: (t) => t.v.every(([x, y, z]) => Math.hypot(x, y) < 0.36 && z < -0.03), error: [0.002, 0.003, 0.006] }), group('all', null, [9000, 3500, 1100, 110], { error: [0.004, 0.006, 0.01] })], { sky: SKY.steering, ...COARSE }),
    shell: levels(of('shell'), [group('all', null, [10000, 4000, 1900, 200], { error: [0.004, 0.005, 0.006], soft: [0.5, 0.4, 0.2] })], { sky: SKY.plain, ...COARSE, low: { ...COARSE.low, [L.f56]: L.slats, [L.f38]: L.slats } }),
  },
};
