// Two players in a storm (needs vite on 5173 and the room server on 8787): what each hears, 4 times a second. node temp/tools/soundgame.mjs
import { pathToFileURL } from 'node:url';
const local = process.env.LOCALAPPDATA, base = 'http://127.0.0.1:5173';
const m = await import(pathToFileURL(local + '/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.js').href); const { chromium } = m.default ?? m;
const browser = await chromium.launch({ executablePath: local + '/BraveSoftware/Brave-Browser/Application/brave.exe', headless: true, args: ['--use-angle=d3d11', '--mute-audio', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors = [], page = async (name) => {
  const p = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e}`)); p.on('console', (c) => { if (c.type() === 'error') errors.push(`${name}: ${c.text()}`); });
  await p.addInitScript(() => { // a meter at the way out, and a list of what is played once
    const connect = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { const an = this.context.createAnalyser(); an.fftSize = 8192; connect.call(this, an); window.__meter = an; } return connect.call(this, to, ...a); };
    window.__played = []; const wait = setInterval(() => { const s = window.__game?.sound; if (!s) return; clearInterval(wait); const play = s.play; s.play = function (name, ...a) { window.__played.push(name); return play.call(this, name, ...a); }; }, 20);
  });
  return p;
};
const hear = (p) => p.evaluate(() => { const s = window.__game.sound, f = s.frame, x = new Float32Array(8192); window.__meter?.getFloatTimeDomainData(x); let e = 0; for (const v of x) e += v * v;
  const once = window.__played.splice(0).join(' '); return `${f.quiet ? 'quiet ' : ''}${f.inside ? 'inside ' : ''}level ${Math.sqrt(e / x.length).toFixed(3)} engine ${f.engine} ${Math.round(f.rpm)} gas ${f.gas.toFixed(1)} gear ${f.gear} ${(f.speed * 3.6).toFixed(0)} km/h slide ${f.slide.toFixed(2)} rub ${f.scrape.toFixed(2)} rain ${f.rain.toFixed(1)} friends ${f.friends.filter((c) => c.on).map((c) => Math.round(c.rpm)).join('/') || 0} cars ${f.traffic.filter((c) => c.on).length}${once ? '  once: ' + once : ''}`; });
try {
  const ann = await page('Ann'), ben = await page('Ben');
  await ann.goto(`${base}/?tier=low`); await ann.getByPlaceholder('What friends call you').waitFor({ timeout: 40000 }); await ann.locator('[data-act=car-sports]:visible').click(); await ann.getByPlaceholder('What friends call you').fill('Ann'); await ann.locator('[data-act=sky-weather]:visible').selectOption('storm');
  await ann.getByRole('button', { name: 'Create room' }).click(); await ann.waitForURL(/\/r\//);
  await ben.goto(`${ann.url()}?tier=low`); await ben.getByPlaceholder('What friends call you').fill('Ben'); await ben.locator('[data-act=join]').click(); await ben.locator('[data-act=ready]').waitFor({ timeout: 25000 }); await ben.waitForTimeout(500);
  console.log('lobby  Ann', await hear(ann));
  for (const p of [ann, ben]) await p.locator('[data-act=ready]').click();
  for (let i = 0; i < 26; i++) { if (i === 8) { await ann.keyboard.down('w'); await ben.keyboard.down('w'); } if (i === 14) await ben.keyboard.press('c'); if (i === 16) await ben.keyboard.press('h'); if (i === 18) await ann.keyboard.down('a'); await ann.waitForTimeout(500); if (i % 2) console.log(`${(i + 1) / 2} s`.padEnd(6), 'Ann', await hear(ann), '\n       Ben', await hear(ben)); }
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); } finally { console.log('errors:', errors.length ? errors.slice(0, 8).join('\n') : 'none'); await browser.close(); }
