// Phase 5: two Brave windows on this PC connect directly (WebRTC), with signalling carried by this script.
// Prints how long it took, the kinds of address found, the size of the connection messages, the round trip and
// which pair was used. Real addresses are never printed. Usage: node temp/tools/p5-rtc.mjs
import { pathToFileURL } from 'node:url';
const m = await import(pathToFileURL(process.env.LOCALAPPDATA + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href);
const { chromium } = m.default ?? m;
const b = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: false, args: ['--disable-features=CalculateNativeWinOcclusion', '--disable-background-timer-throttling'] });
const redact = (c) => c.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, 'IPv4').replace(/\b[0-9a-f]{0,4}(:[0-9a-f]{0,4}){3,}\b/gi, 'IPv6').replace(/[0-9a-f-]{36}\.local/g, 'MDNS.local');
try {
  const mk = async () => { const p = await (await b.newContext()).newPage(); await p.goto('https://kindrive.kindrive.workers.dev/build-id.txt'); return p; };
  const [a, c] = [await mk(), await mk()];
  const setup = (offerer) => { const pc = window.pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] }); window.cands = []; pc.onicecandidate = (e) => e.candidate && window.cands.push(e.candidate.toJSON());
    const wire = (d) => { d.binaryType = 'arraybuffer'; window['ch_' + d.label] = d; d.onmessage = (e) => { if (offerer) window.rtts.push(performance.now() - new Float64Array(e.data)[0]); else d.send(e.data); }; };
    window.rtts = []; if (offerer) { wire(pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 })); wire(pc.createDataChannel('events')); } else pc.ondatachannel = (e) => wire(e.channel); };
  await a.evaluate(setup, true); await c.evaluate(setup, false);
  const t0 = Date.now();
  const offer = await a.evaluate(async () => { const o = await pc.createOffer(); await pc.setLocalDescription(o); return { type: o.type, sdp: o.sdp }; });
  const answer = await c.evaluate(async (o) => { await pc.setRemoteDescription(o); const n = await pc.createAnswer(); await pc.setLocalDescription(n); return { type: n.type, sdp: n.sdp }; }, offer);
  await a.evaluate((n) => pc.setRemoteDescription(n), answer);
  let na = 0, nc = 0;
  for (let i = 0; i < 40; i++) { const ca = await a.evaluate(() => cands), cc = await c.evaluate(() => cands);
    await c.evaluate(async (l) => { for (const x of l) await pc.addIceCandidate(x).catch(() => {}); }, ca.slice(na)); await a.evaluate(async (l) => { for (const x of l) await pc.addIceCandidate(x).catch(() => {}); }, cc.slice(nc)); na = ca.length; nc = cc.length;
    if (await a.evaluate(() => window.ch_state.readyState === 'open')) break; await a.waitForTimeout(100); }
  console.log('state channel', await a.evaluate(() => ch_state.readyState), 'after', Date.now() - t0, 'ms');
  await a.waitForTimeout(3000);
  const ca = await a.evaluate(() => cands), full = await a.evaluate(() => pc.localDescription.sdp);
  console.log('gathering', await a.evaluate(() => pc.iceGatheringState)); for (const x of ca) console.log('cand', redact(x.candidate));
  const size = (o) => new TextEncoder().encode(JSON.stringify(o)).length;
  console.log('bytes: offer', size({ t: 'signal', to: 1, d: offer }), 'answer', size({ t: 'signal', to: 1, d: answer }), 'offer with all candidates', size({ t: 'signal', to: 1, d: { type: 'offer', sdp: full } }), 'biggest candidate', Math.max(...ca.map((x) => size({ t: 'signal', to: 1, d: x }))));
  await a.evaluate(async () => { for (let i = 0; i < 60; i++) { ch_state.send(new Float64Array([performance.now(), 0, 0, 0, 0])); await new Promise((r) => setTimeout(r, 50)); } });
  await a.waitForTimeout(300); console.log('echo', await a.evaluate(() => { const r = rtts.sort((x, y) => x - y); return { n: r.length, median: r[r.length >> 1]?.toFixed(1), max: r.at(-1)?.toFixed(1) }; }));
  console.log('pair', JSON.stringify(await a.evaluate(async () => { const s = [...(await pc.getStats()).values()], t = s.find((x) => x.type === 'transport'), p = s.find((x) => x.id === t?.selectedCandidatePairId), l = s.find((x) => x.id === p?.localCandidateId), r = s.find((x) => x.id === p?.remoteCandidateId); return { local: l?.candidateType, remote: r?.candidateType, protocol: l?.protocol, rttMs: p?.currentRoundTripTime * 1000 }; })));
} catch (e) { console.log('ERROR', redact(String(e)).slice(0, 400)); } finally { await b.close(); }
