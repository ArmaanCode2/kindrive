// What the soft background of the menu (depthOfField.ts) and light through skin (flesh.ts) cost on the graphics card: one page, each switched off and on in turns, so that both see the same computer.
// BASE=http://127.0.0.1:5173 TIERS=high,mid TURNS=4 SECONDS=2 ONLY=blur node temp/tools/focuscost.mjs: the faster quarter of the game's own timer, ms (the card is not ours alone), then the middle of all turns, and the pictures a second without a limit
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = process.env.BASE ?? 'http://127.0.0.1:5173', turns = Number(process.env.TURNS ?? 4), seconds = Number(process.env.SECONDS ?? 2);
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m, errors = new Set();
const b = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const mid = (l) => [...l].sort((x, y) => x - y)[l.length >> 1] ?? NaN;
try {
  for (const tier of (process.env.TIERS ?? 'high,mid').split(',')) {
    const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); p.setDefaultTimeout(60000); p.on('pageerror', (e) => errors.add(e.message.slice(0, 300)));
    await p.goto(`${base}/?tier=${tier}&sky=clear-day&seed=1&traffic=dense`); await p.waitForFunction(() => window.__game?.mode === 'menu' && !__game.benchmark && __game.picture.field); await p.evaluate(() => __store.update({ driving: { car: 'brz', look: 'jett' } }));
    await p.waitForFunction(() => __game.carView.carId === 'brz' && __game.toMake.length === 0 && __game.picture.focus.z > 0.0124); await p.waitForTimeout(3000);
    await p.evaluate(async () => {
      const g = __game, f = g.picture.field, draw = f.render.bind(f), W = (await import('/src/render/worldShading.ts')).WORLD; g.pacer.shouldRender = () => true; g.governor.sample = () => false; g.focus.weigh = () => {}; window.__off = {};
      // Medium as it was before it had a depth to read: its targets made again without.
      const P = g.picture, make = P.allocate.bind(P); let none = false; P.allocate = () => { const was = P.world; make(); if (none && P.world && P.world !== was && P.field) P.world.depthTexture = null; };
      window.__depth = (off) => { if (off === none) return; none = off; P.release(); P.setSize({ ...P.size }); };
      f.render = (...a) => { if (!__off.blur) draw(...a); }; Object.defineProperty(W.kdFlesh, 'value', { get: () => (__off.skin ? 0 : 1), set() {} });
      window.__measure = (s) => new Promise((done) => { const gpu = [], from = performance.now(); let n = 0, settle = 12; const frame = g.frame; g.frame = function (t) { frame.call(this, t); if (settle-- > 0) return; n++; gpu.push(g.gpuTimer.lastMs); if (performance.now() - from > s * 1000) { g.frame = frame; done([gpu, n / s]); } }; });
    });
    console.log(tier, await p.evaluate(() => { const w = __game.picture.world; return `${w.width}x${w.height}, scale ${__game.governor.scale.toFixed(2)}`; }));
    for (const [where, part, set] of [['menu', 'blur', ''], ['menu, close to the driver', 'skin', 'const r=__game.rig,u=r.update.bind(r);r.__u=u;r.update=(...a)=>{const k=u(...a),c=r.camera,V=c.position.constructor,on=(x,y,z)=>new V(x,y-0.57,z).applyQuaternion(__game.carView.bodyRot).add(__game.carView.bodyPos);c.position.copy(on(1.5,1.2,0.5));c.lookAt(on(0.36,1.05,-0.1));c.fov=24;c.updateProjectionMatrix();c.updateMatrixWorld();return k}'],
      ['a drive, standing in dense traffic', 'nothing', '__game.rig.update=__game.rig.__u;__app.solo()'], ...(tier === 'mid' ? [['a drive, standing', 'depth', '']] : []), ['a drive from the seat', 'skin', '__game.rig.setMode("cockpit")']]) {
      if (process.env.ONLY && process.env.ONLY !== part) continue;
      if (set) { await p.evaluate((js) => { eval(js); }, set); await p.waitForTimeout(4000); }
      const on = [], off = [];
      for (let i = 0; i < turns; i++) for (const [list, is] of i % 2 ? [[on, false], [off, true]] : [[off, true], [on, false]]) { const [gpu, fps] = await p.evaluate(([part, is, s]) => { __off[part] = is; if (part === 'depth') __depth(is); return __measure(s); }, [part, is, seconds]); gpu.sort((x, y) => x - y); list.push([gpu[gpu.length >> 2] ?? NaN, fps]); }
      await p.evaluate((part) => { __off[part] = false; if (part === 'depth') __depth(false); }, part);
      const say = (l) => `${mid(l.map((x) => x[0])).toFixed(2)} ms (${l.map((x) => x[0].toFixed(2)).join(' ')}), ${mid(l.map((x) => x[1])).toFixed(0)} a second`;
      console.log(`  ${where}, ${part}: with ${say(on)} | without ${say(off)}`);
    }
    await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 900)); } finally { console.log(errors.size ? [...errors].join('\n') : 'no errors'); await b.close(); }
