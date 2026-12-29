// Makes the sounds beside the page (synth.ts), so that nothing on screen waits for them.
import { BOMB_SOUNDS, makeBombSound, type BombSound } from './bomb';
import { makeSiren, SIREN_SOUNDS, type SirenSound } from './siren';
import { crack, exhaustTrack, inletTrack } from './engine';
import { makeSound } from './synth';
import { BANDS, CRACKS, type Sound, type SoundName } from './tape';
import { CAR_IDS, type CarId } from '../vehicle/cars';

export type SoundJob = { engine: CarId } | { sounds: readonly SoundName[] } | { sirens: true } | { bomb: true };
/** Of an engine: the track of band `at` on the tape of its exhaust with the throttle open or shut, or of its inlet; or one of its cracks. */
export type EnginePart = 'gas' | 'off' | 'inlet' | 'crack';
export type SoundMade = { sound: Sound; name: SoundName | SirenSound | BombSound } | { sound: Sound; engine: CarId; part: EnginePart; at: number };

const port = self as unknown as { onmessage: ((e: MessageEvent<SoundJob>) => void) | null; postMessage(m: SoundMade, transfer: Transferable[]): void };
const send = (m: SoundMade): void => port.postMessage(m, m.sound.channels.map((c) => c.buffer as ArrayBuffer));

port.onmessage = ({ data }) => {
  if ('sounds' in data) { for (const name of data.sounds) send({ sound: makeSound(name), name }); return; }
  if ('sirens' in data) { for (const name of SIREN_SOUNDS) send({ sound: makeSiren(name), name }); return; }
  if ('bomb' in data) { for (const name of BOMB_SOUNDS) send({ sound: makeBombSound(name), name }); return; }
  if (!CAR_IDS.includes(data.engine)) return;
  const id = data.engine, part = (part: EnginePart, at: number, sound: Sound): void => send({ sound, engine: id, part, at }), track = (x: Float32Array): Sound => ({ channels: [x], loop: true });
  for (let i = 0; i < CRACKS; i++) part('crack', i, crack(id, i));
  for (let i = 0; i < BANDS; i++) { part('gas', i, track(exhaustTrack(id, i, true))); part('off', i, track(exhaustTrack(id, i, false))); part('inlet', i, track(inletTrack(id, i))); }
};
