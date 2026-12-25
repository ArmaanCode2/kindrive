// What is said over the road, also to who has switched the display off.
import { afterEach, expect, it, vi } from 'vitest';
import { Hud } from '../../src/ui/hud';

afterEach(() => vi.unstubAllGlobals());

it('with the display off nothing is said, but for what throws them out of the car', () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const parts: Record<string, { hidden: boolean; textContent: string; firstElementChild: { textContent: string }; lastElementChild: { textContent: string }; classList: { toggle(): void } }> = {};
  const root = { innerHTML: '', hidden: false, querySelector: (s: string) => (parts[s] ??= { hidden: s === '.hud-toast', textContent: '', firstElementChild: { textContent: '' }, lastElementChild: { textContent: '' }, classList: { toggle: () => {} } }) };
  const hud = new Hud(root as unknown as HTMLElement), toast = parts['.hud-toast'];
  hud.setDisplay('kmh', false, true);
  hud.setShown(true);
  hud.tell('Slipstream', 'Less wind');
  expect(toast.hidden).toBe(true);
  hud.tell('Still there?', 'Press any key', true);
  expect([toast.hidden, toast.firstElementChild.textContent]).toEqual([false, 'Still there?']);
  hud.update(1000, 0, 0, 0); hud.update(60_000, 0, 0, 0); hud.update(120_000, 0, 0, 0);
  expect(toast.hidden).toBe(true); // (and it goes again)
});
