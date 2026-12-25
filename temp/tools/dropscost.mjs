// What the drops cost on the graphics card: one frozen moment in a downpour with 7 cars round ours, drawn over and over at full clock, with and without drops in turn, picture by picture, each timed by the card itself.
// GPU=amd|nvidia (amd: BRAVE_AMD= a copy of the browser that Windows gives to that chip) TIERS=mid,high SKY ; SAME=1: against the shader texts of the version before, in the same page, in turns (the best way) ; DRY=1: dry weather, this version against the one before it (its own page server, started and stopped here: temp/tools/out/base holds that version, with own.config.mjs, a vite config with a cache of its own).
import { pathToFileURL } from 'node:url'; import { spawn, spawnSync } from 'node:child_process';
const E = process.env, local = E.LOCALAPPDATA, amd = E.GPU === 'amd', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href), { chromium } = m.default ?? m;
const exe = amd ? E.BRAVE_AMD : local + '/BraveSoftware/Brave-Browser/Application/brave.exe';
let server; const stop = () => { if (server) spawnSync('taskkill', ['/PID', String(server.pid), '/F', '/T'], { stdio: 'ignore' }); server = null; }; process.on('exit', stop);
if (E.DRY || E.SAME) { server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'temp/tools/out/base/own.config.mjs', '--host', '127.0.0.1', '--port', '5399', '--strictPort'], { stdio: 'ignore' }); for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:5399/src/main.ts')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); } }
const b = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', amd ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  for (const tier of (E.TIERS ?? 'mid,high').split(',')) {
    const pages = [];
    for (const port of E.DRY ? [5323, 5399] : [5323]) {
      const p = await (await b.newContext({ viewport: { width: 1920, height: 1080 } })).newPage(); pages.push(p); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 300))); p.on('console', (e) => { if ((e.type() === 'error' || e.type() === 'warning') && /shader|program|THREE|GL/i.test(e.text())) console.log('LOG', e.text().slice(0, 1500)); });
      await p.goto(`http://127.0.0.1:${port}/?solo&tier=${tier}&seed=1&sky=${E.SKY ?? (E.DRY ? 'clear-day' : 'storm-night')}&internal=1080`); await p.waitForFunction(() => window.__game?.mode === 'solo', null, { timeout: 90000 }); await p.waitForFunction(() => !/Getting the road ready/.test(document.body.innerText), null, { timeout: 60000 }); await p.waitForTimeout(1500);
      await p.evaluate((n) => {
        const g = __game, C = g.carView.constructor, views = [], V = g.pos.constructor, cam = g.rig.camera;
        for (let i = 0; i < n; i++) { const v = new C(g.carMaterial, true, [0xffffff, 0x2040c0, 0x111111, 0xd0d0d0, 0x208040, 0xe0b020, 0x808890][i], g.fadedMaterial); g.ctx.scene.add(v.root); v.setDetail(g.tier.name === 'high' ? 0 : 1); v.at = new V(((i % 3) - 1) * 2.6 + 0.4, 0, 5.2 + Math.floor(i / 3) * 5.4); if (i === 6) v.at.set(-3, 0, 0); views.push(v); }
        const end = g.cabins.end.bind(g.cabins), p = new V(), zero = new V(); g.cabins.end = () => { for (const v of views) { p.copy(v.at).add(g.pos); v.updateRemote(p, g.rot, 0, 20, zero, 0.016); v.setDistance(p.distanceTo(cam.position)); g.cabins.setCar(p, g.rot, v.carId); g.cabins.addGlass(); } end(); };
        const w = g.paintWater, show = w?.show.bind(w); window.__on = true; window.__tag = 'on'; if (w) w.show = (f, l) => { const t = window.__tag; show(window.__on ? f : 0, l); if (window.__beadsAt && t !== 'on' && t !== 'off') { const b = window.__beadsAt; if (t === 'noruns') b.y = 0; else if (t === 'nobeads') { b.x = 0.0001; b.y = 0; } else if (t === 'simple') b.w = 0; } }; import('/src/render/paintDrops.ts').then((m) => { window.__beadsAt = m.DROPS.kdBeads.value; }).catch(() => {});
        g.pacer.shouldRender = () => true; g.governor.sample = () => false;
        const F = g.frame; let T = 0, live = true; g.frame = function (now) { if (live) { T = now; F.call(this, now); } };
        const gl = g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); let tag = '', q = null; const waiting = [];
        window.__freeze = () => { live = false; g.gpuTimer.begin = () => { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }; g.gpuTimer.end = () => { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push([q, tag]); }; };
        window.__run = async (n, tags) => {
          const got = Object.fromEntries(['on', 'off', ...tags].map((t) => [t, []])), read = () => { while (waiting.length && gl.getQueryParameter(waiting[0][0], gl.QUERY_RESULT_AVAILABLE)) { const [x, t] = waiting.shift(); if (t) got[t].push(gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(x); } };
          for (let i = 0; i < n + 10; i++) { const t = tags[i % tags.length]; window.__on = t !== 'off'; window.__tag = t; window.__use?.(t); tag = i < 10 ? '' : t; F.call(g, T); gl.flush(); await new Promise((r) => setTimeout(r, 0)); read(); while (waiting.length > 3) { await new Promise((r) => setTimeout(r, 1)); read(); } }
          while (waiting.length) { await new Promise((r) => setTimeout(r, 2)); read(); } return got;
        };
      }, Number(E.CARS ?? 7));
      await p.waitForTimeout(2500);
      // SAME=1: the shader texts of the version before ours (from its own page server), in the same page: each paint material gets a twin with them, and every other picture is drawn with the twins.
      if (E.SAME) console.log('   ', await p.evaluate(async (variants) => {
        const base = await import('http://127.0.0.1:5399/src/render/worldShading.ts'), twins = new Map(), all = [];
        __game.ctx.scene.traverse((o) => {
          const M = o.material; if (!M || Array.isArray(M)) return; const kind = /^kd-(paint|traffic|glass|screen|faded)$/.exec(M.customProgramCacheKey?.() ?? '')?.[1]; if (!kind) return;
          if (!twins.has(M)) { const c = M.clone(), was = { defines: {} }; base.patchSurface(was, kind); c.defines = { ...M.defines }; c.onBeforeCompile = (sh, r) => { const t = { uniforms: {}, vertexShader: sh.vertexShader, fragmentShader: sh.fragmentShader }; M.onBeforeCompile(sh, r); was.onBeforeCompile(t, r); sh.vertexShader = t.vertexShader; sh.fragmentShader = t.fragmentShader; }; c.customProgramCacheKey = () => `old-${kind}`; twins.set(M, c); }
          all.push([o, M, twins.get(M)]);
        });
        const more = {}; // VARIANTS=name::text=>text@@text=>text##name::…: twins of our own shader with a piece of it changed, to see what that piece costs
        for (const v of variants.split('##').filter(Boolean)) { const [name, rules] = v.split('::'), made = (more[name] = new Map()); for (const M of twins.keys()) { const c = M.clone(); c.defines = { ...M.defines }; c.onBeforeCompile = (sh, r) => { M.onBeforeCompile(sh, r); for (const x of rules.split('@@')) { const [a, b] = x.split('=>'); if (!sh.fragmentShader.includes(a)) console.error('GL variant finds nothing: ' + name); sh.fragmentShader = sh.fragmentShader.split(a).join(b); } }; c.customProgramCacheKey = () => name + M.customProgramCacheKey(); made.set(M, c); } }
        window.__use = (t) => { const made = more[t]; for (const [o, a, b] of all) o.material = t === 'old' ? b : made ? made.get(a) : a; };
        return `${twins.size} materials on ${all.length} things have a twin`;
      }, E.VARIANTS ?? ''));
      await p.evaluate(() => __freeze());
    }
    if (tier === (E.TIERS ?? 'mid,high').split(',')[0]) console.log(await pages[0].evaluate(() => { const gl = __game.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(x.UNMASKED_RENDERER_WEBGL); }));
    if (E.EDITS) {
      const middle = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
      for (const e of ('full::;;' + E.EDITS).split(';;')) {
        const [name, rules] = e.split('::'), did = await pages[0].evaluate(([name, rules]) => {
          const mats = new Set(); let hits = 0; __game.ctx.scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.customProgramCacheKey && /^kd-(paint|traffic|glass|screen|faded)/.test(m.customProgramCacheKey())) mats.add(m); });
          for (const m of mats) { m.__was ??= [m.onBeforeCompile, m.customProgramCacheKey()]; const [was, key] = m.__was; m.onBeforeCompile = (sh, r) => { was.call(m, sh, r); for (const x of rules.split('&&').filter(Boolean)) { const [a, b] = x.split('=>'); if (sh.fragmentShader.includes(a)) hits++; sh.fragmentShader = sh.fragmentShader.split(a).join(b); } }; m.customProgramCacheKey = () => key + name; m.needsUpdate = true; }
          window.__hits = () => hits; return mats.size;
        }, [name, rules]);
        await pages[0].evaluate(() => __run(6, ['on'])); const g = await pages[0].evaluate((n) => __run(n, ['on', 'off']), Number(E.FRAMES ?? 200));
        console.log(`   ${tier} ${name.padEnd(10)} off ${middle(g.off).toFixed(3)} on ${middle(g.on).toFixed(3)} = +${(middle(g.on) - middle(g.off)).toFixed(3)} ms (${did} materials, ${await pages[0].evaluate(() => __hits())} places)`);
      }
      for (const p of pages) await p.context().close(); continue;
    }
    const mid = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; }, low = (a) => a[Math.floor(a.length * 0.2)], TAGS = (E.TAGS ?? (E.SAME ? 'on,old' : 'on,off')).split(','), all = Object.fromEntries(['on', 'off', ...TAGS].map((t) => [t, []]));
    for (let r = 0; r < Number(E.ROUNDS ?? 6); r++) {
      if (E.DRY) for (const [p, t] of r % 2 ? [[pages[0], 'on'], [pages[1], 'off']] : [[pages[1], 'off'], [pages[0], 'on']]) all[t].push(...(await p.evaluate((t) => __run(30, [t]), t))[t]);
      else { const g = await pages[0].evaluate((t) => __run(40 * t.length, t), TAGS); for (const t of TAGS) all[t].push(...g[t]); }
    }
    const offs = [...all.off]; if (E.SAME) all.off = all.old; const [a, c] = [mid(all.off), mid(all.on)]; console.log(E.SAME ? `same page, ${E.SKY ?? 'storm-night'}` : E.DRY ? `against before, ${E.SKY ?? 'clear-day'}` : 'rain', tier, `without ${a.toFixed(3)} ms, with ${c.toFixed(3)} ms: +${(c - a).toFixed(3)} ms, ${((a / c - 1) * 100).toFixed(1)} % pictures a second; fifth best ${low(all.off).toFixed(3)} / ${low(all.on).toFixed(3)}, ${all.on.length} pictures each`);
    for (const t of TAGS) if (t !== 'on' && t !== 'old' && (t !== 'off' || E.SAME)) console.log('   ', t, `+${(mid(t === 'off' ? offs : all[t]) - a).toFixed(3)} ms`);
    if (E.SHOT && E.SAME) for (const t of ['old', 'on']) { await pages[0].evaluate((t) => __run(3, [t]), t); await pages[0].screenshot({ path: `temp/tools/out/drops/same-${tier}-${E.GPU}-${E.SKY ?? 'storm-night'}-${t}.jpg`, type: 'jpeg', quality: 92 }); }
    if (E.SHOT) await pages[0].screenshot({ path: `temp/tools/out/drops/cost-${tier}-${E.GPU}.jpg`, type: 'jpeg', quality: 88 });
    for (const p of pages) await p.context().close();
  }
} catch (e) { console.log('ERROR', String(e.stack).slice(0, 600)); } finally { await b.close(); stop(); }
