import { describe, expect, it } from 'vitest';
import { fillRemoteWheels } from '../../src/render/playerCarView';
import { SLOT_COLORS, slotColor, slotCss, soloColor } from '../../src/render/playerColors';
import type { WheelState } from '../../src/game/snapshot';
import { MAX_PLAYERS } from '../../src/net/protocol';
import { FULL_LOCK, steerFromWire } from '../../src/vehicle/handling';
import { CAR_DIMENSIONS } from '../../src/vehicle/playerCar';
import { SHAPES } from '../../src/vehicle/shapes';

const wheels = (): WheelState[] => [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, spin: 0, steer: 0, slide: 0 }));

describe('remote car wheels', () => {
  it('puts the wheels at the car layout, front wheels at the angle the car state carries', () => {
    const w = wheels();
    fillRemoteWheels(w, 0.5, 20, 1 / 60);
    expect(w[0].x).toBe(SHAPES.brz.front.x);
    expect(w[1].x).toBe(-SHAPES.brz.front.x);
    expect(w[0].z).toBe(SHAPES.brz.front.z);
    expect(w[3].z).toBe(SHAPES.brz.rear.z);
    expect(w[0].y).toBeLessThan(0);
    expect(w[0].steer).toBeCloseTo(steerFromWire(0.5), 12);
    expect(steerFromWire(1)).toBe(FULL_LOCK);
    expect(w[2].steer).toBe(0);
  });

  it('spins the wheels with forward speed', () => {
    const w = wheels();
    fillRemoteWheels(w, 0, 10, 0.1);
    expect(w[0].spin).toBeCloseTo((10 * 0.1) / CAR_DIMENSIONS.wheelRadius, 9);
    fillRemoteWheels(w, 0, 0, 0.1);
    expect(w[0].spin).toBeCloseTo((10 * 0.1) / CAR_DIMENSIONS.wheelRadius, 9);
  });
});

describe('player colours', () => {
  it('gives every slot its own colour, slot 0 the solo red', () => {
    expect(new Set(SLOT_COLORS).size).toBe(MAX_PLAYERS);
    expect(slotColor(0)).toBe(0xc8302c);
    expect(slotCss(1)).toMatch(/^#[0-9a-f]{6}$/);
    expect(soloColor('swift')).toBe(slotColor(0)); expect(soloColor('nano')).not.toBe(slotColor(0)); // (alone the Nano is orange; what the other sports cars wear: skins.test.ts)
  });
});
