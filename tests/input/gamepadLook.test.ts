// The right stick turns the camera at the same speed whatever the frame rate.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../../src/input/input';

const pad = {
  connected: true, mapping: 'standard', axes: [0, 0, 1, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
};

beforeEach(() => {
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('navigator', { getGamepads: () => [pad] });
});
afterEach(() => vi.unstubAllGlobals());

function turnedInOneSecond(fps: number): number {
  const input = new InputManager({ addEventListener: () => {} } as unknown as HTMLElement);
  let sum = 0;
  for (let i = 0; i < fps; i++) sum += input.poll(1 / fps).lookX;
  return sum;
}

describe('gamepad look', () => {
  it('turns 3 radians a second at 30, 60 and 144 fps', () => {
    for (const fps of [30, 60, 144]) expect(turnedInOneSecond(fps)).toBeCloseTo(3, 5);
  });

  it('does not whip round after a long frame', () => {
    const input = new InputManager({ addEventListener: () => {} } as unknown as HTMLElement);
    expect(input.poll(5).lookX).toBeLessThanOrEqual(0.3 + 1e-9);
  });
});
