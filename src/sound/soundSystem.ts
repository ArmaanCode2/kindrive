// Plays the game's sounds (P8). The game fills a SoundFrame for every picture; this turns it into volumes, pitches and
// sides of loops that run all the time, and plays what happens once (a crash, a click). The sounds themselves are made by a
// worker (synth.ts) when the page may first make a noise: browsers allow that only after a key or a click.
// A frame allocates nothing: every loop and its controls are made once.
import { DEFAULT_CAR, specOf, type CarId } from '../vehicle/cars';
import { bandGains, doppler, engineGain, farGain, loopRate, sliderGain, strikeDistance, thunderDelay } from './mix';
import { OWN_SIREN, sirenGain, SIRENS_AT_MOST, sirenTone, yelping, type SirenSound } from './siren';
import { BANDS, RATE, SOUNDS, type Sound, type SoundName } from './synth';
import type { SoundJob, SoundMade } from './worker';

/** The first of SOUNDS: those of the interface. */
const UI_SOUNDS = 8;
/** Friends' engines and other cars heard at once: the nearest. */
export const NEAR_FRIENDS = 3, NEAR_TRAFFIC = 4;
/** Police sirens heard at once. */
export const NEAR_SIRENS = 3;

/** Somebody else's car: where, how it moves, and its engine. */
export interface HeardCar { on: boolean; id: number; x: number; y: number; z: number; vx: number; vz: number; car: CarId; rpm: number; gas: number; slide: number; heavy: boolean }
const heardCar = (): HeardCar => ({ on: false, id: -1, x: 0, y: 0, z: 0, vx: 0, vz: 0, car: DEFAULT_CAR, rpm: 900, gas: 0, slide: 0, heavy: false });

/** What there is to hear in this picture. One object, filled anew each time. */
export class SoundFrame {
  /** Nothing of the world is heard: menu, lobby, pause. */
  quiet = true;
  /** Heard from the seats, not from outside. */
  inside = false;
  /** The listener: place, the way to the right (x, z), and how it moves. */
  x = 0; y = 0; z = 0; rightX = 1; rightZ = 0; vx = 0; vz = 0;
  /** Whose car it is: our own (-1), or the slot of the one we ride in or watch. */
  seat = -1;
  /** The car we drive or ride in. `engine` false: it does not run (a wreck, or there is none). */
  engine = false; car: CarId = DEFAULT_CAR; rpm = 900; gas = 0; gear = 1;
  speed = 0; slide = 0; airborne = false; scrape = 0;
  /** Tyres on the grooves beside the lines, and the calm air behind another car, 0..1. */
  grooves = 0; draft = 0;
  /** Tyres working hard but not sliding, and the air of a truck we pass, 0..1. */
  scrub = 0; gust = 0;
  wet = 0; rain = 0; storm = 0; flash = 0; strike = 0;
  /** How far inside a tunnel the listener is, 0..1. */
  cover = 0;
  /** Hazard lights of our car: on now, blinking at all. */
  hazardLit = false; hazards = false;
  readonly friends: readonly HeardCar[] = Array.from({ length: NEAR_FRIENDS }, heardCar);
  readonly traffic: readonly HeardCar[] = Array.from({ length: NEAR_TRAFFIC }, heardCar);
  /** Police cars with their siren on; `heavy`: the one we sit in. */
  readonly sirens: readonly HeardCar[] = Array.from({ length: NEAR_SIRENS }, heardCar);
  private readonly far = { friends: new Float32Array(NEAR_FRIENDS), traffic: new Float32Array(NEAR_TRAFFIC), sirens: new Float32Array(NEAR_SIRENS) };

  begin(): void {
    this.quiet = true; this.cover = 0; this.inside = this.engine = this.airborne = this.hazards = this.hazardLit = false;
    this.speed = this.slide = this.scrape = this.gas = this.grooves = this.draft = this.scrub = this.gust = 0;
    for (const c of this.friends) c.on = false;
    for (const c of this.traffic) c.on = false;
    for (const c of this.sirens) c.on = false;
  }

  /** A place in the list for a car `far` metres away: a free one, or that of the farthest if it is farther. Null: not needed. */
  take(list: 'friends' | 'traffic' | 'sirens', id: number, far: number): HeardCar | null {
    const cars = this[list], distances = this.far[list]; let at = -1, most = far;
    for (let i = 0; i < cars.length; i++) { if (!cars[i].on) { at = i; break; } if (distances[i] > most) { most = distances[i]; at = i; } }
    if (at < 0) return null;
    distances[at] = far; const c = cars[at];
    c.on = true; c.id = id; c.slide = c.gas = 0; c.heavy = false;
    return c;
  }
}

/**
 * Which car each voice plays: it keeps the one it has while that is in the list, and a voice whose car has gone takes one
 * nobody plays. `ids`: what each voice has (-1: nothing); `order`: afterwards the place in the list for each voice, or -1.
 */
export function assignVoices(cars: readonly Pick<HeardCar, 'on' | 'id'>[], ids: Int32Array, order: Int8Array): void {
  for (let v = 0; v < ids.length; v++) {
    order[v] = -1;
    if (ids[v] >= 0) for (let i = 0; i < cars.length; i++) if (cars[i].on && cars[i].id === ids[v]) order[v] = i;
  }
  for (let i = 0; i < cars.length; i++) {
    if (!cars[i].on) continue;
    let played = false; for (let v = 0; v < ids.length; v++) if (order[v] === i) played = true;
    for (let v = 0; v < ids.length && !played; v++) if (order[v] < 0) { order[v] = i; played = true; }
  }
}

/** Cracks in the exhaust when the gas is let go: from this share of the red line on, how many, how loud. */
const CRACKLE: Record<CarId, { from: number; least: number; most: number; loud: number }> = {
  swift: { from: 0.45, least: 3, most: 8, loud: 0.4 }, fortuner: { from: 0.7, least: 0, most: 2, loud: 0.2 },
  brz: { from: 0.42, least: 4, most: 10, loud: 0.48 }, porsche: { from: 0.36, least: 7, most: 16, loud: 0.62 },
};
/** A voice that changes to another car first goes quiet for this long, s: cut at full volume it would click. */
const CUT = 0.05;

/** A control of the sound card that is only touched when its value has changed enough to be heard. */
class Dial {
  private last = Number.NaN;
  constructor(private readonly ctx: BaseAudioContext, private readonly param: AudioParam, private readonly soft: number, private readonly least: number) {}
  to(value: number): void {
    if (!Number.isFinite(value) || Math.abs(value - this.last) < this.least) return;
    this.last = value;
    this.param.setTargetAtTime(value, this.ctx.currentTime, this.soft);
  }
  /** At once: for a sound nobody hears yet. */
  jump(value: number): void {
    if (!Number.isFinite(value)) return;
    this.last = value;
    this.param.cancelScheduledValues(this.ctx.currentTime);
    this.param.setValueAtTime(value, this.ctx.currentTime);
  }
  /** To silence within CUT seconds. */
  cut(): void {
    this.last = 0;
    this.param.cancelScheduledValues(this.ctx.currentTime);
    this.param.setTargetAtTime(0, this.ctx.currentTime, CUT / 5);
  }
}

/** A loop that always runs, with its volume, and pitch and side where asked for. */
class Loop {
  private readonly gain: Dial;
  private readonly out: GainNode;
  private rate: Dial | null = null;
  private side: Dial | null = null;
  private source: AudioBufferSourceNode | null = null;
  /** In the mix; a loop that has been silent for a while is taken out of it and costs nothing. */
  private inMix = false; private idle = 0;
  /** Quiet until then (sound card's time), and the sound before this one ends then. */
  private quietUntil = 0; private endsAt = 0;
  /** Another sound or car than before: its first pitch and side are not glided to. */
  private newPitch = true; private newSide = true;
  constructor(private readonly ctx: BaseAudioContext, to: AudioNode, sided = false, private readonly soft = 0.06) {
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.gain = new Dial(ctx, this.out.gain, soft, 0.002);
    if (sided && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); this.side = new Dial(ctx, p.pan, 0.08, 0.02); this.out.connect(p); p.connect(to); } else this.out.connect(to);
  }
  play(buffer: AudioBuffer): void {
    const old = this.source, now = this.ctx.currentTime;
    if (old) { if (this.inMix) { this.hush(); this.endsAt = this.quietUntil; old.onended = () => old.disconnect(); old.stop(this.endsAt); } else { old.stop(); old.disconnect(); } }
    const s = this.source = this.ctx.createBufferSource();
    s.buffer = buffer; s.loop = true; this.inMix = false; s.start(Math.max(now, this.endsAt), Math.random() * buffer.duration);
    this.rate = new Dial(this.ctx, s.playbackRate, this.soft, 0.0015); this.newPitch = true;
  }
  /** `fresh`: this is another car now, so out of silence. */
  volume(k: number, fresh = false): void {
    if (k > 0.002) { this.idle = 0; if (!this.inMix && this.source) { this.source.connect(this.out); this.inMix = true; } } else if (this.inMix && ++this.idle > 60) { this.source!.disconnect(); this.inMix = false; }
    if (fresh) this.hush();
    if (!this.hushed) this.gain.to(k > 0.002 ? k : 0);
  }
  // (Pitch and side of the other car come when the silence is over, and at once: a glide would be heard as the sound comes up.)
  pitch(rate: number): void { if (this.hushed) return; if (this.newPitch) { this.newPitch = false; this.rate?.jump(rate); } else this.rate?.to(rate); }
  pan(side: number): void { if (this.hushed) return; if (this.newSide) { this.newSide = false; this.side?.jump(side); } else this.side?.to(side); }
  private get hushed(): boolean { return this.ctx.currentTime < this.quietUntil; }
  private hush(): void { this.gain.cut(); this.quietUntil = this.ctx.currentTime + CUT; this.newPitch = this.newSide = true; }
}

/** The loops of one engine; `count`: how many of the 2 x BANDS are there. */
interface EngineSounds { gas: AudioBuffer[]; off: AudioBuffer[]; made: number[]; count: number }

/** One engine: a loop for each band of revs, with the throttle open and (for our own car) shut. */
class EngineVoice {
  private readonly gas: Loop[]; private readonly off: Loop[];
  private readonly share = new Float32Array(BANDS);
  private car: CarId | null = null;
  constructor(ctx: BaseAudioContext, to: AudioNode, whole: boolean, sided: boolean) {
    this.gas = Array.from({ length: BANDS }, () => new Loop(ctx, to, sided, 0.03));
    this.off = whole ? Array.from({ length: BANDS }, () => new Loop(ctx, to, sided, 0.03)) : [];
  }
  /** Loudness `k`; `bend`: pitch of something that moves; `side` -1..1; `fresh`: another car than a moment ago. */
  set(sounds: EngineSounds | undefined, car: CarId, rpm: number, gas: number, k: number, bend = 1, side = 0, fresh = false): void {
    if (!sounds || sounds.count < BANDS * 2) { this.silent(); return; }
    if (car !== this.car) {
      this.car = car;
      for (let i = 0; i < BANDS; i++) { this.gas[i].play(sounds.gas[i]); if (this.off.length) this.off[i].play(sounds.off[i]); }
    }
    bandGains(car, rpm, this.share);
    const loud = k * engineGain(car, rpm, gas), open = this.off.length ? Math.sqrt(Math.min(1, Math.max(0, gas))) : 1, shut = Math.sqrt(1 - Math.min(1, Math.max(0, gas)));
    for (let i = 0; i < BANDS; i++) {
      const rate = loopRate(rpm, sounds.made[i]) * bend, s = this.share[i] * loud;
      this.gas[i].volume(s * open, fresh); this.gas[i].pitch(rate); this.gas[i].pan(side);
      if (this.off.length) { this.off[i].volume(s * shut, fresh); this.off[i].pitch(rate); }
    }
  }
  silent(): void { for (let i = 0; i < BANDS; i++) { this.gas[i].volume(0); this.off[i]?.volume(0); } }
}

/** One siren: its two sounds, of which one is heard, and the air between it and us. */
class SirenVoice {
  readonly wail: Loop; readonly yelp: Loop;
  private readonly air: Dial;
  constructor(ctx: BaseAudioContext, to: AudioNode) {
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 6000; air.Q.value = 0.5; air.connect(to);
    this.air = new Dial(ctx, air.frequency, 0.1, 40);
    this.wail = new Loop(ctx, air, true, 0.05); this.yelp = new Loop(ctx, air, true, 0.05);
  }
  set(k: number, quick: boolean, pitch: number, side: number, metres: number, fresh: boolean): void {
    this.air.to(sirenTone(metres));
    this.wail.volume(quick ? 0 : k, fresh); this.wail.pitch(pitch); this.wail.pan(side);
    this.yelp.volume(quick ? k : 0, fresh); this.yelp.pitch(pitch); this.yelp.pan(side);
  }
  silent(): void { this.wail.volume(0); this.yelp.volume(0); }
}

/** The walls of a tunnel throw everything back: first after this long, s, then again and again, each time by this share of it, duller than it was. */
const ECHO = { after: 0.083, again: 0.52, dull: 1900, loud: 0.5 } as const;

/** Loops of the world, by the name of their sound. */
const WORLD_LOOPS = ['squeal', 'spray', 'wind', 'road', 'grooves', 'scrape', 'rain', 'roof'] as const;
type WorldLoop = (typeof WORLD_LOOPS)[number];

/** Everything between the loops and the loudspeaker. Made once there is a sound card to play on. */
class Mixer {
  readonly engine: GainNode; readonly effects: GainNode; readonly ui: GainNode;
  readonly own: EngineVoice; readonly friends: EngineVoice[]; readonly friendSqueal: Loop; readonly traffic: Loop[]; readonly sirens: SirenVoice[];
  readonly loops = {} as Record<WorldLoop, Loop>;
  readonly master: Dial; readonly engineVolume: Dial; readonly effectsVolume: Dial; readonly uiVolume: Dial;
  /** The world as a whole (off in the menu and in a pause), and how much the car's body keeps out. */
  readonly world: Dial; readonly walls: Dial; readonly tone: Dial;
  /** How much of a tunnel's echo is heard (none where the browser cannot make one). */
  readonly echo: Dial | null = null;

  constructor(readonly ctx: BaseAudioContext) {
    const gain = (to: AudioNode, value = 1): GainNode => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
    // Many loud things at once: held down, not cut off.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 14; limit.attack.value = 0.003; limit.release.value = 0.18;
    limit.connect(gain(ctx.destination, 0.88)); // room for what slips past it
    const master = gain(limit, 0), world = gain(master, 0), walls = ctx.createBiquadFilter();
    walls.type = 'lowpass'; walls.frequency.value = 16000; walls.Q.value = 0.5; const body = gain(world); walls.connect(body);
    this.engine = gain(walls); this.effects = gain(walls); this.ui = gain(master);
    const roof = gain(world); // the drops on the roof are not muffled by it
    if (ctx.createDelay) {
      // Engines, tyres and other cars go through it; the volume before the delay, so nothing is left of a tunnel in the open.
      const send = ctx.createGain(), dull = ctx.createBiquadFilter(), late = ctx.createDelay(0.5), again = ctx.createGain();
      send.gain.value = 0;
      dull.type = 'lowpass'; dull.frequency.value = ECHO.dull; dull.Q.value = 0.4;
      late.delayTime.value = ECHO.after; again.gain.value = ECHO.again;
      this.engine.connect(send); this.effects.connect(send); send.connect(late); late.connect(dull); dull.connect(again); again.connect(late); dull.connect(walls);
      this.echo = new Dial(ctx, send.gain, 0.15, 0.005);
    }
    this.master = new Dial(ctx, master.gain, 0.03, 0.001); this.world = new Dial(ctx, world.gain, 0.12, 0.001);
    this.engineVolume = new Dial(ctx, this.engine.gain, 0.03, 0.001); this.effectsVolume = new Dial(ctx, this.effects.gain, 0.03, 0.001); this.uiVolume = new Dial(ctx, this.ui.gain, 0.03, 0.001);
    this.walls = new Dial(ctx, body.gain, 0.08, 0.005); this.tone = new Dial(ctx, walls.frequency, 0.08, 30);
    this.roofVolume = new Dial(ctx, roof.gain, 0.03, 0.001);
    this.own = new EngineVoice(ctx, this.engine, true, false);
    this.friends = Array.from({ length: NEAR_FRIENDS }, () => new EngineVoice(ctx, this.engine, false, true));
    this.traffic = Array.from({ length: NEAR_TRAFFIC }, () => new Loop(ctx, this.effects, true, 0.05));
    this.friendSqueal = new Loop(ctx, this.effects, true);
    this.sirens = Array.from({ length: NEAR_SIRENS }, () => new SirenVoice(ctx, this.effects));
    for (const name of WORLD_LOOPS) this.loops[name] = new Loop(ctx, name === 'roof' ? roof : this.effects);
  }
  readonly roofVolume: Dial;

  /** Every loop of the world fades out, and leaves the mix after a while. */
  silent(): void {
    this.own.silent();
    for (const f of this.friends) f.silent();
    for (const t of this.traffic) t.volume(0);
    for (const s of this.sirens) s.silent();
    for (const name of WORLD_LOOPS) this.loops[name].volume(0);
    this.friendSqueal.volume(0);
  }
}

export interface Volumes { master: number; engine: number; effects: number; ui: number }
type Bus = 'effects' | 'engine' | 'ui';

export class SoundSystem {
  readonly frame = new SoundFrame();
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private worker: Worker | null = null;
  private broken = false;
  private readonly sounds = new Map<SoundName | SirenSound, AudioBuffer>();
  private readonly engines = new Map<CarId, EngineSounds>();
  private readonly asked = new Set<CarId>();
  private volumes: Volumes = { master: 1, engine: 0.8, effects: 0.8, ui: 0.6 };
  private lastGear = 1; private lastGas = 0; private airTime = 0; private lit = false; private flashed = Number.NaN; private pops = 0; private lastSeat = -1;
  private readonly cracks: { s: AudioBufferSourceNode; at: number }[] = [];
  private readonly friendGas = new Float32Array(NEAR_FRIENDS); private readonly friendPops = new Float32Array(NEAR_FRIENDS);
  private readonly trafficIds = new Int32Array(NEAR_TRAFFIC).fill(-1); private readonly trafficOrder = new Int8Array(NEAR_TRAFFIC);
  private readonly sirenIds = new Int32Array(NEAR_SIRENS).fill(-1); private readonly sirenOrder = new Int8Array(NEAR_SIRENS); private readonly sirenLoud = new Float32Array(NEAR_SIRENS);
  private sirensAsked = false; private sirenClock = 0; private ownSiren = 0;
  private readonly friendIds = new Int32Array(NEAR_FRIENDS).fill(-1); private readonly friendOrder = new Int8Array(NEAR_FRIENDS);

  /** `workers`: how the sounds are made beside the page; tests hand in their own. */
  constructor(private readonly makeWorker: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'kindrive-sound' })) {
    const unlock = (): void => this.unlock();
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('pointerdown', unlock, true);
    // Every button and choice answers.
    document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('button, select, input[type=checkbox], a')) this.play('click', 'ui', 0.8); }, true);
    document.addEventListener('visibilitychange', () => this.setHidden(document.hidden));
  }

  /** Is there sound now (for the checks). */
  get running(): boolean { return this.ctx?.state === 'running' && this.sounds.size > 0; }
  /** For the checks: how many sounds are there, and whether this engine is. */
  get count(): number { return this.sounds.size; }
  engineReady(car: CarId): boolean { return this.engines.get(car)?.count === BANDS * 2; }
  /** The sound card, for a page that measures it. */
  get context(): AudioContext | null { return this.ctx; }

  /** Start, or start again after the browser stopped us. Must run inside a key press or a click. */
  unlock(): void {
    if (this.broken) return;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor({ latencyHint: 'interactive' });
        this.mixer = new Mixer(this.ctx);
        this.setVolumes(this.volumes);
        this.worker = this.makeWorker();
        this.worker.onmessage = ({ data }: MessageEvent<SoundMade>) => { try { this.take(data); } catch { this.giveUp(); } };
        this.worker.onerror = () => { this.worker?.terminate(); this.worker = null; }; // no worker in this browser: the game stays silent
        // What is needed first: the click that woke us, then the engine, then the rest.
        this.ask({ sounds: SOUNDS.slice(0, UI_SOUNDS) }); this.wantEngine(this.frame.car); this.ask({ sounds: SOUNDS.slice(UI_SOUNDS) });
      }
      // ("interrupted" on Apple's browsers: a call, or another app that plays)
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !document.hidden) void this.ctx.resume().catch(() => {});
    } catch {
      this.giveUp();
    }
  }

  /** For good: the picture has stopped, and nothing would turn the loops down any more. */
  stop(): void { this.giveUp(); }

  /** Another run begins: nothing of the last one is heard (a landing, the gas let go). */
  newRun(): void { this.airTime = this.lastGas = 0; }

  /** No sound in this browser: not tried again with every key. */
  private giveUp(): void {
    this.broken = true;
    try { void this.ctx?.close?.().catch(() => {}); this.worker?.terminate(); } catch { /* gone either way */ }
    this.ctx = null; this.mixer = null; this.worker = null;
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    const m = this.mixer; if (!m) return;
    m.master.to(sliderGain(v.master)); m.engineVolume.to(sliderGain(v.engine)); m.effectsVolume.to(sliderGain(v.effects)); m.roofVolume.to(sliderGain(v.effects)); m.uiVolume.to(sliderGain(v.ui));
  }

  /** The engine of this car will be needed: made now, beside the page. */
  wantEngine(car: CarId): void {
    if (!this.worker || this.asked.has(car)) return;
    this.asked.add(car); this.ask({ engine: car });
  }

  /** There will be police: their sirens are made now, beside the page. */
  wantSirens(): void {
    if (!this.worker || this.sirensAsked) return;
    this.sirensAsked = true; this.ask({ sirens: true });
  }

  private ask(job: SoundJob): void { this.worker?.postMessage(job); }
  private setHidden(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend().catch(() => {}); else void this.ctx.resume().catch(() => {});
  }

  private take(made: SoundMade): void {
    const ctx = this.ctx, m = this.mixer; if (!ctx || !m) return;
    const buffer = toBuffer(ctx, made.sound);
    if ('name' in made) {
      this.sounds.set(made.name, buffer);
      if (made.name === 'passing') for (const t of m.traffic) t.play(buffer);
      else if (made.name === 'wail' || made.name === 'yelp') for (const s of m.sirens) s[made.name].play(buffer);
      else if (made.name in m.loops) { m.loops[made.name as WorldLoop].play(buffer); if (made.name === 'squeal') m.friendSqueal.play(buffer); }
      return;
    }
    let e = this.engines.get(made.engine);
    if (!e) this.engines.set(made.engine, (e = { gas: [], off: [], made: [], count: 0 }));
    e[made.gas ? 'gas' : 'off'][made.band] = buffer;
    e.made[made.band] = made.sound.rpm!; e.count++;
  }

  // ---------------------------------------------------------------- what happens once

  /** Play a sound now, or `after` seconds. `gain` 0..1, `side` -1..1. Silent until there is sound. */
  play(name: SoundName | SirenSound, bus: Bus = 'effects', gain = 1, side = 0, after = 0, rate = 1): void {
    if (this.broken || !Number.isFinite(gain + side + after + rate)) return;
    try { this.once(name, bus, gain, side, after, rate); } catch { this.giveUp(); }
  }
  /** A crack in our own exhaust in `after` seconds, taken back when the gas comes on again before that. */
  private crack(name: SoundName | SirenSound, gain: number, after: number, rate: number): void {
    const s = this.once(name, 'engine', gain, 0, after, rate);
    if (s) this.cracks.push({ s, at: this.ctx!.currentTime + after });
  }
  private hushCracks(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const c of this.cracks) if (c.at > now) c.s.stop();
    this.cracks.length = 0;
  }
  private once(name: SoundName | SirenSound, bus: Bus, gain: number, side: number, after: number, rate: number): AudioBufferSourceNode | null {
    const ctx = this.ctx, m = this.mixer, buffer = this.sounds.get(name);
    if (!ctx || !m || !buffer || ctx.state !== 'running' || gain <= 0.003) return null;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = gain;
    let last: AudioNode = g; s.connect(g);
    if (side !== 0 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.min(1, Math.max(-1, side)); g.connect(p); last = p; }
    last.connect(m[bus]); s.start(ctx.currentTime + after);
    s.onended = () => { s.disconnect(); g.disconnect(); last.disconnect(); };
    return s;
  }

  /** Side a place is on, -1 left .. 1 right, for the listener of this frame; 0 for one that is very near. */
  sideOf(x: number, z: number): number {
    const f = this.frame, dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz);
    return d < 1 ? 0 : ((dx * f.rightX + dz * f.rightZ) / d) * 0.85 * Math.min(1, d / 6);
  }

  /** Our car took a hit of `dv` m/s and drives on. */
  hit(dv: number): void { this.play(Math.random() < 0.5 ? 'thud1' : 'thud2', 'effects', 0.4 + 0.5 * Math.min(1, Math.max(0, dv - 4) / 5), 0, 0, 0.9 + 0.2 * Math.random()); }
  /** A car crashed, `distance` metres from the listener. */
  crash(distance: number, side = 0): void { this.play(Math.random() < 0.5 ? 'crash1' : 'crash2', 'effects', farGain(distance, 8, 45), side, distance / 343, 0.94 + 0.12 * Math.random()); }
  /** `police`: a police car's horn is a short whoop. */
  horn(distance: number, side = 0, police = false): void { if (police && this.sounds.has('whoop')) this.play('whoop', 'effects', 0.5 * farGain(distance, 8, 45), side, 0, 0.97 + 0.06 * Math.random()); else this.play('horn', 'effects', 0.5 * farGain(distance), side); }

  // ---------------------------------------------------------------- every picture

  /** Never throws: a game without sound goes on. */
  update(dt: number): void {
    if (this.broken) return;
    try { this.mix(dt); } catch { this.giveUp(); }
  }

  private mix(dt: number): void {
    const m = this.mixer, f = this.frame, ctx = this.ctx;
    if (!m || !ctx) return;
    if (f.quiet) {
      m.silent(); m.world.to(0); this.lastGas = 0; this.airTime = 0; this.lit = false;
      this.wantEngine(f.car);
      return;
    }
    m.world.to(1);
    // Inside, the body takes the edge off everything; the engine's drone stays.
    m.walls.to(f.inside ? 0.8 : 1); m.tone.to(f.inside ? 1500 : 16000);
    m.echo?.to(ECHO.loud * f.cover);
    const v = Math.abs(f.speed), fast = Math.min(1, v / 65), l = m.loops, soak = 1 - 0.75 * f.wet;

    // ---- our car
    if (f.seat !== this.lastSeat) { this.lastSeat = f.seat; this.lastGear = f.gear; this.newRun(); }
    this.wantEngine(f.car);
    if (f.engine) m.own.set(this.engines.get(f.car), f.car, f.rpm, f.gas, f.inside ? 0.62 : 0.55); else m.own.silent();
    if (f.engine && f.gear !== this.lastGear && v > 2) this.play('knock', 'engine', f.inside ? 0.3 : 0.16);
    // Gas away at high revs: the rest burns in the exhaust.
    this.pops = Math.max(0, this.pops - dt);
    if (this.cracks.length > 0 && (f.gas > 0.3 || !f.engine)) this.hushCracks();
    if (f.engine && this.pops === 0 && this.lastGas > 0.45 && f.gas < 0.15) { this.cracks.length = 0; this.pops = this.crackle(f.car, f.rpm, 1, 0, true); }
    this.lastGear = f.gear; this.lastGas += (f.gas - this.lastGas) * Math.min(1, dt * 12);

    // (Half as loud as it began, and it grows slower towards top speed: the engine leads.)
    l.wind.volume(0.33 * fast * fast * (1 - 0.15 * fast) * (f.inside ? 0.8 : 1) * (1 - 0.55 * f.draft) * (1 - 0.35 * f.cover) + 0.22 * f.gust); l.wind.pitch((0.75 + 0.45 * fast) * (1 - 0.12 * f.draft) * (1 - 0.14 * f.cover)); // (in a tunnel the air is pushed along: softer and deeper)
    const onRoad = f.airborne ? 0 : 1;
    l.road.volume(onRoad * 0.36 * Math.min(1, v / 38) * (f.inside ? 1 : 0.6)); l.road.pitch(0.72 + 0.5 * fast);
    l.grooves.volume(onRoad * 0.6 * f.grooves * Math.min(1, v / 14) * (f.inside ? 1.1 : 0.8)); l.grooves.pitch(Math.min(2.4, Math.max(0.15, v / 30)));
    // Short of sliding they sing low and softly: one hears the grip run out before it does.
    l.squeal.volume(onRoad * soak * Math.min(1, v / 6) * Math.max(0.5 * Math.min(1, f.slide * 1.25), 0.14 * f.scrub)); l.squeal.pitch(0.76 + 0.26 * Math.min(1, f.slide * 3) + 0.1 * fast);
    l.spray.volume(onRoad * f.wet * (0.34 * Math.min(1, v / 40) + 0.3 * f.slide)); l.spray.pitch(0.85 + 0.25 * fast);
    l.scrape.volume(0.6 * f.scrape); l.scrape.pitch(0.8 + 0.4 * fast);
    if (f.airborne) this.airTime += dt; else { if (this.airTime > 0.22) this.play('bump', 'effects', Math.min(1, 0.25 + this.airTime * 0.7)); this.airTime = 0; }
    if (f.hazards && f.hazardLit !== this.lit) this.play(f.hazardLit ? 'tick' : 'tock', 'effects', f.inside ? 0.5 : 0.18);
    this.lit = f.hazards && f.hazardLit;

    // ---- weather
    l.rain.volume(f.rain * (f.inside ? 0.16 : 0.42)); l.roof.volume(f.inside ? 0.45 * f.rain : 0); l.roof.pitch(0.95 + 0.1 * fast);
    if (f.flash > 0.25 && f.strike !== this.flashed) {
      this.flashed = f.strike;
      const far = strikeDistance(f.strike), near = far < 900, odd = Math.floor(f.strike * 1000) % 2 === 0;
      this.play(near ? (odd ? 'near1' : 'near2') : odd ? 'far1' : 'far2', 'effects', f.storm * (near ? 1 : 0.85 - far / 6500), (f.strike - 0.5) * 0.8, thunderDelay(far), 0.92 + 0.16 * f.strike);
    }

    this.sirens(m, f, dt);

    // ---- others
    let loudest = 0, squealSide = 0;
    assignVoices(f.friends, this.friendIds, this.friendOrder);
    for (let i = 0; i < NEAR_FRIENDS; i++) {
      if (this.friendOrder[i] < 0) { m.friends[i].silent(); this.friendIds[i] = -1; continue; }
      const c = f.friends[this.friendOrder[i]];
      const fresh = this.friendIds[i] !== c.id;
      this.friendIds[i] = c.id; this.wantEngine(c.car);
      const d = Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z), side = this.sideOf(c.x, c.z), k = 0.6 * farGain(d, 5, 14);
      // They crackle too.
      // (How much gas they give is guessed from how they gain speed: a clear drop of it counts.)
      if (fresh) this.friendGas[i] = 0;
      this.friendPops[i] = Math.max(0, this.friendPops[i] - dt);
      if (this.friendPops[i] === 0 && this.friendGas[i] > 0.4 && this.friendGas[i] - c.gas > 0.13 && k > 0.05) this.friendPops[i] = this.crackle(c.car, c.rpm, 1.1 * k, side);
      this.friendGas[i] += (c.gas - this.friendGas[i]) * Math.min(1, dt * 3);
      m.friends[i].set(this.engines.get(c.car), c.car, c.rpm, c.gas, k, doppler(this.parting(c, d)), side, fresh);
      if (c.slide * k > loudest) { loudest = c.slide * k; squealSide = side; }
    }
    m.friendSqueal.volume(0.8 * loudest * soak); m.friendSqueal.pan(squealSide);
    assignVoices(f.traffic, this.trafficIds, this.trafficOrder);
    for (let i = 0; i < NEAR_TRAFFIC; i++) {
      const t = m.traffic[i];
      if (this.trafficOrder[i] < 0) { t.volume(0); this.trafficIds[i] = -1; continue; }
      const c = f.traffic[this.trafficOrder[i]]; let fresh = false;
      const d = Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z), own = Math.min(1, Math.hypot(c.vx, c.vz) / 24);
      if (this.trafficIds[i] !== c.id) { this.trafficIds[i] = c.id; fresh = true; }
      t.volume(own * (c.heavy ? 0.95 : 0.6) * farGain(d, 2.5, 5), fresh); t.pan(this.sideOf(c.x, c.z)); t.pitch(doppler(this.parting(c, d)) * (c.heavy ? 0.72 : 1));
    }
  }

  /** The sirens near by. Together they stay under the rest of the game, however many come. */
  private sirens(m: Mixer, f: SoundFrame, dt: number): void {
    this.sirenClock += dt;
    assignVoices(f.sirens, this.sirenIds, this.sirenOrder);
    let all = 0, own = false;
    for (let i = 0; i < NEAR_SIRENS; i++) {
      const at = this.sirenOrder[i]; if (at < 0) continue;
      const c = f.sirens[at]; if (c.heavy) own = true;
      const loud = this.sirenLoud[i] = c.heavy ? (f.inside ? OWN_SIREN.inside : OWN_SIREN.outside) * (1 - (1 - OWN_SIREN.later) * Math.min(1, Math.max(0, this.ownSiren - OWN_SIREN.after) / 4)) : sirenGain(Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z));
      all += loud * loud;
    }
    this.ownSiren = own ? this.ownSiren + dt : 0;
    const share = Math.min(1, SIRENS_AT_MOST / Math.max(0.001, Math.sqrt(all)));
    for (let i = 0; i < NEAR_SIRENS; i++) {
      const v = m.sirens[i], at = this.sirenOrder[i];
      if (at < 0) { v.silent(); this.sirenIds[i] = -1; continue; }
      const c = f.sirens[at], d = c.heavy ? 0 : Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z), fresh = this.sirenIds[i] !== c.id;
      this.sirenIds[i] = c.id;
      // (Each a little higher or lower than the next: two alike would melt into one.)
      v.set(this.sirenLoud[i] * share, yelping(this.sirenClock, c.id), (c.heavy ? 1 : doppler(this.parting(c, d))) * (0.985 + 0.0045 * c.id), c.heavy ? 0 : this.sideOf(c.x, c.z), d, fresh);
    }
  }

  /**
   * The gas was let go at `rpm`: a burst of cracks, thick at first, then single ones as the revs fall. The higher the revs,
   * the more and the louder; most of it in the sports car. Returns how long until the next burst may come, 0: none, revs too low.
   */
  private crackle(car: CarId, rpm: number, k: number, side: number, own = false): number {
    const c = CRACKLE[car], high = Math.min(1, (rpm / specOf(car).engine.redline - c.from) / (1 - c.from));
    if (!(high > 0)) return 0;
    const n = Math.round(c.least + (c.most - c.least) * high + Math.random() * 2);
    let at = 0.05 + 0.03 * Math.random();
    for (let i = 0; i < n; i++) {
      const left = 1 - i / n, which = Math.random();
      const name = which < 0.4 ? 'pop1' : which < 0.75 ? 'pop2' : 'pop3', loud = k * c.loud * (0.45 + 0.55 * left) * (0.6 + 0.4 * high) * (0.65 + 0.35 * Math.random()), rate = 0.85 + 0.4 * Math.random();
      if (own) this.crack(name, loud, at, rate); else this.play(name, 'engine', loud, side, at, rate);
      // Every now and then two come almost together.
      at += Math.random() < 0.3 ? 0.028 + 0.02 * Math.random() : (0.055 + 0.1 * Math.random()) * (1.5 - 0.5 * left);
    }
    return Math.max(0.35, at * 0.7);
  }

  /** How fast the distance to a car grows, m/s. */
  private parting(c: HeardCar, d: number): number {
    const f = this.frame;
    return d < 0.5 ? 0 : ((c.x - f.x) * (c.vx - f.vx) + (c.z - f.z) * (c.vz - f.vz)) / d;
  }
}

function toBuffer(ctx: BaseAudioContext, s: Sound): AudioBuffer {
  const b = ctx.createBuffer(s.channels.length, s.channels[0].length, RATE);
  s.channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
}
