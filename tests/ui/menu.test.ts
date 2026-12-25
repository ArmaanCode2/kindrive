// The start menu on a small made-up page (page.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartMenu } from '../../src/ui/menu';
import { openPage } from './page';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the nickname in the start menu', () => {
  it('goes onto the car once, a moment after the last letter', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const root = openPage(), named = vi.fn(), menu = new StartMenu(root as never, { solo: () => {}, create: () => {}, join: () => {}, best: () => '', named }, 'Ann', document.createElement('div'), document.createElement('div'));
    menu.showHome();
    const field = root.querySelector('input')!, type = (text: string): void => { field.value = text; field.dispatch('input'); };
    expect(field.value).toBe('Ann');
    for (const text of ['', 'B', 'Be', 'Ben ']) { type(text); vi.advanceTimersByTime(60); }
    expect(named).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60); expect(named.mock.calls).toEqual([['Ben']]);
    type(''); vi.advanceTimersByTime(500); expect(named.mock.calls).toEqual([['Ben'], ['']]); // (left empty: the game's own name)
  });
});
