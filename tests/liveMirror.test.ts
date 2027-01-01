import { describe, expect, it } from 'vitest';
import { sees } from '../src/render/liveMirror';

describe('what cars mirror of the world', () => {
  const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  it('a car is drawn in every face it can be seen in', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    for (let n = 0; n < 3000; n++) {
      const x = random() * 60, y = random() * 6, z = random() * 60, reach = 1 + 2.5 * (random() + 0.5);
      // Some place of the car: the face it falls into has to have the car.
      const d = [random(), random(), random()], k = (reach * (random() + 0.5)) / Math.max(1e-6, Math.hypot(...d)), p = [x + d[0] * k, y + d[1] * k, z + d[2] * k];
      const most = Math.max(...p.map(Math.abs)), face = FACES.findIndex((f) => f[0] * p[0] + f[1] * p[1] + f[2] * p[2] >= most - 1e-9);
      expect(sees(FACES[face], x, y, z, reach)).toBe(true);
    }
  });

  it('and not in the ones it is far from', () => {
    expect(sees(FACES[4], 0, 0, -20, 2.5)).toBe(false);
    expect(sees(FACES[0], 3, 0, 30, 2.5)).toBe(false);
    expect(sees(FACES[2], 4, -0.5, 30, 2.5)).toBe(false);
  });
});
