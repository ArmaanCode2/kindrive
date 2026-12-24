// A page to listen to the sounds of the game (P8), outside the game: /sounds.html. The same sounds, mixer and rules as in it.
import { SoundSystem } from '../sound/soundSystem';
import { SOUNDS, type SoundName } from '../sound/synth';
import { CARS, CAR_IDS, specOf, type CarId } from '../vehicle/cars';

const root = document.getElementById('bench')!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', to: HTMLElement = root): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.textContent = text; to.append(e); return e; };
el('h1', 'KinDrive sounds');
el('p', 'Click anywhere first: the browser allows sound only after a click. Move the sliders, or drive with W (gas) held down.').className = 'muted';

const sound = new SoundSystem(), f = sound.frame;
const slider = (label: string, max: number, value: number, to: HTMLElement): HTMLInputElement => {
  const row = el('p', '', to), name = el('label', label, row), input = el('input', '', row), shown = el('span', '', row);
  input.type = 'range'; input.min = '0'; input.max = String(max); input.step = String(max / 200); input.value = String(value); name.append(' ', input); name.style.display = 'inline-block'; name.style.minWidth = '22rem';
  const show = (): void => { shown.textContent = ` ${Number(input.value).toFixed(max > 10 ? 0 : 2)}`; }; input.addEventListener('input', show); show();
  return input;
};
const check = (label: string, on: boolean, to: HTMLElement): HTMLInputElement => { const l = el('label', '', to), i = el('input', '', l); i.type = 'checkbox'; i.checked = on; l.append(` ${label}  `); return i; };

el('h2', 'Engine');
const cars = el('p'); let car: CarId = 'porsche';
for (const id of CAR_IDS) el('button', CARS[id].name, cars).addEventListener('click', () => { car = id; gear = 1; });
const engineBox = el('section'), rpm = slider('Revs', 8400, 900, engineBox), gas = slider('Gas', 1, 0, engineBox), row = el('p', '', engineBox), running = check('Engine runs', true, row), inside = check('From the seats', false, row);

el('h2', 'Road and weather');
const world = el('section'), speed = slider('Speed, km/h', 270, 0, world), slide = slider('Tyres slide', 1, 0, world), wet = slider('Wet road', 1, 0, world), rain = slider('Rain', 1, 0, world), rub = slider('Scrape along the rail', 1, 0, world), strip = slider('Grooves beside the lane', 1, 0, world), calm = slider('Slipstream', 1, 0, world);
const passBy = el('button', 'A car comes towards you', el('p', '', world)), friendBy = el('button', 'A friend passes', passBy.parentElement!), policeBy = el('button', 'A police car passes', passBy.parentElement!), siren = check('Our own siren', false, passBy.parentElement!);
let passing = 9, friend = 9, police = 99;
policeBy.addEventListener('click', () => { police = 0; sound.wantSirens(); }); siren.addEventListener('change', () => sound.wantSirens());
el('button', 'whoop', passBy.parentElement!).addEventListener('click', () => { sound.wantSirens(); sound.play('whoop'); });
passBy.addEventListener('click', () => { passing = 0; }); friendBy.addEventListener('click', () => { friend = 0; });

el('h2', 'Single sounds');
const list = el('p');
for (const name of SOUNDS) if (!['squeal', 'spray', 'wind', 'road', 'grooves', 'passing', 'scrape', 'rain', 'roof'].includes(name)) el('button', name, list).addEventListener('click', () => sound.play(name as SoundName, /^(click|ready|join|leave|count|go|points|over)$/.test(name) ? 'ui' : 'effects'));

// W: the engine runs through its gears, as in the game.
let held = false, gear = 1;
addEventListener('keydown', (e) => { if (e.code === 'KeyW') held = true; }); addEventListener('keyup', (e) => { if (e.code === 'KeyW') held = false; });
let last = performance.now();
function step(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const e = specOf(car).engine;
  if (held) {
    let r = Number(rpm.value) + dt * (5200 / gear); gas.value = '1';
    if (r > e.redline * 0.97 && gear < e.gears.length) { r *= e.gears[gear] / e.gears[gear - 1]; gear++; }
    rpm.value = String(Math.min(r, e.redline)); speed.value = String(((Number(rpm.value) * 2 * Math.PI * 0.34 * 3.6) / 60) / e.gears[gear - 1]);
    for (const i of [rpm, speed, gas]) i.dispatchEvent(new Event('input'));
  } else if (gear > 1 || Number(gas.value) === 1) { if (gear > 1) gear = 1; gas.value = '0'; gas.dispatchEvent(new Event('input')); }
  f.begin();
  f.quiet = false; f.car = car; f.engine = running.checked; f.inside = inside.checked; f.gear = gear;
  f.rpm = Math.max(e.idle, Math.min(e.redline, Number(rpm.value))); f.gas = Number(gas.value); f.speed = Number(speed.value) / 3.6; f.slide = Number(slide.value);
  f.wet = Number(wet.value); f.rain = Number(rain.value); f.scrape = Number(rub.value); f.grooves = Number(strip.value); f.draft = Number(calm.value); f.x = f.y = f.z = 0; f.rightX = -1; f.rightZ = 0; f.vx = 0; f.vz = f.speed;
  if ((passing += dt) < 4) { const c = f.traffic[0]; c.on = true; c.id = 1; c.x = 3.5; c.y = 0; c.z = 70 - 45 * passing; c.vx = 0; c.vz = f.speed - 45; c.heavy = false; }
  if ((friend += dt) < 6) { const c = f.friends[0]; c.on = true; c.id = 1; c.x = -3.5; c.y = 0; c.z = 45 - 18 * friend; c.vx = 0; c.vz = f.speed - 18; c.car = 'brz'; c.rpm = 6200; c.gas = 0.9; c.slide = 0; }
  if ((police += dt) < 16) { const c = f.sirens[0]; c.on = true; c.id = 1; c.x = -3.5; c.y = 1; c.z = -170 + 26 * police; c.vx = 0; c.vz = f.speed + 26; c.heavy = false; }
  if (siren.checked) { const c = f.sirens[1]; c.on = true; c.id = 0; c.x = c.y = c.z = 0; c.vx = 0; c.vz = f.speed; c.heavy = true; }
  sound.update(dt);
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
Object.assign(window, { __sound: sound });
