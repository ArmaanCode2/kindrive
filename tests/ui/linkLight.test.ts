// The link light of a player in the lobby (P5): a colour, a shape and words, so it can be read without colour.
import { describe, expect, it } from 'vitest';
import { linkLight } from '../../src/ui/linkLight';

describe('linkLight', () => {
  it('green, yellow, red and grey each have their own shape and words', () => {
    const lights = [
      linkLight({ path: 'direct', delayMs: 12.4 }), linkLight({ path: 'relayed', delayMs: 1184 }),
      linkLight({ path: 'offline', delayMs: Number.NaN }), linkLight({ path: 'connecting', delayMs: Number.NaN }),
    ];
    expect(lights.map((l) => l.color)).toEqual(['green', 'yellow', 'red', 'grey']);
    expect(lights.map((l) => l.text)).toEqual(['direct, 12 ms', 'relayed, 1.2 s', 'no connection', 'connecting…']);
    expect(new Set(lights.map((l) => l.shape)).size).toBe(4);
    for (const l of lights) expect(l.title.length).toBeGreaterThan(10);
  });

  it.each<[number, string]>([
    [0.3, 'direct, under 1 ms'], [1, 'direct, 1 ms'], [99.6, 'direct, 100 ms'], [999.4, 'direct, 999 ms'], [999.6, 'direct, 1.0 s'], [2810, 'direct, 2.8 s'],
    [Number.NaN, 'direct'],
  ])('a delay of %s ms reads "%s"', (delayMs, text) => {
    expect(linkLight({ path: 'direct', delayMs }).text).toBe(text);
  });
});
