// The lobby comes later than the menu, in a file of its own: what is asked of it before it is there must not be lost, and nobody may
// look at an empty road without a word when the file does not come.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPage, type Tag } from './page';

const made: string[][] = [], drawn: unknown[][] = [];
let broken = false;
vi.mock('../../src/ui/lobbyScreen', () => ({
  get LobbyScreen() {
    if (broken) throw new Error('no such file');
    return class { constructor() { made.push(['made']); } render(...a: unknown[]): void { drawn.push(a); } hide(): void { drawn.push(['hide']); } updateLinks(): void { drawn.push(['links']); } takeFocus(): void { drawn.push(['focus']); } };
  },
}));
const { LobbyDoor } = await import('../../src/ui/lobbyDoor');

let page: Tag;
const open = (path: string) => { vi.stubGlobal('location', { pathname: path }); return new LobbyDoor(page as never, { leave: () => { drawn.push(['leave']); } } as never, (() => '') as never, null as never, null as never, null as never); };
const lobby = { screen: 'lobby' } as never, run = { screen: 'run' } as never;
const said = (): boolean => page.querySelector('.sign-title')!.shown, buttons = (): string[] => page.querySelectorAll('.btn').filter((b) => b.shown).map((b) => b.textContent);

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
    const door = open('/');
    door.render(run); await vi.advanceTimersByTimeAsync(1000); expect(said()).toBe(false);
    door.render(lobby); await vi.advanceTimersByTimeAsync(1000); expect(said()).toBe(true); expect(page.querySelector('.sign')!.textContent).toBe('The lobby did not loadCheck your connection, or reload this page.');
    expect(page.querySelector('.sign')!.getAttribute('role')).toBe('status'); expect(buttons()).toEqual(['Reload', 'Back to menu']);
    page.querySelectorAll('.btn')[1].click(); expect(drawn).toEqual([['leave']]);
    broken = false; await vi.advanceTimersByTimeAsync(5000); expect(drawn.at(-1)).toEqual([lobby]); expect(page.querySelector('.sign-title')).toBe(null);
  });

  it('asks one at a time, however often the room changes, and only while somebody waits for the lobby', async () => {
    broken = true; const failed = vi.spyOn(console, 'error').mockImplementation(() => {});
    const door = open('/');
    for (let i = 0; i < 20; i++) { door.render(lobby); await vi.advanceTimersByTimeAsync(100); } // two seconds full of news
    expect(failed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(12_000); expect(failed.mock.calls.length).toBeLessThanOrEqual(4);
    door.hide(); failed.mockClear(); // back in the menu, or alone on the road
    await vi.advanceTimersByTimeAsync(60_000); expect(failed).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    door.render(lobby); await vi.advanceTimersByTimeAsync(10); expect(failed).toHaveBeenCalledTimes(1);
    door.render(run); failed.mockClear(); // a run needs no lobby
    await vi.advanceTimersByTimeAsync(60_000); expect(failed).not.toHaveBeenCalled(); expect(said()).toBe(false);
  });

  it('waits the whole while again in the next room before it says anything', async () => {
    broken = true; vi.spyOn(console, 'error').mockImplementation(() => {});
    const door = open('/');
    door.render(lobby); await vi.advanceTimersByTimeAsync(200); door.hide();
    await vi.advanceTimersByTimeAsync(200); door.render(lobby);
    await vi.advanceTimersByTimeAsync(200); expect(said()).toBe(false); // (500 ms after the first room, 200 after this one)
    await vi.advanceTimersByTimeAsync(400); expect(said()).toBe(true);
  });

  it('hands the focus on to the lobby, and only when it was here', async () => {
    broken = true; vi.spyOn(console, 'error').mockImplementation(() => {});
    const door = open('/');
    door.render(lobby); await vi.advanceTimersByTimeAsync(1000); page.querySelectorAll('.btn')[1].focus();
    broken = false; await vi.advanceTimersByTimeAsync(5000); expect(drawn).toEqual([[lobby], ['focus']]);
    drawn.length = 0;
    open('/').render(lobby); await vi.advanceTimersByTimeAsync(1000); expect(drawn).toEqual([[lobby]]);
  });
});
