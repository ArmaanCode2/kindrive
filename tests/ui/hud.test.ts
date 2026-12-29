// What is said over the road, also to who has switched the display off.
import { afterEach, expect, it, vi } from 'vitest';
import { DIAL, dialFace, dialTop, NEEDLE, NEEDLE_STEPS, needleAt } from '../../src/ui/dial';
import { Hud } from '../../src/ui/hud';

/** What the display takes from its page: each part by its name, and the two aids. */
interface Part { hidden: boolean; textContent: string; innerHTML: string; cls: string; style: { transform: string }; firstElementChild: { textContent: string }; lastElementChild: { textContent: string }; classList: { toggle(): void }; setAttribute(name: string, v: string): void }
function display() {
  vi.stubGlobal('document', { getElementById: () => null });
  const part = (s: string): Part => { const p: Part = { hidden: s === '.hud-toast', textContent: '', innerHTML: '', cls: '', style: { transform: '' }, firstElementChild: { textContent: '' }, lastElementChild: { textContent: '' }, classList: { toggle: () => {} }, setAttribute: (_, v) => { p.cls = v; } }; return p; };
  const parts: Record<string, Part> = {}, aids = [part('tcr'), part('abs')];
  const root = { innerHTML: '', hidden: false, querySelector: (s: string) => (parts[s] ??= part(s)), querySelectorAll: () => aids };
  return { root: root as unknown as HTMLElement, parts, aids };
}

afterEach(() => vi.unstubAllGlobals());

it('with the display off nothing is said, but for what throws them out of the car', () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const { root, parts } = display();
  const hud = new Hud(root), toast = parts['.hud-toast'];
  hud.setDisplay('kmh', false, true);
  hud.setShown(true);
  hud.tell('Slipstream', 'Less wind');
  expect(toast.hidden).toBe(true);
  hud.tell('Still there?', 'Press any key', true);
  expect([toast.hidden, toast.firstElementChild.textContent]).toEqual([false, 'Still there?']);
  hud.update(1000, 0, 0, 0); hud.update(60_000, 0, 0, 0); hud.update(120_000, 0, 0, 0);
  expect(toast.hidden).toBe(true); // (and it goes again)
});

it('every car has a dial that ends after its red begins, and the needle stays on it', () => {
  expect([5600, 6800, 7000, 8200].map(dialTop)).toEqual([6, 8, 8, 9]);
  for (const redline of [5600, 6800, 7000, 8200]) {
    const top = dialTop(redline), face = dialFace(redline);
    expect(top * 1000).toBeGreaterThan(redline * 1.03); // (as far as the revs ever go)
    expect(face.match(/<text/g)).toHaveLength(top + 1);
    expect(face).not.toMatch(/NaN|undefined/);
    expect(face).toContain('class="red" d="M');
  }
  expect([needleAt(-5, 8), needleAt(0, 8), needleAt(4000, 8), needleAt(8000, 8), needleAt(99_999, 8)]).toEqual([0, 0, Math.round(NEEDLE_STEPS / 2), NEEDLE_STEPS, NEEDLE_STEPS]);
  expect([NEEDLE[0], NEEDLE[NEEDLE_STEPS]]).toEqual(['rotate(-148.5deg)', 'rotate(90deg)']);
  expect(DIAL).not.toMatch(/NaN|undefined/);
});

it('gear, revs, speed and the two aids', () => {
  const { root, parts, aids } = display(), hud = new Hud(root), cls = () => aids.map((a) => a.cls);
  hud.setDisplay('kmh', true, true);
  hud.engine(3, 4000, 7000, 3); hud.update(1000, 50, 1.234, 0);
  expect([parts['.dial-gear'].textContent, parts['.dial-speed'].textContent, parts['.dial-unit'].textContent, parts['.hud-way'].textContent]).toEqual(['3', '180', 'KM/H', '1.2 km']);
  expect(cls()).toEqual(['aid', 'aid']);
  const face = parts['.dial-face'].innerHTML, stood = parts['.dial-needle'].style.transform;
  hud.engine(3, 6900, 7000, 3 | 4); hud.engine(3, 6900, 7000, 3); // (held for one step only: seen all the same)
  expect(parts['.dial-ring'].cls).toBe('dial-ring red');
  expect(parts['.dial-needle'].style.transform).not.toBe(stood);
  hud.update(1200, 50, 1.3, 0); expect(cls()).toEqual(['aid', 'aid works']);
  hud.engine(4, 5000, 7000, 1); hud.update(1400, 50, 1.3, 0);
  expect([cls(), parts['.dial-ring'].cls, parts['.dial-gear'].textContent]).toEqual([['aid off', 'aid'], 'dial-ring', '4']);
  expect(parts['.dial-face'].innerHTML).toBe(face);
  hud.engine(-1, 2000, 8200, -1); hud.update(1600, -5, 1.3, 0); // (riding with a friend in another car)
  expect([cls(), parts['.dial-gear'].textContent, parts['.dial-speed'].textContent]).toEqual([['aid none', 'aid none'], 'R', '18']);
  expect(parts['.dial-face'].innerHTML).not.toBe(face);
  hud.engine(0, 0, 0, -1); expect([parts['.dial-needle'].hidden, parts['.dial-gear'].textContent]).toEqual([true, '']);
  hud.engine(1, 900, 7000, 3); hud.setDisplay('mph', true, true); hud.update(2000, 50, 1.3, 0);
  expect([parts['.dial-needle'].hidden, parts['.dial-unit'].textContent, parts['.dial-speed'].textContent]).toEqual([false, 'MPH', '112']);
});
