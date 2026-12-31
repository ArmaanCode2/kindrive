// Plays the game's sounds (P8). The game fills a SoundFrame for every picture; this turns it into volumes, pitches and
// sides of loops that run all the time, and plays what happens once (a crash, a click). The sounds themselves are made by a
// worker (synth.ts) when the page may first make a noise: browsers allow that only after a key or a click.
// A frame allocates nothing: every loop and its controls are made once.
import { DEFAULT_CAR, specOf, type CarId } from '../vehicle/cars';
import type { BombSound } from './bomb';
import { bandGains, doppler, engineGain, farGain, sliderGain, strikeDistance, thunderDelay, WHEEL_RADIUS } from './mix';
import { OWN_SIREN, rotorGain, sirenGain, SIRENS_AT_MOST, sirenTone, yelping, type SirenSound } from './siren';
import { BANDS, CRACKS, INLET_TURNS, RATE, SOUNDS, TAPE_RPM, TURN, TURNS, type Sound, type SoundName } from './tape';
import type { SoundJob, SoundMade } from './worker';

const TAU = 2 * Math.PI;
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
  /** The red line it is driven with and how long a shift takes, s (in a police chase not those of the car); 0: not known, then nothing holds it there. */
  redline = 0; shiftTime = 0;
  speed = 0; slide = 0; airborne = false; scrape = 0;
  /** Tyres on the grooves beside the lines, and the calm air behind another car, 0..1. */
  grooves = 0; draft = 0;
  /** Tyres working hard but not sliding, and the air of a truck we pass, 0..1. */
  scrub = 0; gust = 0;
  wet = 0; rain = 0; storm = 0; flash = 0; strike = 0;
  /** How far inside a tunnel the listener is, 0..1. */
  cover = 0;
  /** Co-pilot, a driver who sees nothing: the cars beside us and the grooves are this many times louder. */
  ears = 1;
  /** Police chase: the helicopter is there, and where; and we are the last runner (or ride with them): the sirens carry further. */
  rotor = false; rotorX = 0; rotorY = 0; rotorZ = 0; hunted = false;
  /** The finish in slow motion (game/finishShow.ts), 0..1: the world sounds far away and deep. */
  slow = 0;
  /** Pass the Bomb: how loud its fuse is, and on which side (bombHeard.ts). */
  fuse = 0; fuseSide = 0;
  /** Hazard lights of our car: on now, blinking at all. */
  hazardLit = false; hazards = false;
  readonly friends: readonly HeardCar[] = Array.from({ length: NEAR_FRIENDS }, heardCar);
  readonly traffic: readonly HeardCar[] = Array.from({ length: NEAR_TRAFFIC }, heardCar);
  /** Police cars with their siren on; `heavy`: the one we sit in. */
  readonly sirens: readonly HeardCar[] = Array.from({ length: NEAR_SIRENS }, heardCar);
  private readonly far = { friends: new Float32Array(NEAR_FRIENDS), traffic: new Float32Array(NEAR_TRAFFIC), sirens: new Float32Array(NEAR_SIRENS) };

  begin(): void {
    this.quiet = true; this.cover = this.slow = this.fuse = 0; this.rotor = this.hunted = this.inside = this.engine = this.airborne = this.hazards = this.hazardLit = false;
    this.redline = this.shiftTime = this.speed = this.slide = this.scrape = this.gas = this.grooves = this.draft = this.scrub = this.gust = 0;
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

/** Cracks in the exhaust when the gas is let go: from this share of the red line on, how many (each is one to four bangs), how loud. */
const CRACKLE: Record<CarId, { from: number; least: number; most: number; loud: number }> = {
  swift: { from: 0.45, least: 5, most: 11, loud: 0.55 }, fortuner: { from: 0.7, least: 0, most: 2, loud: 0.25 },
  brz: { from: 0.42, least: 6, most: 14, loud: 0.66 }, porsche: { from: 0.36, least: 10, most: 22, loud: 0.74 },
  m8: { from: 0.4, least: 5, most: 12, loud: 0.72 }, scorpio: { from: 0.7, least: 0, most: 2, loud: 0.25 },
  alto: { from: 0.55, least: 2, most: 6, loud: 0.42 },
  wrangler: { from: 0.5, least: 2, most: 6, loud: 0.5 },
  nano: { from: 0.38, least: 6, most: 15, loud: 0.5 },
  ferrari: { from: 0.4, least: 7, most: 16, loud: 0.68 },
  m4: { from: 0.38, least: 8, most: 18, loud: 0.7 },
  amg: { from: 0.36, least: 9, most: 20, loud: 0.78 },
};
/**
 * When the gas counts as let go: it was over `from` (followed with `follow` a second) and is under `below`; and from `back` on
 * they are on it again. For our own pedal, and for a car somebody else drives: its gas is only guessed from how it gains speed
 * (FarEngine), so it falls more slowly, and a shift or the top speed take something off it too.
 */
const PEDAL = { from: 0.45, below: 0.15, back: 0.3, follow: 12 } as const, GUESS = { from: 0.35, below: 0.2, back: 0.35, follow: 2 } as const;
/**
 * What else belongs to each car: `bark`: how much louder the power comes back after a shift; `spit`: a crack when a shift cuts
 * it; `whine`: its gear wheels (straight teeth in the racing car); `inlet`: the air it draws in; `turbo`: its whistle;
 * `seats`: loudness from the seats, where one car would be much louder than the next.
 */
const CHARACTER: Record<CarId, { bark: number; spit: number; whine: number; inlet: number; turbo: number; seats: number }> = {
  swift: { bark: 0.2, spit: 0, whine: 0.022, inlet: 0.26, turbo: 0, seats: 0.58 }, fortuner: { bark: 0.25, spit: 0, whine: 0.035, inlet: 0.22, turbo: 0.16, seats: 0.5 },
  brz: { bark: 0.35, spit: 0.3, whine: 0.024, inlet: 0.28, turbo: 0, seats: 0.54 }, porsche: { bark: 0.45, spit: 0.55, whine: 0.13, inlet: 0.32, turbo: 0, seats: 0.41 },
  m8: { bark: 0.4, spit: 0.45, whine: 0.018, inlet: 0.24, turbo: 0.1, seats: 0.5 }, scorpio: { bark: 0.25, spit: 0, whine: 0.028, inlet: 0.22, turbo: 0.2, seats: 0.5 },
  alto: { bark: 0.18, spit: 0, whine: 0.034, inlet: 0.3, turbo: 0, seats: 0.6 },
  wrangler: { bark: 0.3, spit: 0, whine: 0.055, inlet: 0.26, turbo: 0, seats: 0.52 },
  nano: { bark: 0.3, spit: 0.35, whine: 0.04, inlet: 0.24, turbo: 0, seats: 0.62 },
  ferrari: { bark: 0.4, spit: 0.45, whine: 0.05, inlet: 0.36, turbo: 0, seats: 0.46 },
  m4: { bark: 0.42, spit: 0.5, whine: 0.022, inlet: 0.27, turbo: 0.12, seats: 0.5 },
  amg: { bark: 0.5, spit: 0.6, whine: 0.12, inlet: 0.3, turbo: 0, seats: 0.42 },
};
/** How much an engine's loudness wanders. */
const BREATH = 0.25;
/** A shift cuts the power for at least so long, s: any shorter and nobody would hear it. */
const SHIFT_CUT = 0.075;
/** The limiter cuts the fuel so many times a second, from this share of the red line on (the automatic shifts before it). */
const LIMITER = { hz: 10, from: 0.99 } as const;

/** The upper end of what is heard, Hz, in slow motion (0..1). */
const muffled = (hz: number, slow: number): number => (slow > 0 ? hz * (480 / hz) ** slow : hz);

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

/** Quieter than this is silence; a loop is taken out of the mix below it. */
const HUSH = 0.0021;

/** One track of a tape: wired up only while it is heard. */
class Track {
  private readonly out: GainNode; private readonly gain: Dial;
  private wired = false; private idle = 0;
  constructor(ctx: BaseAudioContext, split: AudioNode, at: number, private readonly to: AudioNode) {
    this.out = ctx.createGain(); this.out.gain.value = 0; split.connect(this.out, at); this.gain = new Dial(ctx, this.out.gain, 0.012, 0.004);
  }
  volume(k: number): void {
    if (k > 0.004) { this.idle = 0; if (!this.wired) { this.out.connect(this.to); this.wired = true; } } else if (this.wired && ++this.idle > 20) { this.out.disconnect(); this.wired = false; }
    this.gain.to(k > 0.004 ? k : 0);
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
  /** Where the source goes in, and its tracks (a tape with several: tape.ts). */
  private readonly into: AudioNode; private readonly tracks: Track[] = [];
  constructor(private readonly ctx: BaseAudioContext, to: AudioNode, sided = false, private readonly soft = 0.06, tracks = 0) {
    this.into = this.out = ctx.createGain(); this.out.gain.value = 0;
    if (tracks > 0) {
      const split = this.into = ctx.createChannelSplitter(tracks);
      for (let i = 0; i < tracks; i++) this.tracks.push(new Track(ctx, split, i, this.out));
    }
    this.gain = new Dial(ctx, this.out.gain, soft, 0.002);
    if (sided && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); this.side = new Dial(ctx, p.pan, 0.08, 0.02); this.out.connect(p); p.connect(to); } else this.out.connect(to);
  }
  get playing(): boolean { return this.inMix; }
  /** `from`: where in it to begin, s; `at`: when, by the sound card's time (it is quiet until then). */
  play(buffer: AudioBuffer, from = Math.random() * buffer.duration, at = this.ctx.currentTime): void {
    const old = this.source;
    if (old) { if (this.inMix) { this.hush(); this.endsAt = this.quietUntil; old.onended = () => old.disconnect(); old.stop(this.endsAt); } else { old.stop(); old.disconnect(); } }
    const s = this.source = this.ctx.createBufferSource();
    s.buffer = buffer; s.loop = true; s.loopEnd = buffer.duration; this.inMix = false; s.start(Math.max(at, this.endsAt), from);
    this.quietUntil = Math.max(this.quietUntil, at); // (it comes up from silence: open before it runs, it would begin in the middle of a wave, a knock)
    this.rate = new Dial(this.ctx, s.playbackRate, this.soft, 0.0015); this.newPitch = true;
  }
  /** A tape of an engine: its next round begins somewhere else in its first half. Whole turns only, so it stays in step with the others. */
  hop(turns: number): void { if (this.source) this.source.loopStart = (Math.floor(Math.random() * turns * 0.5) * TURN) / RATE; }
  /** `fresh`: this is another car now, so out of silence. */
  volume(k: number, fresh = false): void {
    if (k > 0.002) { this.idle = 0; if (!this.inMix && this.source) { this.source.connect(this.into); this.inMix = true; } } else if (this.inMix && ++this.idle > 60) { this.source!.disconnect(); this.inMix = false; }
    if (fresh) this.hush();
    if (!this.hushed) this.gain.to(k > 0.002 ? k : 0);
  }
  /** How much of each track is heard. */
  mix(shares: Float32Array): void { for (let i = 0; i < this.tracks.length; i++) this.tracks[i].volume(shares[i]); }
  // (Pitch and side of the other car come when the silence is over, and at once: a glide would be heard as the sound comes up.)
  pitch(rate: number): void { if (this.hushed) return; if (this.newPitch) { this.newPitch = false; this.rate?.jump(rate); } else this.rate?.to(rate); }
  pan(side: number): void { if (this.hushed) return; if (this.newSide) { this.newSide = false; this.side?.jump(side); } else this.side?.to(side); }
  private get hushed(): boolean { return this.ctx.currentTime < this.quietUntil; }
  private hush(): void { this.gain.cut(); this.quietUntil = Math.max(this.quietUntil, this.ctx.currentTime + CUT); this.newPitch = this.newSide = true; }
}

/** What there is of one engine; `count`: how many of its ENGINE_PARTS have come. */
interface EngineSounds { gas: AudioBuffer; off: AudioBuffer; inlet: AudioBuffer; cracks: AudioBuffer[]; count: number }
const ENGINE_PARTS = BANDS * 3 + CRACKS;

/** One engine: its exhaust with the throttle open and, for our own car, with it shut, and its inlet. */
class EngineVoice {
  private readonly gas: Loop; private readonly off: Loop | null; private readonly inlet: Loop | null;
  private readonly share = new Float32Array(BANDS);
  private car: CarId | null = null;
  /** No engine turns quite evenly: how far it is from the revs it should have. */
  private sway = 0;
  /** Nor does it push equally hard: a little louder and softer from one moment to the next, or one would hear where the tape begins anew. */
  private breath = 0; private calls = 0;
  constructor(private readonly ctx: BaseAudioContext, to: AudioNode, bay: AudioNode | null) {
    this.gas = new Loop(ctx, to, bay === null, 0.02, BANDS);
    this.off = bay && new Loop(ctx, to, false, 0.02, BANDS);
    this.inlet = bay && new Loop(ctx, bay, false, 0.02, BANDS);
  }
  /** `load`: how hard it pulls, 0..1. Loudness `k`, and `air` that of the inlet; `bend`: pitch of something that moves; `side` -1..1; `fresh`: another car than a moment ago. */
  set(sounds: EngineSounds | undefined, car: CarId, rpm: number, load: number, k: number, air = 0, bend = 1, side = 0, fresh = false): void {
    if (!sounds || sounds.count < ENGINE_PARTS) { this.silent(); return; }
    if (car !== this.car || (this.off && !this.gas.playing)) {
      // All at the same place of the turn, and at the same moment, a little ahead, when all are wired up: what they have in
      // common would else add up on one day and cancel out on the next. After a silence too: they stood still in it.
      const from = (Math.floor(Math.random() * INLET_TURNS) * TURN) / RATE, at = this.ctx.currentTime + CUT + 0.03;
      this.car = car; this.gas.play(sounds.gas, from, at); this.off?.play(sounds.off, from, at); this.inlet?.play(sounds.inlet, from, at);
    }
    bandGains(car, rpm, this.share);
    this.breath += (Math.random() - 0.5) * 0.9 - this.breath * 0.5;
    if (++this.calls % 40 === 0) { this.gas.hop(TURNS); this.off?.hop(TURNS); this.inlet?.hop(INLET_TURNS); } // (no round is as long as the last, or its pattern would be heard at a steady speed)
    const open = Math.min(1, Math.max(0, load)), loud = k * engineGain(car, rpm, open) * (1 + BREATH * this.breath), slow = Math.min(1, 1500 / Math.max(1, rpm));
    this.sway += (Math.random() - 0.5) * 0.3 - this.sway * 0.12;
    const rate = (rpm / TAPE_RPM) * bend * (1 + this.sway * (0.004 + 0.012 * slow * slow));
    // (None of the three leaves the mix alone, however quiet: some browsers stop a loop there, and it would be out of step.)
    this.gas.volume(this.off ? Math.max(HUSH, loud * open ** 0.6) : loud, fresh); this.gas.pitch(rate); this.gas.pan(side); this.gas.mix(this.share);
    if (this.off) { this.off.volume(Math.max(HUSH, loud * (1 - open) ** 0.8), fresh); this.off.pitch(rate); this.off.mix(this.share); }
    if (this.inlet) { this.inlet.volume(Math.max(HUSH, air * loud * open), fresh); this.inlet.pitch(rate); this.inlet.mix(this.share); }
  }
  silent(): void { this.gas.volume(0); this.off?.volume(0); this.inlet?.volume(0); }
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
  /** What is under the bonnet of our own car: not behind the walls, as the exhaust is, but right before the feet. */
  readonly bayVolume: Dial; readonly bayTone: Dial; readonly whine: Loop; readonly final: Loop; readonly turbo: Loop;
  readonly own: EngineVoice; readonly friends: EngineVoice[]; readonly friendSqueal: Loop; readonly traffic: Loop[]; readonly sirens: SirenVoice[]; readonly rotor: Loop;
  /** The fuse of the bomb: there is none before its sound has come. */
  fuse: Loop | null = null;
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
    const bay = ctx.createBiquadFilter(), bayOut = gain(world); bay.type = 'lowpass'; bay.frequency.value = 9000; bay.Q.value = 0.5; bay.connect(bayOut);
    this.bayVolume = new Dial(ctx, bayOut.gain, 0.03, 0.001); this.bayTone = new Dial(ctx, bay.frequency, 0.08, 30);
    this.whine = new Loop(ctx, bay, false, 0.03); this.final = new Loop(ctx, bay, false, 0.03); this.turbo = new Loop(ctx, bay, false, 0.05);
    this.own = new EngineVoice(ctx, this.engine, bay);
    this.friends = Array.from({ length: NEAR_FRIENDS }, () => new EngineVoice(ctx, this.engine, null));
    this.traffic = Array.from({ length: NEAR_TRAFFIC }, () => new Loop(ctx, this.effects, true, 0.05));
    this.friendSqueal = new Loop(ctx, this.effects, true);
    this.sirens = Array.from({ length: NEAR_SIRENS }, () => new SirenVoice(ctx, this.effects));
    this.rotor = new Loop(ctx, this.effects);
    for (const name of WORLD_LOOPS) this.loops[name] = new Loop(ctx, name === 'roof' ? roof : this.effects);
  }
  readonly roofVolume: Dial;

  /** Gear wheels and turbo of our own car. */
  bay(whine: number, final: number, turbo: number): void { this.whine.volume(whine); this.final.volume(final); this.turbo.volume(turbo); }

  /** Every loop of the world fades out, and leaves the mix after a while. */
  silent(): void {
    this.own.silent(); this.bay(0, 0, 0);
    for (const f of this.friends) f.silent();
    for (const t of this.traffic) t.volume(0);
    for (const s of this.sirens) s.silent();
    this.rotor.volume(0); this.fuse?.volume(0);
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
  private readonly sounds = new Map<SoundName | SirenSound | BombSound, AudioBuffer>();
  private readonly engines = new Map<CarId, EngineSounds>();
  private readonly asked = new Set<CarId>();
  private volumes: Volumes = { master: 1, engine: 0.8, effects: 0.8, ui: 0.6 };
  private lastGear = 1; private lastGas = 0; private airTime = 0; private lit = false; private flashed = Number.NaN; private pops = 0; private lastSeat = -1;
  /** Cracks still to come: of our own car, then of each friend's voice. */
  private readonly cracks: { s: AudioBufferSourceNode; at: number }[][] = Array.from({ length: 1 + NEAR_FRIENDS }, () => []); private lastCrack = 0;
  /** Our own engine: how hard it pulls, how long the power is cut yet, how much louder it comes back, where the limiter is in its beat, how fast the turbo turns. */
  private load = 0; private cut = 0; private kick = 0; private beat = 0; private spool = 0;
  private readonly friendGas = new Float32Array(NEAR_FRIENDS); private readonly friendPops = new Float32Array(NEAR_FRIENDS);
  private readonly trafficIds = new Int32Array(NEAR_TRAFFIC).fill(-1); private readonly trafficOrder = new Int8Array(NEAR_TRAFFIC);
  private readonly sirenIds = new Int32Array(NEAR_SIRENS).fill(-1); private readonly sirenOrder = new Int8Array(NEAR_SIRENS); private readonly sirenLoud = new Float32Array(NEAR_SIRENS);
  private sirensAsked = false; private bombAsked = false; private sirenClock = 0; private ownSiren = 0;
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
  engineReady(car: CarId): boolean { return this.engines.get(car)?.count === ENGINE_PARTS; }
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
  newRun(): void { this.airTime = this.lastGas = this.load = this.cut = this.kick = this.spool = 0; for (let v = 0; v < this.cracks.length; v++) this.hushCracks(v); }

  /** No sound in this browser: not tried again with every key. */
  private giveUp(): void {
    this.broken = true;
    try { void this.ctx?.close?.().catch(() => {}); this.worker?.terminate(); } catch { /* gone either way */ }
    this.ctx = null; this.mixer = null; this.worker = null;
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    const m = this.mixer; if (!m) return;
    m.master.to(sliderGain(v.master)); m.engineVolume.to(sliderGain(v.engine)); m.bayVolume.to(sliderGain(v.engine)); m.effectsVolume.to(sliderGain(v.effects)); m.roofVolume.to(sliderGain(v.effects)); m.uiVolume.to(sliderGain(v.ui));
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

  /** There will be a bomb: the same for its sounds. */
  wantBomb(): void {
    if (!this.worker || this.bombAsked) return;
    this.bombAsked = true; this.ask({ bomb: true });
  }

  private ask(job: SoundJob): void { this.worker?.postMessage(job); }
  private setHidden(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend().catch(() => {}); else void this.ctx.resume().catch(() => {});
  }

  private take(made: SoundMade): void {
    const ctx = this.ctx, m = this.mixer; if (!ctx || !m) return;
    if ('name' in made) {
      const buffer = toBuffer(ctx, made.sound);
      this.sounds.set(made.name, buffer);
      if (made.name === 'passing') for (const t of m.traffic) t.play(buffer);
      else if (made.name === 'wail' || made.name === 'yelp') for (const s of m.sirens) s[made.name].play(buffer);
      else if (made.name === 'rotor') m.rotor.play(buffer);
      else if (made.name === 'bombFuse') (m.fuse = new Loop(ctx, m.effects, true)).play(buffer);
      else if (made.name === 'whine') { m.whine.play(buffer); m.final.play(buffer); } else if (made.name === 'turbo') m.turbo.play(buffer);
      else if (made.name in m.loops) { m.loops[made.name as WorldLoop].play(buffer); if (made.name === 'squeal') m.friendSqueal.play(buffer); }
      return;
    }
    let e = this.engines.get(made.engine);
    if (!e) this.engines.set(made.engine, (e = { gas: ctx.createBuffer(BANDS, TURN * TURNS, RATE), off: ctx.createBuffer(BANDS, TURN * TURNS, RATE), inlet: ctx.createBuffer(BANDS, TURN * INLET_TURNS, RATE), cracks: [], count: 0 }));
    if (made.part === 'crack') e.cracks[made.at] = toBuffer(ctx, made.sound); else e[made.part].copyToChannel(made.sound.channels[0] as Float32Array<ArrayBuffer>, made.at);
    e.count++;
  }

  // ---------------------------------------------------------------- what happens once

  /** Play a sound now, or `after` seconds. `gain` 0..1, `side` -1..1. Silent until there is sound. */
  play(name: SoundName | SirenSound | BombSound, bus: Bus = 'effects', gain = 1, side = 0, after = 0, rate = 1): void {
    if (this.broken || !Number.isFinite(gain + side + after + rate)) return;
    try { this.once(this.sounds.get(name), bus, gain, side, after, rate); } catch { this.giveUp(); }
  }
  /** A crack in the exhaust of a car in `after` seconds, another one than the last. `voice`: whose it is (`cracks`), so that it can be taken back; left out: it cannot. */
  private crack(car: CarId, gain: number, side: number, after: number, voice = -1): void {
    const list = this.engines.get(car)?.cracks, n = list?.length ?? 0; if (!list || n < 2) return;
    this.lastCrack = (this.lastCrack + 1 + Math.floor(Math.random() * (n - 1))) % n;
    // (Hardly another speed: a crack that is higher one time and lower the next sounds like a drop of water.)
    const s = this.once(list[this.lastCrack], 'engine', gain, side, after, 0.95 + 0.1 * Math.random());
    if (s && voice >= 0) this.cracks[voice].push({ s, at: this.ctx!.currentTime + after });
  }
  /** The car is on the gas again, wrecked or gone: what has not cracked yet does not. */
  private hushCracks(voice: number): void {
    const list = this.cracks[voice]; if (list.length === 0) return;
    const now = this.ctx?.currentTime ?? 0;
    for (const c of list) if (c.at > now) c.s.stop();
    list.length = 0;
  }
  private once(buffer: AudioBuffer | undefined, bus: Bus, gain: number, side: number, after: number, rate: number): AudioBufferSourceNode | null {
    const ctx = this.ctx, m = this.mixer;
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
      m.silent(); m.world.to(0); this.newRun(); this.lit = false;
      this.wantEngine(f.car);
      return;
    }
    m.world.to(1);
    // Inside, the body takes the edge off everything; the engine's drone stays.
    // (In slow motion everything is as if under water.)
    m.walls.to((f.inside ? 0.8 : 1) * (1 - 0.3 * f.slow)); m.tone.to(muffled(f.inside ? 1500 : 16000, f.slow)); m.bayTone.to(muffled(f.inside ? 3600 : 9000, f.slow));
    m.echo?.to(ECHO.loud * f.cover);
    const v = Math.abs(f.speed), fast = Math.min(1, v / 65), l = m.loops, soak = 1 - 0.75 * f.wet;

    // ---- our car
    if (f.seat !== this.lastSeat) { this.lastSeat = f.seat; this.lastGear = f.gear; this.newRun(); }
    this.wantEngine(f.car);
    this.drive(m, f, dt, v);
    // Gas away at high revs: the rest burns in the exhaust.
    const foot = f.seat < 0 ? PEDAL : GUESS;
    this.pops = Math.max(0, this.pops - dt);
    if (f.gas > foot.back || !f.engine) this.hushCracks(0);
    if (f.engine && this.pops === 0 && this.lastGas > foot.from && f.gas < foot.below) this.pops = this.crackle(f.car, f.rpm, 1, 0, 0);
    this.lastGear = f.gear; this.lastGas += (f.gas - this.lastGas) * Math.min(1, dt * foot.follow);

    // (Half as loud as it began, and it grows slower towards top speed: the engine leads.)
    l.wind.volume(0.33 * fast * fast * (1 - 0.15 * fast) * (f.inside ? 0.8 : 1) * (1 - 0.55 * f.draft) * (1 - 0.35 * f.cover) + 0.22 * f.gust); l.wind.pitch((0.75 + 0.45 * fast) * (1 - 0.12 * f.draft) * (1 - 0.14 * f.cover)); // (in a tunnel the air is pushed along: softer and deeper)
    const onRoad = f.airborne ? 0 : 1;
    l.road.volume(onRoad * 0.36 * Math.min(1, v / 38) * (f.inside ? 1 : 0.6)); l.road.pitch(0.72 + 0.5 * fast);
    l.grooves.volume(onRoad * 0.6 * f.ears * f.grooves * Math.min(1, v / 14) * (f.inside ? 1.1 : 0.8)); l.grooves.pitch(Math.min(2.4, Math.max(0.15, v / 30)));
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
    m.rotor.volume(f.rotor ? rotorGain(Math.hypot(f.rotorX - f.x, f.rotorY - f.y, f.rotorZ - f.z)) * (1 - 0.75 * f.cover) : 0);
    if (f.rotor) m.rotor.pan(0.7 * this.sideOf(f.rotorX, f.rotorZ));
    if (m.fuse) { m.fuse.volume(f.fuse); m.fuse.pan(f.fuseSide); }

    // ---- others
    let loudest = 0, squealSide = 0;
    assignVoices(f.friends, this.friendIds, this.friendOrder);
    for (let i = 0; i < NEAR_FRIENDS; i++) {
      if (this.friendOrder[i] < 0) { m.friends[i].silent(); this.hushCracks(i + 1); this.friendIds[i] = -1; continue; }
      const c = f.friends[this.friendOrder[i]];
      const fresh = this.friendIds[i] !== c.id;
      this.friendIds[i] = c.id; this.wantEngine(c.car);
      const d = Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z), side = this.sideOf(c.x, c.z), k = 0.6 * farGain(d, 5, 14);
      // They crackle too.
      if (fresh) this.friendGas[i] = 0;
      if (fresh || c.gas > GUESS.back) this.hushCracks(i + 1);
      this.friendPops[i] = Math.max(0, this.friendPops[i] - dt);
      if (this.friendPops[i] === 0 && this.friendGas[i] > GUESS.from && c.gas < GUESS.below && k > 0.05) this.friendPops[i] = this.crackle(c.car, c.rpm, 1.1 * k, side, i + 1);
      this.friendGas[i] += (c.gas - this.friendGas[i]) * Math.min(1, dt * GUESS.follow);
      m.friends[i].set(this.engines.get(c.car), c.car, c.rpm, c.gas * 1.3, k, 0, doppler(this.parting(c, d)), side, fresh);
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
      t.volume(own * (c.heavy ? 0.95 : 0.6) * farGain(d, 2.5, 5) * f.ears, fresh); t.pan(this.sideOf(c.x, c.z)); t.pitch(doppler(this.parting(c, d)) * (c.heavy ? 0.72 : 1));
    }
  }

  /** Our own engine: not the pedal is heard but what the engine does with it, so also a shift, the limiter, the turbo that comes late. */
  private drive(m: Mixer, f: SoundFrame, dt: number, v: number): void {
    // (No whine of gears round an engine that is not made yet.)
    if (!f.engine || !this.engineReady(f.car)) { m.own.silent(); m.bay(0, 0, 0); this.load = this.cut = this.kick = this.spool = 0; return; }
    const e = specOf(f.car).engine, c = CHARACTER[f.car], turn = Math.min(1, f.rpm / e.redline) || 0, up = f.gear > this.lastGear && this.lastGear > 0;
    if (f.gear !== this.lastGear && v > 2) {
      const wait = up && f.gas > 0.3 ? Math.max(SHIFT_CUT, f.shiftTime || e.shiftTime) : 0;
      if (wait > 0) { this.cut = wait; if (c.spit > 0 && turn > 0.6) this.crack(f.car, c.spit * (0.4 + 0.6 * turn) * (0.75 + 0.25 * Math.random()), 0, 0.012); }
      this.play('knock', 'engine', f.inside ? 0.34 : 0.18, 0, wait); // (the wheels of the gear meet when it is in)
    }
    let pull = f.gas;
    if (this.cut > 0) { this.cut -= dt; pull = 0; if (this.cut <= 0) this.kick = f.gas; }
    if (f.redline > 0 && f.rpm > LIMITER.from * f.redline && f.gas > 0.5) { this.beat = (this.beat + dt * LIMITER.hz) % 1; if (this.beat > 0.5) pull = 0; else if (this.beat < dt * LIMITER.hz && Math.random() < 0.5) this.crack(f.car, c.spit * 0.6, 0, 0); }
    this.load += (pull - this.load) * Math.min(1, dt * (pull < this.load ? 45 : 35)); this.kick *= Math.max(0, 1 - dt * 7);
    // (No fuel at an open throttle: nothing but air goes through. Quieter than an engine that brakes.)
    const bark = pull < f.gas ? 0.5 : 1 + c.bark * this.kick, near = f.inside ? 1.3 : 1;
    m.own.set(this.engines.get(f.car), f.car, f.rpm, this.load, (f.inside ? c.seats : 0.55) * bark, (c.inlet * near) / 0.55);
    // The teeth of the gear that is in, and those of the axle, which only follows the road.
    const whine = c.whine * near * (0.35 + 0.65 * this.load);
    this.spool += (this.load * (0.2 + 0.8 * turn) - this.spool) * Math.min(1, dt * 2.6);
    m.bay(whine * turn * Math.min(1, v / 5), whine * 0.8 * Math.min(1, v / 30), c.turbo * near * this.spool ** 1.5);
    m.whine.pitch((f.rpm / 60) * (0.0125 + 0.0032 * Math.max(1, f.gear))); m.final.pitch((v / (TAU * WHEEL_RADIUS)) * 0.041); m.turbo.pitch(0.45 + 0.75 * this.spool);
  }

  /** The sirens near by. Together they stay under the rest of the game, however many come. */
  private sirens(m: Mixer, f: SoundFrame, dt: number): void {
    this.sirenClock += dt;
    assignVoices(f.sirens, this.sirenIds, this.sirenOrder);
    let all = 0, own = false;
    for (let i = 0; i < NEAR_SIRENS; i++) {
      const at = this.sirenOrder[i]; if (at < 0) continue;
      const c = f.sirens[at]; if (c.heavy) own = true;
      const loud = this.sirenLoud[i] = c.heavy ? (f.inside ? OWN_SIREN.inside : OWN_SIREN.outside) * (1 - (1 - OWN_SIREN.later) * Math.min(1, Math.max(0, this.ownSiren - OWN_SIREN.after) / 4)) : sirenGain(Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z), f.hunted);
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
  private crackle(car: CarId, rpm: number, k: number, side: number, voice: number): number {
    if (!this.engineReady(car)) return 0;
    const c = CRACKLE[car], high = Math.min(1, (rpm / specOf(car).engine.redline - c.from) / (1 - c.from));
    if (!(high > 0)) return 0;
    const n = Math.round(c.least + (c.most - c.least) * high + Math.random() * 2);
    let at = 0.05 + 0.03 * Math.random();
    for (let i = 0; i < n; i++) {
      const left = 1 - i / n;
      this.crack(car, k * c.loud * (0.45 + 0.55 * left) * (0.6 + 0.4 * high) * (0.55 + 0.45 * Math.random()), side, at, voice);
      // In clusters, as cylinders miss one after the other, with pauses between them that grow longer.
      at += Math.random() < 0.72 ? 0.026 + 0.045 * Math.random() : (0.1 + 0.17 * Math.random()) * (1.5 - 0.5 * left);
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
