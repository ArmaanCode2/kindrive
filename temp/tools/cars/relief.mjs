// The relief of the AMG GT's pictures as the graphics card has it (layers 2 and 3), to temp/tools/out/cars/amg-gpu.jpg: BASE=... node temp/tools/cars/relief.mjs
import { pathToFileURL } from 'node:url'; import { writeFileSync } from 'node:fs';
const local = process.env.LOCALAPPDATA, m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try { const p = await (await b.newContext({ viewport: { width: 800, height: 400 } })).newPage(); p.on('console', (e) => { if (/warn|error/.test(e.type())) console.log(e.text().slice(0, 300)); });
  await p.goto(`${process.env.BASE}/temp/tools/cars/studio.html`); await p.waitForFunction(() => window.studio, null, { timeout: 30000 });
  await p.evaluate(() => studio.game('amg', 0));
  const r = await p.evaluate(async () => { const S = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /skins\/index\.ts/.test(n))), { THREE, renderer } = studio, u = S.skinOf('amg'), t = u.kdBumps.value, scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), info = [t.image?.width, t.image?.height, t.image?.depth, t.format, THREE.RGFormat, t.constructor.name];
    const mat = new THREE.ShaderMaterial({ uniforms: { t: { value: t }, l: { value: 2 } }, vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = vec4( position, 1.0 ); }', fragmentShader: 'uniform mediump sampler2DArray t; uniform float l; varying vec2 q; void main(){ vec2 at = vec2( fract( q.x * 2.0 ), 1.0 - q.y ); vec4 c = texture( t, vec3( at, l + step( 0.5, q.x ) ) ); gl_FragColor = vec4( c.rg, 0.5, 1.0 ); }' });
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)); renderer.setSize(1200, 600, false); renderer.render(scene, cam); return [JSON.stringify(info), renderer.domElement.toDataURL('image/jpeg', 0.9)]; });
  console.log(r[0]); writeFileSync('temp/tools/out/cars/amg-gpu.jpg', Buffer.from(r[1].split(',')[1], 'base64'));
} catch (e) { console.log('ERROR', String(e).slice(0, 500)); } finally { await b.close(); }
