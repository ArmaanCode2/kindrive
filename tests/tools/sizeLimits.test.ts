import { describe, expect, it } from 'vitest';
import { FIRST_VISIT_KB, firstVisitSize, tooBig } from '../../tools/sizeLimits';

describe('size limits of the build', () => {
  const today = { 'assets/main-A.js': 235_000, 'assets/three-A.js': 140_000, 'assets/cars-A.js': 512_000, 'assets/swift-A.js': 136_000, 'assets/brz-A.js': 166_000, 'assets/rapier_wasm3d_bg-A.wasm': 1_176_000, 'assets/brzFine-A.js': 849_000, 'assets/brzMid-A.js': 369_000, 'assets/worker-A.js': 6000 };
  const first = ['assets/main-A.js', 'assets/three-A.js', 'assets/cars-A.js', 'assets/rapier_wasm3d_bg-A.wasm'];
  it('let today\'s files pass', () => { expect(tooBig(today, first)).toEqual([]); });
  it('name what grew too big, also a new file nobody planned', () => {
    expect(tooBig({ ...today, 'assets/cars-A.js': 700_000 }, []).join()).toMatch(/cars-A\.js: 700 kB, at most 560/);
    expect(tooBig({ ...today, 'assets/porsche-A.js': 200_000 }, []).join()).toMatch(/porsche-A\.js: 200 kB, at most 175/);
    expect(tooBig({ ...today, 'assets/surprise-A.js': 300_000 }, []).join()).toMatch(/surprise/);
  });
  it('the main file and the light that was taken out of it count together', () => {
    expect(tooBig({ 'assets/main-A.js': 242_000, 'assets/worldShading-A.js': 30_000 }, [])).toEqual([]);
    expect(tooBig({ 'assets/main-A.js': 275_000, 'assets/worldShading-A.js': 30_000 }, []).join()).toMatch(/305 kB, at most 300/);
  });
  it('count the biggest car one can have chosen: it loads with the menu, but the page does not name it', () => {
    expect(firstVisitSize(today, first)).toBe(235_000 + 140_000 + 512_000 + 1_176_000 + 166_000);
  });
  it('and a first visit that adds up to too much, each file within its own limit', () => {
    expect(tooBig({ 'assets/main-A.js': 262_000, 'assets/three-A.js': 155_000, 'assets/cars-A.js': 550_000, 'assets/brz-A.js': 170_000, 'assets/x.wasm': 1_249_000, 'a.css': 7000, 'b.woff2': 19_000, 'c.woff2': 19_000, 'index.html': 120_000 }, ['assets/main-A.js', 'assets/three-A.js', 'assets/cars-A.js', 'assets/x.wasm', 'a.css', 'b.woff2', 'c.woff2', 'index.html'])).toEqual([`the first visit: 2551 kB, at most ${FIRST_VISIT_KB}`]);
  });
});
