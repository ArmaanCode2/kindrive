// What stands in the address bar while a room is made and joined, and where Back, a reload and a room that does not answer lead. Whoever
// is in a room first leads it, so the one who makes it must be in before anybody can have its link: from the address, too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CRUISE, RANDOM_SKY } from '../protocol6';
import { BUILD_ID, type RoomSnapshot } from '../../src/net/protocol';
import { SettingsStore } from '../../src/game/settings';
import { initialLobbyState, lobbyReducer, type LobbyAction, type LobbyView } from '../../src/ui/lobbyState';

const CODE = 'ABC234';

// ---------------------------------------------------------------- a browser: one tab with a history, and what it keeps
class Tab {
  steps = ['/'];
  at = 0;
  heard: ((e: unknown) => void)[] = [];
  readonly kept = { local: new Map<string, string>(), session: new Map<string, string>() };
  get path(): string { return this.steps[this.at]; }
  go(by: number): void { this.at += by; for (const f of this.heard) f({}); }
  open(): void {
    this.heard = []; // (a page that is loaded anew)
    const keeps = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }), tab = this;
    vi.stubGlobal('window', { localStorage: keeps(this.kept.local), sessionStorage: keeps(this.kept.session), addEventListener: (type: string, f: (e: unknown) => void) => { if (type === 'popstate') this.heard.push(f); } });
    vi.stubGlobal('document', { hidden: false, addEventListener: () => {}, getElementById: () => null });
    vi.stubGlobal('location', { get pathname() { return tab.path; }, origin: 'https://example.org', host: 'example.org', protocol: 'https:' });
    vi.stubGlobal('history', {
      pushState: (_: unknown, __: string, to: string) => { this.steps.splice(this.at + 1); this.steps.push(to); this.at++; },
      replaceState: (_: unknown, __: string, to: string) => { this.steps[this.at] = to; },
    });
  }
}

// ---------------------------------------------------------------- the parts round the app that draw or drive
interface MenuActions { create(nickname: string): void; join(code: string, nickname: string): void }
const menu = { shown: '', status: null as string | null, busy: false, does: null as unknown as MenuActions };
const lobby = { view: null as LobbyView | null, does: null as unknown as { leave(): void; retry(): void; toggleReady(): void; readySoon(): boolean } };
vi.mock('../../src/ui/menu', () => ({
  StartMenu: class {
    constructor(_: unknown, does: MenuActions) { menu.does = does; }
    get visible(): boolean { return menu.shown !== ''; }
    get atHome(): boolean { return menu.shown === 'home'; }
    get status(): string | null { return menu.status; }
    showHome(): void { Object.assign(menu, { shown: 'home', status: null, busy: false }); }
    showJoin(code: string): void { Object.assign(menu, { shown: `join ${code}`, status: null, busy: false }); }
    showBest(): void {}
    hide(): void { menu.shown = ''; }
    setBusy(busy: boolean): void { menu.busy = busy; }
    setStatus(status: string | null): void { menu.status = status; }
  },
}));
vi.mock('../../src/ui/lobbyDoor', () => ({ LobbyDoor: class { constructor(_: unknown, does: typeof lobby.does) { lobby.does = does; } render(v: LobbyView): void { lobby.view = v; } hide(): void { lobby.view = null; } updateLinks(): void {} } }));
vi.mock('../../src/ui/rolePanel', () => ({ RolePanel: class { isOpen = false; render(): void {} close(): void {} open(): void {} tick(): void {} } }));
vi.mock('../../src/ui/resultsPanel', () => ({ ResultsPanel: class { mode = 'none'; hide(): void {} } }));
vi.mock('../../src/ui/pausePanel', () => ({ PausePanel: class {} }));
vi.mock('../../src/ui/carPicker', () => ({ driverPickers: () => ({}) }));
vi.mock('../../src/ui/modePicker', () => ({ MODE_NAMES: {}, modePicker: () => ({}) }));
vi.mock('../../src/ui/skyPicker', () => ({ skyPicker: () => ({ show: () => {} }) }));
vi.mock('../../src/ui/switchPicker', () => ({ switchPicker: () => ({ show: () => {} }) }));

class Session {
  state = initialLobbyState('');
  closed = false;
  resultsReady = false; inEpilogue = false;
  onChange: (s: unknown) => void = () => {};
  readonly code: string;
  constructor(readonly options: { code: string; sky?: unknown }) { this.code = options.code; this.state = initialLobbyState(options.code); sessions.push(this); }
  hears(a: LobbyAction): void { this.state = lobbyReducer(this.state, a); this.onChange(this.state); }
  /** The room lets us in. */
  welcome(): void {
    const room: RoomSnapshot = { code: this.code, phase: 'lobby', players: [], run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE };
    this.hears({ type: 'connection', state: 'open' }); this.hears({ type: 'message', msg: { t: 'welcome', you: 0, room, now: 0 } });
  }
  connect(): void {} chooseCar(): void {} chooseLook(): void {} setHidden(): void {} noteActivity(): void {}
  toggleReady(): void { this.told++; }
  told = 0;
  close(): void { this.closed = true; }
}
const sessions: Session[] = [];
vi.mock('../../src/game/multiplayer', () => ({ MultiplayerSession: Session }));
let answer: () => Promise<string> = async () => CODE;
vi.mock('../../src/game/roomApi', () => ({ createRoom: () => answer(), roomsClosed: async () => null }));
await import('../../src/game/multiplayer');
const { App } = await import('../../src/game/app');

let tab: Tab;
const load = (): InstanceType<typeof App> => {
  tab.open();
  const game = { runHost: {}, sound: { play: () => {} }, runKeys: {}, runHud: { render: () => {} }, enterMultiplayer: () => {}, showMenu: () => {}, startSolo: () => {}, crashCameraActive: false };
  const app = new App(game as never, {} as never, new SettingsStore(null)); app.start(false); return app;
};
const soon = (): Promise<unknown> => vi.advanceTimersByTimeAsync(1), make = async (): Promise<Session> => { menu.does.create('Ann'); await soon(); return sessions.at(-1)!; };

beforeEach(() => { vi.useFakeTimers(); sessions.length = 0; answer = async () => CODE; tab = new Tab(); load(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the address of a new room', () => {
  it('has the code only when the one who made it is in', async () => {
    const s = await make();
    expect([tab.path, s.code, menu.shown]).toEqual(['/', CODE, '']);
    s.hears({ type: 'connection', state: 'open' }); expect(tab.path).toBe('/');
    s.welcome(); expect(tab.path).toBe(`/r/${CODE}`);
    expect(s.options.sky).toBeDefined(); // (it still begins with the weather picked in the menu)
  });

  it('is one step from the menu: Back leads there, Forward asks to join', async () => {
    const s = await make(); s.welcome();
    expect(tab.steps).toEqual(['/', `/r/${CODE}`]);
    tab.go(-1); expect([tab.path, menu.shown, menu.status, s.closed]).toEqual(['/', 'home', null, true]);
    tab.go(1); expect([tab.path, menu.shown]).toEqual([`/r/${CODE}`, `join ${CODE}`]);
  });

  it('stays empty when no room could be made', async () => {
    answer = () => Promise.reject(new Error("Couldn't reach the room server."));
    menu.does.create('Ann'); await soon();
    expect([tab.steps, menu.shown, menu.busy, menu.status, sessions.length]).toEqual([['/'], 'home', false, "Couldn't reach the room server.", 0]);
  });

  it('stays empty when the new room does not answer; trying again adds no steps', async () => {
    const s = await make(); s.hears({ type: 'connection', state: 'closed' });
    expect([tab.path, lobby.view?.screen, lobby.view?.error?.action]).toEqual(['/', 'error', 'retry']);
    lobby.does.retry(); await soon(); sessions.at(-1)!.hears({ type: 'connection', state: 'closed' });
    expect([sessions.length, tab.steps]).toEqual([2, ['/', '/']]);
    lobby.does.leave(); expect([tab.path, menu.shown, menu.status, lobby.view]).toEqual(['/', 'home', null, null]);
    await make(); const again = sessions.at(-1)!; again.hears({ type: 'connection', state: 'closed' }); lobby.does.retry(); await soon(); sessions.at(-1)!.welcome();
    expect(tab.path).toBe(`/r/${CODE}`); tab.go(-1); expect([tab.path, menu.shown]).toEqual(['/', 'home']);
  });
});

describe('the seconds before the maker is in', () => {
  it('Back leads to the menu without an error, and a late answer changes nothing', async () => {
    const s = await make(); tab.go(-1);
    expect([tab.path, menu.shown, menu.status, menu.busy, s.closed]).toEqual(['/', 'home', null, false, true]);
    s.welcome(); expect([tab.path, menu.shown]).toEqual(['/', 'home']);
  });

  it('Back before its file is there leads to the menu, too, and joins nothing', async () => {
    menu.does.create('Ann'); for (let i = 0; i < 10 && tab.steps.length < 2; i++) await Promise.resolve();
    expect([tab.steps, sessions.length]).toEqual([['/', '/'], 0]);
    tab.go(-1); await soon(); expect([sessions.length, menu.shown, menu.status]).toEqual([0, 'home', null]);
  });

  it('a reload leads to the menu without an error; once in, it leads back into the room', async () => {
    await make(); load(); await soon();
    expect([tab.path, menu.shown, menu.status, sessions.length]).toEqual(['/', 'home', null, 1]);
    (await make()).welcome(); load(); await soon();
    expect([tab.path, sessions.length, sessions.at(-1)!.code]).toEqual([`/r/${CODE}`, 3, CODE]);
  });
});

describe('ready before the road is', () => {
  it('is kept, and told to the room once the road is drawn; from then on at once', async () => {
    const app = load(), s = await make(); s.welcome();
    lobby.does.toggleReady(); expect([s.told, lobby.does.readySoon()]).toEqual([0, true]);
    app.roadReady(); expect([s.told, lobby.does.readySoon()]).toEqual([1, false]);
    lobby.does.toggleReady(); expect([s.told, lobby.does.readySoon()]).toEqual([2, false]);
  });

  it('can be taken back, and does not go along into another room', async () => {
    const app = load(), s = await make(); s.welcome();
    lobby.does.toggleReady(); lobby.does.toggleReady(); expect(lobby.does.readySoon()).toBe(false);
    lobby.does.toggleReady(); lobby.does.leave(); const next = await make(); next.welcome(); app.roadReady();
    expect([s.told, next.told, lobby.does.readySoon()]).toEqual([0, 0, false]);
  });
});

describe('the address of a room somebody else made', () => {
  it('has the code at once, also after a room of our own that we did not get into', async () => {
    (await make()).hears({ type: 'connection', state: 'closed' }); lobby.does.leave();
    menu.does.join('XYZ789', 'Ann'); expect(tab.path).toBe('/r/XYZ789');
    await soon(); sessions.at(-1)!.welcome(); expect(tab.path).toBe('/r/XYZ789');
  });

  it('is left alone when we came by the link', async () => {
    tab.steps = ['/r/XYZ789']; load(); expect(menu.shown).toBe('join XYZ789');
    menu.does.join('XYZ789', 'Ben'); await soon(); sessions.at(-1)!.welcome(); expect(tab.steps).toEqual(['/r/XYZ789']);
  });
});
