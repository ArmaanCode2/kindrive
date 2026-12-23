import { describe, expect, it } from 'vitest';
import { FIRST_VISIT_KB, tooBig } from '../../tools/sizeLimits';

describe('size limits of the build', () => {
  const today = { 'assets/main-A.js': 178_000, 'assets/three-A.js': 140_000, 'assets/cars-A.js': 700_000, 'assets/rapier_wasm3d_bg-A.wasm': 1_176_000, 'assets/heroFine-A.js': 939_000, 'assets/worker-A.js': 6000 };
  const first = ['assets/main-A.js', 'assets/three-A.js', 'assets/cars-A.js', 'assets/rapier_wasm3d_bg-A.wasm'];
  it('let today\'s files pass', () => { expect(tooBig(today, first)).toEqual([]); });
  it('name what grew too big, also a new file nobody planned', () => {
    expect(tooBig({ ...today, 'assets/cars-A.js': 900_000 }, []).join()).toMatch(/cars-A\.js: 900 kB, at most 780/);
    expect(tooBig({ ...today, 'assets/surprise-A.js': 300_000 }, []).join()).toMatch(/surprise/);
  });
  it('and a first visit that adds up to too much, each file within its own limit', () => {
    expect(tooBig({ 'assets/main-A.js': 210_000, 'assets/three-A.js': 155_000, 'assets/cars-A.js': 779_000, 'assets/x.wasm': 1_249_000, 'a.css': 7000, 'b.woff2': 19_000, 'c.woff2': 19_000, 'index.html': 120_000 }, ['assets/main-A.js', 'assets/three-A.js', 'assets/cars-A.js', 'assets/x.wasm', 'a.css', 'b.woff2', 'c.woff2', 'index.html'])).toEqual([`the first visit: 2558 kB, at most ${FIRST_VISIT_KB}`]);
  });
});
