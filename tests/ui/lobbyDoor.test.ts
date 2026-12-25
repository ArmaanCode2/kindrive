// The lobby comes later than the menu, in a file of its own: what is asked of it before it is there must not be lost, and nobody may
// look at an empty road without a word when the file does not come.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPage, type Tag } from './page';

const made: string[][] = [], drawn: unknown[][] = [];
let broken = false;
vi.mock('../../src/ui/lobbyScreen', () => ({
  get LobbyScreen() {
    if (broken) throw new Error('no such file');
    return class { constructor() { made.push(['made']); } render(...a: unknown[]): void { drawn.push(a); } hide(): void { drawn.push(['hide']); } updateLinks(): void { drawn.push(['links']); } };
  },
}));
const { LobbyDoor } = await import('../../src/ui/lobbyDoor');

let page: Tag;
const open = (path: string) => { vi.stubGlobal('location', { pathname: path }); return new LobbyDoor(page as never, { leave: () => { drawn.push(['leave']); } } as never, (() => '') as never, null as never, null as never, null as never); };
const lobby = { screen: 'lobby' } as never, run = { screen: 'run' } as never;

beforeEach(() => { vi.useFakeTimers(); page = openPage(); made.length = drawn.length = 0; broken = false; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the lobby that comes later', () => {
  it('is fetched at once behind a link, else a moment after the menu', async () => {
    open('/r/ABC234'); await vi.advanceTimersByTimeAsync(10); expect(made.length).toBe(1);
    made.length = 0;
    open('/'); await vi.advanceTimersByTimeAsync(1000); expect(made.length).toBe(0);
    await vi.advanceTimersByTimeAsync(1000); expect(made.length).toBe(1);
  });

  it('shows the newest of what it was given before it was there', async () => {
    const door = open('/');
    door.updateLinks(); door.render(lobby, 1 as never); door.render(lobby, 2 as never);
    expect(drawn).toEqual([]);
    await vi.advanceTimersByTimeAsync(10); expect(drawn).toEqual([[lobby, 2]]);
    door.render(lobby, 3 as never); door.hide(); expect(drawn.slice(1)).toEqual([[lobby, 3], ['hide']]);
  });

  it('draws nothing for somebody who has left the room meanwhile', async () => {
    const door = open('/');
    door.render(lobby); door.hide();
    await vi.advanceTimersByTimeAsync(1000); expect(drawn).toEqual([]);
  });

  it('says so when the file does not come, not over a run, and tries again', async () => {
    broken = true; vi.spyOn(console, 'error').mockImplementation(() => {});
    const door = open('/'), said = (): boolean => page.querySelector('.sign-title')!.shown;
    door.render(run); await vi.advanceTimersByTimeAsync(1000); expect(said()).toBe(false);
    door.render(lobby); await vi.advanceTimersByTimeAsync(1000); expect(said()).toBe(true); expect(page.querySelector('.sign-line')!.textContent).toMatch(/did not load/);
    page.querySelector('.btn')!.click(); expect(drawn).toEqual([['leave']]);
    broken = false; await vi.advanceTimersByTimeAsync(5000); expect(drawn.at(-1)).toEqual([lobby]); expect(page.querySelector('.sign-title')).toBe(null);
  });
});
