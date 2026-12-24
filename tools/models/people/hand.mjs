// The hand of the first person: a left hand round the rim, which runs along y through the origin (its cord about 18 mm thick). x: away from the
// middle of the wheel, -z: toward the driver, where the arm comes from. The fingers go round behind the rim from outside and show their tips
// on its inner side, the thumb lies on the front of it, upward. Colour 0: back and palm, 1: fingers from the knuckles, 2: finger tips.
import { ball, cut, egg, melt, rod } from './sculpt.mjs';

const fingers = [], tips = [], knuckles = [];
for (let i = 0; i < 4; i++) {
  const y = 0.0295 - i * 0.0193, long = [0.95, 1.03, 0.99, 0.86][i], r = [0.0094, 0.0097, 0.0092, 0.0081][i], in2 = [0.001, 0, 0.001, 0.0035][i];
  const k = [0.0325 - in2, y * 1.03, -0.0135], a = [0.0315 - in2, y, 0.0155 * long], b = [0.0085, y * 0.98, 0.0265 * long - in2 * 0.5], c = [-0.0155 * long, y * 0.96, 0.0125];
  fingers.push(melt(0.004, rod(k, a, r * 1.08, r * 1.02), ball(a, r * 1.05))); knuckles.push(ball([k[0] + 0.0012, k[1], k[2]], r * 1.12));
  tips.push(melt(0.003, rod(a, b, r * 1.0, r * 0.96), rod(b, c, r * 0.96, r * 0.86)));
}
const thumb = melt(0.007, rod([0.013, 0.013, -0.042], [0.0025, 0.0385, -0.0245], 0.0142, 0.0118), ball([0.0025, 0.0385, -0.0245], 0.0119)), thumbTip = melt(0.003, rod([0.0025, 0.0385, -0.0245], [-0.0035, 0.064, -0.0205], 0.0108, 0.0092), egg([-0.0035, 0.0635, -0.0215], [0.0088, 0.0118, 0.0082]));
const palm = melt(0.014, egg([0.0275, -0.001, -0.0385], [0.0138, 0.0385, 0.0335]), egg([0.0145, 0.0085, -0.0435], [0.0155, 0.0195, 0.0265], [0.5, 0, 0]), egg([0.0195, -0.021, -0.045], [0.0145, 0.018, 0.0285]), rod([0.0235, -0.006, -0.068], [0.021, -0.01, -0.108], 0.0222, 0.0215));
const sinews = [0.027, 0.0085, -0.01, -0.0275].map((y) => rod([0.0415, y, -0.0155], [0.0385, y * 0.5 - 0.003, -0.05], 0.0034, 0.0016)), back = melt(0.006, melt(0.008, palm, ...knuckles, thumb), ...sinews), all = melt(0.0042, back, ...fingers, ...tips, thumbTip);
const f = cut(all, rod([0, -0.2, 0], [0, 0.2, 0], 0.0106), 0.001), tip = melt(0.002, ...tips, thumbTip), finger = melt(0.002, ...fingers);
const paint = (x, y, z) => { const a = tip(x, y, z), b = finger(x, y, z), c = back(x, y, z); return a < b - 0.0006 && a < c - 0.0006 ? 2 : b < c - 0.0004 ? 1 : 0; };
export default { layers: () => [{ name: 'hand', part: 'arms', f, box: [[-0.035, -0.055, -0.135], [0.06, 0.085, 0.045]], h: 0.0014, tris: [2000, 800, 300], paint }] };
