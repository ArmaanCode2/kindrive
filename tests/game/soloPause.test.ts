import { describe, expect, it } from 'vitest';
import { SoloPause } from '../../src/game/soloPause';

describe('SoloPause', () => {
  it('a solo run waits for the first pedal, once', () => {
    const p = new SoloPause();
    p.newRun('solo');
    expect(p.waiting).toBe(true);
    expect(p.driveOff(0, 0)).toBe(false);
    expect(p.driveOff(0.01, 0)).toBe(false); // a trigger resting a little open
    expect(p.driveOff(1, 0)).toBe(true);
    expect(p.driveOff(1, 0)).toBe(false);
    p.newRun('solo');
    expect(p.driveOff(0, 1)).toBe(true); // reversing counts too
  });

  it('the menu scene and rooms never wait', () => {
    const p = new SoloPause();
    p.newRun('menu');
    expect(p.waiting).toBe(false);
    p.newRun('multi');
    expect(p.driveOff(1, 0)).toBe(false);
  });

  it('Esc and the settings dialog each pause solo, and only solo', () => {
    const p = new SoloPause();
    p.newRun('solo');
    expect(p.paused('solo')).toBe(false);
    p.menu = true;
    expect(p.paused('solo')).toBe(true);
    expect(p.paused('multi')).toBe(false);
    p.settings = true;
    p.menu = false;
    expect(p.paused('solo')).toBe(true); // closing the panel under an open dialog does not start the car
    p.newRun('solo');
    expect(p.settings).toBe(true);
    p.settings = false;
    expect(p.paused('solo')).toBe(false);
  });
});
