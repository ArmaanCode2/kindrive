// How big the files that players download may get, in kB as they travel (gzip). The build stops when one is over (P8): a model
// or a package that slipped in shows at once, not as a slow first visit. Raise a number only on purpose.
export const LIMITS_KB: readonly (readonly [file: RegExp, kB: number])[] = [
  [/main-.*\.js$/, 285], [/three-.*\.js$/, 160], [/cars-.*\.js$/, 1200],
  [/(swift|fortuner|brz|porsche)Fine-.*\.js$/, 1000], [/(swift|fortuner|brz|porsche)Mid-.*\.js$/, 420], // one of them, when somebody has that car on High or Medium
  [/(jett|neon|iso|sage|gekko)-.*\.js$/, 320], // a character, when somebody in the room is one
  [/rapier-.*\.js$/, 45], [/\.wasm$/, 1250], [/\.css$/, 8], [/\.woff2$/, 20],
  [/(jolt|bench|sounds)[^/]*\.(js|css)$/, 1000], // pages of their own, no player loads them
];
/** Any other script. */
export const OTHER_KB = 25;
/** All that a first visit loads before the menu. */
export const FIRST_VISIT_KB = 2900;

/** What is too big, in words; empty: all is well. `first`: the files of the first visit. */
export function tooBig(files: Readonly<Record<string, number>>, first: readonly string[]): string[] {
  const over: string[] = [], kB = (n: number): number => Math.round(n / 1000);
  for (const [name, size] of Object.entries(files)) {
    const limit = LIMITS_KB.find(([file]) => file.test(name))?.[1] ?? (name.endsWith('.js') ? OTHER_KB : Number.POSITIVE_INFINITY);
    if (size > limit * 1000) over.push(`${name}: ${kB(size)} kB, at most ${limit}`);
  }
  const sum = first.reduce((n, name) => n + (files[name] ?? 0), 0);
  if (sum > FIRST_VISIT_KB * 1000) over.push(`the first visit: ${kB(sum)} kB, at most ${FIRST_VISIT_KB}`);
  return over;
}
