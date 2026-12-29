// The round dial of the display: revs round the edge, the gear in the ring in the middle, the two aids above it and the speed in big
// slanted digits. Drawn in code: the face is made once for each redline, after that only the needle turns. Pure.

/** Where nought is and how far it goes round, degrees from the top. */
const FROM = -148.5, ROUND = 238.5;
/** The needle in half degrees, made once: it moves in most pictures. */
export const NEEDLE_STEPS = ROUND * 2;
export const NEEDLE: readonly string[] = Array.from({ length: NEEDLE_STEPS + 1 }, (_, i) => `rotate(${FROM + i / 2}deg)`);
/** Rim, the inner end of its lines, and the numbers. */
const RIM = 120, LINE = 111, NUMBERS = 98;
/** Between two pieces of the rim, degrees. */
const GAP = 2.2;

/** The last number on the dial, in thousands: a little red is always to be seen. */
export const dialTop = (redline: number): number => Math.ceil(redline / 1000 + 0.4);
/** Where the needle stands: which of NEEDLE. */
export const needleAt = (rpm: number, top: number): number => Math.round(Math.min(1, Math.max(0, rpm / (top * 1000))) * NEEDLE_STEPS);

const at = (r: number, deg: number): string => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
const arc = (r: number, a: number, b: number): string => `A${r} ${r} 0 0 ${b > a ? 1 : 0} ${at(r, b)}`;

/** Rim, lines and numbers for an engine whose red starts at `redline`. */
export function dialFace(redline: number): string {
  const top = dialTop(redline), step = ROUND / top, red = FROM + (redline / 1000) * step;
  let rim = '', hot = '', numbers = '';
  for (let k = 0; k <= top; k++) {
    const a = FROM + k * step, over = k * 1000 >= redline, line = `M${at(LINE, a)}L${at(RIM, a)}`;
    numbers += `<text class="${over ? 'red' : ''}" transform="translate(${at(NUMBERS, a)}) skewX(-9)" y="5">${k}</text>`;
    if (k === top) { hot += line; break; }
    const b = a + step - GAP;
    if (over) hot += line + arc(RIM, a, b);
    else if (red >= b) rim += line + arc(RIM, a, b);
    else { rim += line + arc(RIM, a, Math.max(a, red - GAP)); hot += `M${at(RIM, red)}${arc(RIM, red, b)}`; }
  }
  return `<path d="${rim}"/><path class="red" d="${hot}"/>${numbers}`;
}

/** One of the two aids: a piece of a ring from `a` to `b` degrees. */
const aid = (name: string, a: number, b: number): string =>
  `<g class="aid"><path d="M${at(45, a)}L${at(67, a)}${arc(67, a, b)}L${at(45, b)}${arc(45, b, a)}Z"/><text transform="rotate(${(a + b) / 2}) translate(0 -52)">${name}</text></g>`;

/** All of it. (Fixed text: nothing a player has written gets in here.) */
export const DIAL = `<svg viewBox="-125 -125 250 250" aria-hidden="true">
<radialGradient id="dial-back"><stop offset="0" stop-color="#070a0e" stop-opacity=".62"/><stop offset=".8" stop-color="#070a0e" stop-opacity=".42"/><stop offset="1" stop-color="#070a0e" stop-opacity="0"/></radialGradient>
<circle r="125" fill="url(#dial-back)"/><g class="dial-face"></g>${aid('TCR', -36, -1.5)}${aid('ABS', 1.5, 36)}
<circle class="dial-ring" r="28"/><text class="dial-gear" transform="skewX(-9) scale(.82 1)" y="13">1</text>
<text class="dial-unit" transform="translate(121 40) skewX(-9) scale(.86 1)">KM/H</text><text class="dial-speed" transform="translate(119 115) skewX(-9) scale(.72 1)">0</text>
</svg><i class="dial-needle"></i>`;
