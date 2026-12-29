// The sign, the edges and the name over the bomb car (Pass the Bomb).
import { PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draw, newBomb } from '../../src/game/bomb';
import type { BombSign } from '../../src/game/bombNews';
import { BombShow, tickRate } from '../../src/game/bombShow';
import { BombView, glowOf, secondsOn, spot } from '../../src/ui/bombView';
import { openPage, Tag } from './page';

afterEach(() => vi.unstubAllGlobals());

describe('the edges', () => {
  it('beat with each tick, and get brighter towards zero', () => {
    expect(glowOf(30_000, 0, false)).toBeGreaterThan(glowOf(30_000, 0.9, false) + 0.3);
    expect(glowOf(1000, 1, false)).toBeGreaterThan(glowOf(20_000, 1, false) + 0.3);
    for (let left = 0; left <= 30_000; left += 500) for (const beat of [0, 0.5, 1]) { const g = glowOf(left, beat, false); expect(g).toBeGreaterThan(0.4); expect(g).toBeLessThanOrEqual(1); }
  });
  it('never flash strongly more than three times a second', () => {
    for (let left = 0; left <= 30_000; left += 100) if (tickRate(left / 1000) > 3) expect(glowOf(left, 0, false) - glowOf(left, 1, false), String(left)).toBeLessThan(0.2);
  });
  it('stand still when nothing may beat, but still say how late it is', () => {
    expect(glowOf(9000, 0, true)).toBe(glowOf(9000, 0.8, true)); expect(glowOf(1000, 0, true)).toBeGreaterThan(glowOf(14_000, 0, true) + 0.3);
  });
});

describe('where the name stands', () => {
  const cam = new PerspectiveCamera(60, 16 / 9, 0.1, 1000), at = { x: 0, y: 0 };
  cam.updateMatrixWorld(); // (it looks along -z)
  it('over the car, as three.js itself has it', () => {
    const v = cam.position.clone().set(3, -1, -30).project(cam);
    spot(cam, 3, -1, -30, 1280, 720, at);
    expect(at.x).toBeCloseTo(640 * (1 + v.x), 3); expect(at.y).toBeCloseTo(360 * (1 - v.y), 3);
  });
  it('at the edge on its side when it is behind us or out of the picture', () => {
    spot(cam, -4, 0, 20, 1280, 720, at); expect(at.x).toBeLessThan(120);
    spot(cam, 4, 0, 20, 1280, 720, at); expect(at.x).toBeGreaterThan(1160);
    spot(cam, 80, 0, -20, 1280, 720, at); expect(at.x).toBeGreaterThan(1160);
  });
  it('never on the sign at the top nor on the speedometer in the corner, in any window', () => {
    for (const [w, h, dial] of [[1920, 1080, [270, 290]], [1280, 720, [270, 290]], [700, 900, [210, 230]], [1100, 600, [210, 230]], [480, 700, [210, 230]]] as const) {
      for (let x = -60; x <= 60; x += 6) for (let y = -40; y <= 40; y += 5) for (const z of [-20, 20]) {
        spot(cam, x, y, z, w, h, at);
        expect(at.y).toBeGreaterThanOrEqual(w > 900 ? 134 : 160); expect(at.x).toBeGreaterThanOrEqual(88); expect(at.x).toBeLessThanOrEqual(w - 88);
        if (at.x + 90 > w - dial[0]) expect(at.y, `${w} x ${h}`).toBeLessThanOrEqual(h - dial[1]);
      }
    }
  });
});

describe('the sign', () => {
  const words = (o: Partial<BombSign> = {}): BombSign => ({ on: true, wait: false, mine: false, who: 'Ben has the bomb', where: '80 m behind you', mark: 'Ben', markFar: '80 m behind', ...o });
  function view() {
    const parent = openPage(), cam = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    Object.assign(parent, { prepend: (n: Tag) => parent.append(n) });
    vi.stubGlobal('document', { createElement: (t: string) => new Tag(t), createElementNS: (_ns: string, t: string) => new Tag(t) });
    vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720);
    const v = new BombView(parent as unknown as HTMLElement), show = new BombShow(), b = newBomb(3); draw(b, 1, 5000); show.at(b, 12_300);
    const one = (c: string): Tag => parent.querySelector(`.${c}`)!;
    return { v, show, b, cam, one, put: (s: BombSign, c: PerspectiveCamera | null = cam) => v.show(s, show, false, c, 0, 2, -40) };
  }
  it('has the time in whole seconds; the edges only for whoever sits in that car, the name only for the others', () => {
    const p = view(); p.put(words());
    expect([p.one('bomb').hidden, p.one('bomb-time').textContent, p.one('bomb-who').textContent, p.one('bomb-where').textContent]).toEqual([false, '23', 'Ben has the bomb', '80 m behind you']);
    expect([p.one('bomb-edge').hidden, p.one('bomb-over').hidden, p.one('bomb-over').textContent]).toEqual([true, false, 'Ben80 m behind']);
    p.put(words({ mine: true, who: 'You have the bomb', mark: '', markFar: '' }));
    expect([p.one('bomb-edge').hidden, p.one('bomb-over').hidden]).toEqual([false, true]); expect(Number((p.one('bomb-edge').style as unknown as { opacity: string }).opacity)).toBeGreaterThan(0.4);
  });
  it('turns red for the last seconds, and stays at nought while the room waits for news', () => {
    const p = view(); p.show.at(p.b, 30_100); p.put(words()); expect([p.one('bomb-time').textContent, p.one('bomb-sign').classList.contains('hot')]).toEqual(['5', true]);
    p.show.at(p.b, 35_200); p.put(words()); expect(p.one('bomb-time').textContent).toBe('0');
  });
  it('counts down to the next bomb, and is gone when there is none', () => {
    const p = view(), n = newBomb(3); p.show.at(n, 2100); const s = words({ wait: true, who: 'First bomb', mark: '' }); expect(secondsOn(s, p.show)).toBe(3); p.put(s);
    expect([p.one('bomb-time').textContent, p.one('bomb-sign').classList.contains('wait'), p.one('bomb-sign').classList.contains('hot')]).toEqual(['3', true, false]);
    const gone = () => [p.one('bomb').hidden, p.one('bomb-sign').hidden];
    p.put(words({ on: false })); expect(gone()).toEqual([true, true]); p.put(words()); expect(gone()).toEqual([false, false]); p.v.clear(); expect(gone()).toEqual([true, true]);
  });
  it('no name without a place for it', () => { const p = view(); p.put(words(), null); expect(p.one('bomb-over').hidden).toBe(true); });
});
