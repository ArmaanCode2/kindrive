// The app around the game loop: the start menu, routes (`/` and `/r/CODE`), creating and joining
// rooms, the lobby screens (with the role picker), the run menu (Esc) and the hidden-tab rule. Owns at
// most one MultiplayerSession; the Game runs it inside the frame loop, and the session's state changes
// re-render the lobby, the run menu and the run HUD.
import { ROOM_LINK_PREFIX } from '../net/protocol';
import { getClientId, loadNickname, roomCodeFromPath, roomLink, saveNickname, wsUrl, type KeyValueStore } from '../ui/identity';
import { LobbyScreen } from '../ui/lobbyScreen';
import { lobbyView, type LobbyState, type LobbyView } from '../ui/lobbyState';
import { StartMenu } from '../ui/menu';
import { RolePanel } from '../ui/rolePanel';
import type { Game } from './game';
import { MultiplayerSession } from './multiplayer';
import { createRoom } from './roomApi';

/** The room this tab is in (sessionStorage), so a reload rejoins it straight away. */
const ACTIVE_ROOM_KEY = 'kindrive.activeRoom';

/** Storage access can throw (blocked storage, sandboxed iframes); identity.ts catches per call. */
function storage(kind: 'local' | 'session'): KeyValueStore {
  const get = () => (kind === 'local' ? window.localStorage : window.sessionStorage);
  return { getItem: (k) => get().getItem(k), setItem: (k, v) => get().setItem(k, v) };
}

function readKey(store: KeyValueStore, key: string): string | null {
  try { return store.getItem(key); } catch { return null; }
}

function writeKey(store: KeyValueStore, key: string, value: string): void {
  try { store.setItem(key, value); } catch { /* the app works without it */ }
}

export class App {
  private session: MultiplayerSession | null = null;
  private readonly menu: StartMenu;
  private readonly lobby: LobbyScreen;
  private readonly runMenu: RolePanel;
  /** Screen of the last render (opens the run menu on arriving at out / waiting). */
  private lastScreen: LobbyView['screen'] | null = null;
  private readonly local = storage('local');
  private readonly tab = storage('session');
  private nickname: string;

  constructor(private readonly game: Game, uiRoot: HTMLElement) {
    this.nickname = loadNickname(this.local);
    this.menu = new StartMenu(uiRoot, {
      solo: () => this.solo(),
      create: (nickname) => void this.create(nickname),
      join: (code, nickname) => this.join(code, nickname),
    }, this.nickname);
    this.lobby = new LobbyScreen(uiRoot, {
      toggleReady: () => this.session?.toggleReady(),
      leave: () => this.leave(),
      retry: () => this.retry(),
      chooseRole: (role, seat) => this.session?.chooseRole(role, seat),
    }, (code) => roomLink(location.origin, code));
    this.runMenu = new RolePanel(uiRoot, {
      chooseRole: (role, seat) => this.session?.chooseRole(role, seat),
      leaveCar: () => this.session?.leaveCar(),
      leaveRoom: () => this.leave(),
    });
    game.runKeys.onEscape = () => {
      const s = this.session;
      if (s) this.runMenu.toggle(lobbyView(s.state));
    };
    game.runHud.onPickTarget = (id) => this.session?.watchTarget(id);
    // Hidden tab: the session pauses the car and tells the room at once (no frames run while hidden).
    document.addEventListener('visibilitychange', () => this.session?.setHidden(document.hidden));
    window.addEventListener('popstate', () => this.route());
  }

  /** Show what the URL asks for. `autoSolo` (?solo) skips the menu, for quick checks. */
  start(autoSolo: boolean): void {
    const code = roomCodeFromPath(location.pathname);
    if (code && this.nickname && readKey(this.tab, ACTIVE_ROOM_KEY) === code) {
      this.join(code, this.nickname); // a reload inside a room: same tab, same client id, same seat
    } else if (code) {
      this.menu.showJoin(code);
    } else if (autoSolo) {
      this.solo();
    } else {
      this.menu.showHome();
    }
  }

  get currentSession(): MultiplayerSession | null {
    return this.session;
  }

  private route(): void {
    const code = roomCodeFromPath(location.pathname);
    if (this.session && this.session.code === code) return;
    this.closeSession();
    this.lobby.hide();
    this.game.showMenu();
    if (code) this.menu.showJoin(code);
    else this.menu.showHome();
  }

  private solo(): void {
    this.closeSession();
    this.lobby.hide();
    this.menu.hide();
    this.game.startSolo();
  }

  private async create(nickname: string): Promise<void> {
    this.nickname = nickname;
    saveNickname(this.local, nickname);
    this.menu.setBusy(true, 'Creating a room…');
    try {
      const code = await createRoom();
      this.join(code, nickname);
    } catch (err) {
      this.menu.setBusy(false);
      this.menu.setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  private join(code: string, nickname: string): void {
    this.nickname = nickname;
    saveNickname(this.local, nickname);
    this.closeSession();
    const path = `${ROOM_LINK_PREFIX}${code}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    writeKey(this.tab, ACTIVE_ROOM_KEY, code);
    const session = new MultiplayerSession({
      code, url: wsUrl(location, code), nickname, clientId: getClientId(this.tab), host: this.game.runHost,
    });
    session.onChange = (state) => this.render(session, state);
    this.session = session;
    this.menu.hide();
    this.game.enterMultiplayer(session);
    session.setHidden(document.hidden);
    this.render(session, session.state);
    session.connect();
  }

  private retry(): void {
    const code = this.session?.code;
    if (code) this.join(code, this.nickname);
  }

  private leave(): void {
    this.closeSession();
    writeKey(this.tab, ACTIVE_ROOM_KEY, '');
    history.replaceState(null, '', '/');
    this.lobby.hide();
    this.game.showMenu();
    this.menu.showHome();
  }

  private closeSession(): void {
    this.runMenu.close();
    this.lastScreen = null;
    const s = this.session;
    if (!s) return;
    this.session = null;
    s.onChange = () => {};
    s.close();
  }

  private render(session: MultiplayerSession, state: LobbyState): void {
    if (session !== this.session) return;
    const view = lobbyView(state);
    this.lobby.render(view);
    this.runMenu.render(view);
    this.game.runHud.render(view);
    // Out of the run, or joined one under way: open the run menu once with the choices (ride, watch,
    // drive next run); closing it leaves the player watching.
    if ((view.screen === 'out' || view.screen === 'waiting') && view.screen !== this.lastScreen) this.runMenu.open(view);
    this.lastScreen = view.screen;
  }
}
