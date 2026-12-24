// Bouncing of a friend's car, in the real game: Ann drives by herself, Ben sits beside her, Cleo watches from behind. Every picture of both is compared with
// Ann's physics at the run time it shows. Usage: BASE=http://127.0.0.1:5173 DELAY=60 JITTER=30 LOSS=0.02 SECONDS=20 node temp/tools/bounce.mjs name. LINKS=0: through the room only.
import { pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const name = process.argv[2] ?? 'a', E = process.env, base = E.BASE ?? 'http://127.0.0.1:5173', tier = E.TIER ?? 'low', delay = Number(E.DELAY ?? 40), jitter = Number(E.JITTER ?? 10), loss = Number(E.LOSS ?? 0), seconds = Number(E.SECONDS ?? 20), kmh = Number(E.KMH ?? 110), links = E.LINKS !== '0', view = E.VIEW ?? 'chase';
const local = E.LOCALAPPDATA, out = 'temp/tools/out/bounce', m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
const page = async (who) => { const p = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage(); p.on('pageerror', (e) => errors.push(`${who}: ${e.stack?.slice(0, 300)}`)); p.on('console', (e) => { if (e.type() === 'error') errors.push(`${who}: ${e.text().slice(0, 200)}`); });
  // The connection: every message on its way waits, some direct ones are lost.
  await p.addInitScript(([delay, jitter, loss, links]) => {
    if (!links) delete window.RTCPeerConnection;
    const wait = () => delay + Math.random() * jitter, copy = (d) => (typeof d === 'string' ? d : ArrayBuffer.isView(d) ? d.slice().buffer : d.slice(0));
    if (links) { const send = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { const c = copy(d); if (this.label === 'state') { if (Math.random() < loss) return; setTimeout(() => { if (this.readyState === 'open') send.call(this, c); }, wait()); } else { this.__at = Math.max(this.__at ?? 0, performance.now() + wait()); setTimeout(() => { if (this.readyState === 'open') send.call(this, c); }, this.__at - performance.now()); } }; }
    const W = WebSocket.prototype, send = W.send, line = (o, key, fn) => { o[key] = Math.max(o[key] ?? 0, performance.now() + wait()); setTimeout(fn, o[key] - performance.now()); };
    W.send = function (d) { const c = copy(d); line(this, '__out', () => { if (this.readyState === 1) send.call(this, c); }); };
    const on = Object.getOwnPropertyDescriptor(W, 'onmessage'); Object.defineProperty(W, 'onmessage', { set(fn) { on.set.call(this, (e) => { const data = e.data; line(this, '__in', () => fn({ data })); }); }, get() { return on.get.call(this); } });
  }, [delay, jitter, loss, links]); return p; };
const join = async (p, url, who) => { await p.goto(url); await p.locator('[data-act=join]:visible').waitFor({ timeout: 90000 }); await p.getByPlaceholder('What friends call you').fill(who); await p.locator('[data-act=join]').click(); await p.locator('[data-act=ready]').waitFor({ timeout: 30000 }); };
/** What each picture shows, and when the page got to it. */
const log = (p) => p.evaluate(() => { const g = __game, l = (window.__log = []), frame = g.frame.bind(g), s = __app.currentSession, after = s.afterSteps.bind(s); let call = 0; s.afterSteps = (t) => { call = performance.now(); after(t); };
  g.frame = (t) => { const n = g.frameNow; frame(t); if (g.frameNow === n || !s.viewing) return; const c = g.rig.camera, v = g.remoteViews[s.watchedCar], q = c.quaternion, o = g.originZ, b = v?.bodyPos, r = v?.bodyRot; l.push([t, call, s.playbackMs, g.pos.x, g.pos.y, g.pos.z + o, g.rot.x, g.rot.y, g.rot.z, g.rot.w, g.focusSpeed, c.position.x, c.position.y, c.position.z + o, q.x, q.y, q.z, q.w, c.fov, b?.x ?? 0, b?.y ?? 0, (b?.z ?? 0) + o, r?.x ?? 0, r?.y ?? 0, r?.z ?? 0, r?.w ?? 1, performance.now(), g.seenRot.x, g.seenRot.y, g.seenRot.z, g.seenRot.w]); }; });
try {
  const [ann, ben, cleo] = await Promise.all(['Ann', 'Ben', 'Cleo'].map(page));
  await ann.goto(`${base}/?tier=${tier}&sky=clear-day`); await ann.getByPlaceholder('What friends call you').fill('Ann', { timeout: 90000 }); await ann.locator('[data-act=create]').click(); await ann.waitForURL(/\/r\//, { timeout: 30000 }); const link = `${ann.url()}?tier=${tier}&sky=clear-day`;
  await join(ben, link, 'Ben'); await join(cleo, link, 'Cleo'); await ann.waitForFunction(() => __app.currentSession.state.room.players.length === 3, null, { timeout: 20000 });
  await ben.evaluate(() => __app.currentSession.chooseRole('passenger', { car: 0, seat: 1 })); await cleo.evaluate(() => __app.currentSession.chooseRole('spectator')); await ann.waitForFunction(() => { const r = __app.currentSession.state.room.players.map((p) => p.role); return r.includes('passenger') && r.includes('spectator'); }, null, { timeout: 15000 });
  for (const p of [ann, ben, cleo]) { const b = p.locator('[data-act=ready]:visible'); if (await b.count()) await b.click().catch(() => {}); }
  await ann.waitForFunction(() => __app.currentSession?.driving && __app.currentSession.runMs() > 200, null, { timeout: 40000 });
  // Ann drives by herself, across the lanes; without traffic.
  await ann.evaluate((v0) => { const g = __game, s = g.sim, r = s.road, step = s.step.bind(s), steps = (window.__steps = []), sent = (window.__sent = []), page = (window.__page = []); s.traffic.preStep = () => {}; let lane = -6.2, laneAt = 0, v = v0;
    s.step = (input) => { const c = s.car.body.translation(), q = s.car.body.rotation(), z = c.z + s.physics.originZ, l = s.car.body.linvel(), sp = Math.hypot(l.x, l.z), t = s.tick / 60; if (t > laneAt) { laneAt = t + 4; lane = lane === -6.2 ? -9.5 : -6.2; v = v0 * (lane === -6.2 ? 1 : 0.9); }
      const to = r.pointAt(z + 12 + 0.6 * sp, lane), h = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); let e = Math.atan2(to.x - c.x, to.z - z) - h; if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; const d = v - sp; step({ ...input, steer: Math.max(-1, Math.min(1, e * 2)), throttle: Math.max(0, Math.min(1, 0.3 + 0.4 * d)), brake: d < -2 ? 0.3 : 0, analog: true });
      const n = s.snapshot, k = n.carCurr, w = n.velocity; steps.push([n.tick, k.x, k.y, k.z + n.originZ, k.qx, k.qy, k.qz, k.qw, w.x, w.y, w.z]); };
    const conn = __app.currentSession.conn, send = conn.sendCarState.bind(conn); conn.sendCarState = (rec) => { sent.push([rec.tick, rec.runMs, performance.now()]); send(rec); };
    const frame = g.frame.bind(g); g.frame = (t) => { const a = performance.now(), n = g.frameNow; frame(t); if (g.frameNow !== n) page.push([t, a, performance.now()]); };
  }, kmh / 3.6);
  await cleo.evaluate((v) => __game.rig.setMode(v), view); await ben.evaluate(() => __game.rig.setMode('cockpit'));
  await ann.waitForTimeout(9000); await Promise.all([log(ben), log(cleo)]); await ann.waitForTimeout(seconds * 1000);
  const [steps, sent, own, l1, l2, m1] = await Promise.all([ann.evaluate(() => __steps), ann.evaluate(() => __sent), ann.evaluate(() => __page), ben.evaluate(() => __log), cleo.evaluate(() => __log), Promise.all([ben, cleo].map((p) => p.evaluate(() => [__game.rig.mode, __app.currentSession.viewMode, __app.currentSession.conn.linkInfo(0)?.path])))]);
  if (E.SHOT) await Promise.all([ben.screenshot({ path: `${out}/${name}-seat.jpg`, type: 'jpeg', quality: 85 }), cleo.screenshot({ path: `${out}/${name}-low.jpg`, type: 'jpeg', quality: 85 })]);
  writeFileSync(`${out}/${name}.json`, JSON.stringify({ steps, sent, own, seat: l1, watch: l2 })); console.log(name, JSON.stringify(m1), `steps ${steps.length} sent ${sent.length} pictures ${own.length} ${l1.length} ${l2.length}`);
} catch (e) { console.log('ERROR', String(e?.stack ?? e).slice(0, 700)); } finally { if (errors.length) console.log([...new Set(errors)].slice(0, 5).join('\n')); await browser.close(); }
