// How big the files that players download may get, in kB as they travel (gzip). The build stops when one is over (P8): a model
// or a package that slipped in shows at once, not as a slow first visit. Raise a number only on purpose.
import { CAR_IDS } from '../src/vehicle/cars';

const anyCar = CAR_IDS.join('|');
/** The simple version of a player's car: the one that is chosen loads with the menu, the others behind it. */
const SIMPLE = new RegExp(`(^|/)(${anyCar})-[^/]*\\.js$`);
/** The two cars with pictures on them (src/render/skins): their shapes say for each point where it lies on a picture, which takes about half as much again; and their pictures. */
const PICTURED = 'm4|amg';
export const LIMITS_KB: readonly (readonly [file: RegExp, kB: number])[] = [
  [new RegExp(`(^|/)(${PICTURED})-[^/]*\\.js$`), 300], [new RegExp(`(${PICTURED})Mid-.*\\.js$`), 650], [new RegExp(`(${PICTURED})Fine-.*\\.js$`), 1500], [/livery-.*\.webp$/, 1350], [/\.webp$/, 500],
  [/main-.*\.js$/, 300], [/worldShading-.*\.js$/, 35], [/three-.*\.js$/, 160], [/cars-.*\.js$/, 560], [SIMPLE, 175],
  [new RegExp(`(${anyCar})Fine-.*\\.js$`), 1000], [new RegExp(`(${anyCar})Mid-.*\\.js$`), 420], // one of them, when somebody has that car on High or Medium
  [/(jett|neon|iso|sage|gekko)-.*\.js$/, 320], [/hand-.*\.js$/, 30], // a character, when somebody in the room is one, and the hand they share
  [/makerWorker-.*\.js$/, 80], // it makes those two beside the page (Medium and High)
  [/multiplayer-.*\.js$/, 45], // what only rooms need: behind the menu, or at once with a room's link
  [/rapier-.*\.js$/, 45], [/\.wasm$/, 1250], [/\.css$/, 8], [/\.woff2$/, 20],
  [/(jolt|bench|sounds)[^/]*\.(js|css)$/, 1000], // pages of their own, no player loads them
];
/** The main file, and the one with the light that the build takes out of it since files that load late ask for it: as big as the main file alone may be (the owner's limit). */
const MAIN = /(main|worldShading)-.*\.js$/, MAIN_KB = 300;
/** Any other script. */
export const OTHER_KB = 25;
/** All that a first visit loads before the menu (the owner's limit is 3 MB). Who comes back with the M4 or the AMG GT chosen but nothing kept by the browser loads its small pictures, too: 0.1 and 0.8 MB, not counted here. */
export const FIRST_VISIT_KB = 2500;

/** The size of a first visit, bytes: the files the page names (`first`), and the biggest car one can have chosen, which only the page itself knows. */
export const firstVisitSize = (files: Readonly<Record<string, number>>, first: readonly string[]): number =>
  first.reduce((n, name) => n + (files[name] ?? 0), 0) + Math.max(0, ...Object.entries(files).filter(([name]) => SIMPLE.test(name)).map(([, size]) => size));

/** What is too big, in words; empty: all is well. `first`: the files of the first visit. */
export function tooBig(files: Readonly<Record<string, number>>, first: readonly string[]): string[] {
  const over: string[] = [], kB = (n: number): number => Math.round(n / 1000);
  for (const [name, size] of Object.entries(files)) {
    const limit = LIMITS_KB.find(([file]) => file.test(name))?.[1] ?? (name.endsWith('.js') ? OTHER_KB : Number.POSITIVE_INFINITY);
    if (size > limit * 1000) over.push(`${name}: ${kB(size)} kB, at most ${limit}`);
  }
  const main = Object.entries(files).reduce((n, [name, size]) => n + (MAIN.test(name) ? size : 0), 0), sum = firstVisitSize(files, first);
  if (main > MAIN_KB * 1000) over.push(`the main file and its light: ${kB(main)} kB, at most ${MAIN_KB}`);
  if (sum > FIRST_VISIT_KB * 1000) over.push(`the first visit: ${kB(sum)} kB, at most ${FIRST_VISIT_KB}`);
  return over;
}
