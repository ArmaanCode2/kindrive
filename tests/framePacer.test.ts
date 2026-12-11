import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/core/framePacer';

function rendered(refreshHz: number, seconds: number): number {
  const pacer = new FramePacer(60);
  const vsync = 1000 / refreshHz;
  let n = 0;
  for (let t = 0; t < seconds * 1000; t += vsync) if (pacer.shouldRender(t)) n++;
  return n;
}

describe('FramePacer', () => {
  it('renders every frame on a 60 Hz display', () => {
    expect(rendered(60, 10)).toBeGreaterThanOrEqual(598);
  });

  it('averages about 60 fps on a 144 Hz display (not 48)', () => {
    const fps = rendered(144, 10) / 10;
    expect(fps).toBeGreaterThan(57);
    expect(fps).toBeLessThan(62);
  });

  it('averages about 60 fps on a 120 Hz display', () => {
    const fps = rendered(120, 10) / 10;
    expect(fps).toBeGreaterThan(58);
    expect(fps).toBeLessThan(61);
  });

  it('paces the Low tier at a steady 30 fps on a 60 Hz display', () => {
    const pacer = new FramePacer(60);
    pacer.setMaxFps(30);
    let n = 0;
    for (let t = 0; t < 10000; t += 1000 / 60) if (pacer.shouldRender(t)) n++;
    expect(n / 10).toBeGreaterThan(29);
    expect(n / 10).toBeLessThan(31);
  });

  it('does not try to catch up after a long stall', () => {
    const pacer = new FramePacer(60);
    expect(pacer.shouldRender(0)).toBe(true);
    expect(pacer.shouldRender(2000)).toBe(true); // stall
    expect(pacer.shouldRender(2006.9)).toBe(false); // no burst of make-up frames
  });
});
