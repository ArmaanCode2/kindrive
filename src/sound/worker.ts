// Makes the sounds beside the page (synth.ts), so that nothing on screen waits for them.
import { makeSiren, SIREN_SOUNDS, type SirenSound } from './siren';
import { BANDS, bandRpm, engineLoop, makeSound, type Sound, type SoundName } from './synth';
import { CAR_IDS, type CarId } from '../vehicle/cars';

export type SoundJob = { engine: CarId } | { sounds: readonly SoundName[] } | { sirens: true };
/** `engine` loops: `band` from idle up, `gas` with the throttle open. */
export type SoundMade = { sound: Sound; name: SoundName | SirenSound } | { sound: Sound; engine: CarId; band: number; gas: boolean };

const port = self as unknown as { onmessage: ((e: MessageEvent<SoundJob>) => void) | null; postMessage(m: SoundMade, transfer: Transferable[]): void };
const send = (m: SoundMade): void => port.postMessage(m, m.sound.channels.map((c) => c.buffer as ArrayBuffer));

port.onmessage = ({ data }) => {
  if ('sounds' in data) { for (const name of data.sounds) send({ sound: makeSound(name), name }); return; }
  if ('sirens' in data) { for (const name of SIREN_SOUNDS) send({ sound: makeSiren(name), name }); return; }
  if (!CAR_IDS.includes(data.engine)) return;
  for (let band = 0; band < BANDS; band++) for (const gas of [true, false]) send({ sound: engineLoop(data.engine, bandRpm(data.engine, band), gas), engine: data.engine, band, gas });
};
