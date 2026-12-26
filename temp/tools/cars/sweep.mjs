// Tries values for LEAN (lookRound.ts) and BANGS (engine.ts) of one car in the page; the tests themselves run in the cloud.
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
const id = process.argv[2] ?? 'alto', port = process.env.BASE ?? 'http://127.0.0.1:5173';
const opened = (file, name, out) => writeFileSync(out, readFileSync(file, 'utf8').replace(`const ${name}:`, `export const ${name}:`).replace(/from '\.\.\//g, "from '/src/").replace(/from '\.\//g, `from '/src/${file.split('/')[1]}/`));
opened('src/render/lookRound.ts', 'LEAN', 'temp/tools/out/lookRoundOpen.ts'); opened('src/sound/engine.ts', 'BANGS', 'temp/tools/out/engineOpen.ts');
writeFileSync('temp/tools/out/sweepPage.ts', `
import * as THREE from 'three';
import { NECK_J } from '/src/game/body'; import { buildAvatarGeometries, seated, seatEye, seatHip, seatSize } from '/src/render/avatar'; import { cabinOf } from '/src/render/cabinKit'; import { INSIDES } from '/src/render/cars'; import { loadCar } from '/src/render/playerModels';
import { LEAN, newPosture, posture, turnLimit } from '/temp/tools/out/lookRoundOpen.ts'; import { BANGS, crack } from '/temp/tools/out/engineOpen.ts'; import { filter, loudness } from '/src/sound/synth'; import { RATE } from '/src/sound/tape';
const shapes = buildAvatarGeometries(), UP = new THREE.Vector3(0, 1, 0), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ray = new THREE.Raycaster();
export async function lean(car, list) {
  await loadCar(car, 0); await loadCar(car, 2); const meshes = [0, 2].map((l) => { const c = cabinOf(car, l); return [new THREE.Mesh(c.fixed, new THREE.MeshBasicMaterial()), new THREE.Mesh(c.frame, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))].filter((m) => m.geometry.getAttribute('position').count > 0); });
  const eyeAt = (seat, yaw) => { const p = posture(car, seat, yaw, newPosture()), o = new THREE.Vector3(); seatEye(car, seat, o); o.x += p.x; o.y += INSIDES[car].raise; o.z += 0.04 + p.z; return o; };
  const face = (seat, yaw) => { const p = posture(car, seat, yaw, newPosture()), hip = seatHip(car, seat), size = seatSize(car, seat), out = []; for (const x of [-0.055, -0.02, 0.02, 0.055]) for (const y of [0.07, 0.11, 0.15, 0.19]) out.push(new THREE.Vector3(x, y, 0.115).applyAxisAngle(UP, p.head).add(new THREE.Vector3(...NECK_J)).multiplyScalar(size).add(new THREE.Vector3(hip[0] + p.neckX, hip[1], hip[2] + p.neckZ))); return out; };
  const turnTo = (seat, way, at) => { let best = { yaw: 0, off: 9 }; for (let y = 0; y <= turnLimit(car, seat, way); y += 0.02) { const e = eyeAt(seat, way * y), off = Math.abs(wrap(Math.atan2(at.x - e.x, at.z - e.z) - way * y)); if (off < best.off) best = { yaw: way * y, off }; } return best; };
  const near = (at) => { let best = 0.2; for (const m of meshes[0]) { const p = m.geometry.getAttribute('position').array, ix = m.geometry.index?.array, n = ix ? ix.length : p.length / 3, t = new THREE.Triangle(), q = new THREE.Vector3(); for (let i = 0; i < n; i += 3) { const [u, v, w] = [0, 1, 2].map((k) => (ix ? ix[i + k] : i + k) * 3); if (Math.abs(p[u + 2] - at.z) > 0.6 || Math.abs(p[u] - at.x) > 0.6) continue; t.a.fromArray(p, u); t.b.fromArray(p, v); t.c.fromArray(p, w); best = Math.min(best, t.closestPointToPoint(at, q).distanceTo(at)); } } return best; };
  const rows = [];
  for (const v of list) { LEAN[car] = v; const say = []; let worst = 1, gap = '';
    for (const from of [0, 1, 2, 3]) for (const to of [0, 1, 2, 3]) if (to !== from) for (const way of [1, -1]) {
      const behind = from < 2 && to === from + 2, ahead = from > 1 && to < 2, eye = eyeAt(from, 0), theirs = ahead ? [1, -1].map((w) => turnTo(to, w, eye)).sort((a, b) => a.off - b.off)[0].yaw : 0, f = face(to, theirs), mid = f.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(f.length); const f2 = face(to, theirs), t = turnTo(from, way, mid);
      if (t.off > 0.45 && !behind) continue; const e = eyeAt(from, t.yaw), limit = behind ? 0.85 : ahead ? 0.5 : 0.7; if (t.off > 0.3) gap += ' ' + from + to + (way > 0 ? 'l' : 'r') + ' off ' + Math.round(t.off * 57.3);
      for (const ms of meshes) { let n = 0; for (const p of f2) { const d = p.clone().sub(e), far = d.length(); ray.set(e, d.divideScalar(far)); ray.near = 0.03; ray.far = far - 0.01; if (!ray.intersectObjects(ms, false).length) n++; } const s = n / f2.length; if (s < limit) gap += ' ' + from + to + (way > 0 ? 'l' : 'r') + ' ' + Math.round(s * 100) + ' %'; worst = Math.min(worst, s - limit); } }
    let room = 9; for (const seat of [0, 2]) for (const way of [1, -1]) for (let y = 0; y <= turnLimit(car, seat, way); y += 0.15) room = Math.min(room, near(eyeAt(seat, way * y)));
    // The head others see is where the eyes look from; two who both look round do not put their heads together, nor does the eye go into the neighbour.
    let eyes = 0; for (const seat of [0, 1]) for (let yaw = -3.1; yaw <= 3.1; yaw += 0.1) if (Math.abs(yaw) > 2.7) { const p = posture(car, seat, yaw, newPosture()), hip = seatHip(car, seat), k = seatSize(car, seat), m = new THREE.Matrix4().makeRotationY(p.head).setPosition(...NECK_J).premultiply(new THREE.Matrix4().makeScale(k, k, k).setPosition(hip[0] + p.neckX, hip[1], hip[2] + p.neckZ)); const e = new THREE.Vector3(0, 0.14, 0.1).applyMatrix4(m); eyes = Math.max(eyes, e.distanceTo(eyeAt(seat, yaw).setY(e.y))); }
    if (eyes >= 0.1) gap += ' eyes beside the drawn head ' + Math.round(eyes * 1000) + ' mm (under 100)';
    let heads = 9; for (const a of [-3.5, -2.4, Math.PI, 2.4]) for (const b of [-Math.PI, -2.4, 3.5, 2.4]) { const at = [0, 1].map((seat) => { const p = posture(car, seat, seat ? b : a, newPosture()), h = seatHip(car, seat); return new THREE.Vector3(0, 0.12, 0.02).applyAxisAngle(UP, p.head).add(new THREE.Vector3(h[0] + p.neckX, 0, h[2] + p.neckZ)); }); heads = Math.min(heads, at[0].distanceTo(at[1])); }
    if (heads <= 0.18) gap += ' heads ' + Math.round(heads * 1000) + ' mm apart (over 180)';
    let mate = 9; if (!gap) for (const seat of [0, 1, 2, 3]) for (const way of [1, -1]) for (let y = 0; y <= turnLimit(car, seat, way); y += 0.2) { const e = eyeAt(seat, way * y); for (const theirs of [0, Math.PI, -Math.PI, way * y, -way * y]) { const n = seat ^ 1, p = posture(car, n, theirs, newPosture()), hip = seatHip(car, n), k = seatSize(car, n), body = seated(car, n, p, new THREE.Matrix4()), head = new THREE.Matrix4().makeRotationY(p.head).setPosition(...NECK_J).premultiply(new THREE.Matrix4().makeScale(k, k, k).setPosition(hip[0] + p.neckX, hip[1], hip[2] + p.neckZ)); for (const [g, m] of [[shapes.full, body], [shapes.head, head]]) { const l = e.clone().applyMatrix4(m.clone().invert()), a = g.getAttribute('position'); for (let i = 0; i < a.count; i++) mate = Math.min(mate, Math.hypot(a.getX(i) - l.x, a.getY(i) - l.y, a.getZ(i) - l.z)); } } }
    if (mate < 0.05) gap += ' neighbour ' + Math.round(mate * 1000) + ' mm (over 50)';
    rows.push(JSON.stringify(v) + (gap ? '  BAD' + gap : '  good') + ', room round the eyes ' + Math.round(room * 1000) + ' mm, eyes beside the head ' + Math.round(eyes * 1000) + ' mm, neighbour ' + Math.round(mate * 1000) + ' mm'); }
  return rows.join('\\n');
}
const note = (x) => { let most = 0; for (let hz = 70; hz < 6000; hz *= 1.15) most = Math.max(most, loudness(filter(x.slice(), 'band', hz, 3.3, 0, false)) ** 2 / loudness(x) ** 2); return most; };
export const cracks = (car, list) => list.map((b) => { BANGS[car] = b; return JSON.stringify(b) + ' ' + [0, 1, 3].map((i) => note(crack(car, i).channels[0].subarray(0, Math.round(0.12 * RATE))).toFixed(3)).join(' '); }).join('\\n');
`);
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true });
try { const p = await (await b.newContext()).newPage(); await p.goto(`${port}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio);
  console.log(await p.evaluate(async ([id, l, c]) => { const S = await import('/temp/tools/out/sweepPage.ts'); return S.cracks(id, c) + '\n' + (await S.lean(id, l)); }, [id, JSON.parse(process.env.LEANS ?? '[]'), JSON.parse(process.env.CRACKS ?? '[]')]));
} finally { await b.close(); }
