// The app around the game loop: the start menu, routes (`/` and `/r/CODE`), creating and joining
// rooms, the lobby screens (with the role picker), the run menu (Esc) and the hidden-tab rule. Owns at
// most one MultiplayerSession; the Game runs it inside the frame loop, and the session's state changes
// re-render the lobby, the run menu and the run HUD.
//
// P4: the crash menu is the run menu with crash wording, opened when the game's crash flow says so (not at
// once when the room marks you out: your ragdoll gets the camera first); closing it or picking a seat or
// spectating hands the camera back. When a run ends, the lobby waits for the session's epilogue, then the
// results panel shows the room's results until "Ready for the next run" or "Back to the lobby". Solo: the
// game hands its result over after your crash; Esc pauses (there is no room to keep going for).
import { BUILD_ID, ROOM_LINK_PREFIX, type PlayerRole, type RoomSnapshot, type RunResult, type SeatRef } from '../net/protocol';
import { getClientId, loadNickname, roomCodeFromPath, roomLink, saveNickname, wsUrl, type KeyValueStore } from '../ui/identity';
import { LobbyDoor } from '../ui/lobbyDoor';
import { findPlayer, initialLobbyState, lobbyReducer, lobbyView, readyText, waitLine, type LobbyState, type LobbyView } from '../ui/lobbyState';
import type { SettingsStore } from './settings';
import { driverPickers } from '../ui/carPicker';
import { DEFAULT_LOOK, type LookId } from './characters';
import { MODE_NAMES, modePicker } from '../ui/modePicker';
import { skyPicker } from '../ui/skyPicker';
import { switchPicker } from '../ui/switchPicker';
import { RANDOM_SKY } from '../world/conditions';
import { StartMenu } from '../ui/menu';
import { PausePanel } from '../ui/pausePanel';
import { bestLine, winsLine } from '../ui/results';
import { ResultsPanel } from '../ui/resultsPanel';
import { RolePanel } from '../ui/rolePanel';
import type { Game } from './game';
import type { MultiplayerSession } from './multiplayer';
import { CRUISE, modeOf } from './race';
import { createRoom, roomsClosed } from './roomApi';

/** The room this tab is in (sessionStorage), so a reload rejoins it straight away. */
const ACTIVE_ROOM_KEY = 'kindrive.activeRoom';
/** What only rooms need is a file of its own: it comes with a room's link at once, else a moment after the menu. */
let rooms: Promise<typeof import('./multiplayer')> | null = null;
const roomPart = (): Promise<typeof import('./multiplayer')> => (rooms ??= import('./multiplayer').catch((err: unknown) => { rooms = null; throw err; }));
const ROOM_PART_AFTER_MS = 1500;
/** How often the lobby's link lights, and the vote in the run menu, are brought up to date. */
const LINK_LIGHT_MS = 1000;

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
  private roadIsUp = false;
  private readyLater = false;
  private readonly menu: StartMenu;
  private readonly lobby: LobbyDoor;
  private readonly runMenu: RolePanel;
  private readonly results: ResultsPanel;
  private readonly faces: { of: MultiplayerSession | null; looks: Map<number, LookId> } = { of: null, looks: new Map() };
  private readonly pausePanel: PausePanel;
  /** Screen of the last render (opens the run menu on arriving at out / waiting). */
  private lastScreen: LobbyView['screen'] | null = null;
  /** The run of the last render (-1: none). */
  private menuRun = -1;
  private readonly local = storage('local');
  private readonly tab = storage('session');
  private nickname: string;

  constructor(private readonly game: Game, uiRoot: HTMLElement, private readonly store: SettingsStore) {
    game.ownName = this.nickname = loadNickname(this.local);
    const soloSky = skyPicker((sky) => store.update({ sky }), (traffic) => store.update({ traffic }));
    const soloBack = switchPicker('solo-endless', 'Endless respawns', 'After a crash you are back on the road a moment later. The way to the first crash counts for your record.', (endless) => store.update({ endless }));
    store.subscribe((s) => {
      soloBack.show(s.endless, true);
      soloSky.show(s.sky, s.traffic, true);
      this.session?.chooseCar(s.driving.car);
      this.session?.chooseLook(s.driving.look);
      if (this.menu.visible) this.menu.showBest(); // in the units chosen now
    });
    soloSky.show(store.get().sky, store.get().traffic, true);
    soloBack.show(store.get().endless, true);
    this.menu = new StartMenu(uiRoot, {
      solo: () => this.solo(),
      create: (nickname) => void this.create(nickname),
      join: (code, nickname) => this.join(code, nickname),
      named: (nickname) => { game.ownName = this.nickname = nickname; saveNickname(this.local, nickname); }, // (kept, or a solo drive would not know it the next time)
      best: () => bestLine(game.best.read().of(store.get().traffic), game.speedUnits),
    }, this.nickname, driverPickers(store), soloSky.root, soloBack.root);
    this.lobby = new LobbyDoor(uiRoot, {
      toggleReady: () => this.sayReady(),
      readySoon: () => this.readyLater,
      removePlayer: (id) => this.session?.removePlayer(id),
      leave: () => this.leave(),
      retry: () => this.retry(),
      chooseRole: (role, seat) => this.session?.chooseRole(role, seat),
      chooseEndless: (on) => this.session?.chooseEndless(on),
      linkInfo: (id) => this.session?.linkInfo(id) ?? null,
      chooseBumping: (on) => this.session?.chooseBumping(on),
    }, (code) => roomLink(location.origin, code), driverPickers(store), skyPicker((sky) => this.session?.chooseSky(sky), (traffic) => this.session?.chooseTraffic(traffic)), modePicker((race) => this.session?.chooseRace(race), () => this.session?.makeTeams()));
    this.runMenu = new RolePanel(uiRoot, {
      chooseRole: (role, seat) => this.chooseRunRole(role, seat),
      leaveCar: () => this.session?.leaveCar(),
      leaveRoom: () => this.leave(),
      vote: () => this.session?.toggleRestart(),
      voting: () => this.session?.voting ?? 'none',
      nextRace: () => this.session?.race ?? null,
    }, modePicker((race) => this.session?.chooseRace(race), null));
    // Closing the crash menu hands the camera back from your ragdoll (not when the run ending closed it).
    this.runMenu.onClose = (byPlayer) => {
      if (byPlayer) game.leaveCrashCamera();
    };
    const ready = (): void => {
      const s = this.session;
      if (s && !findPlayer(s.state.room, s.you)?.ready) s.toggleReady();
      this.dismissResults();
    };
    // R means "again" everywhere: on the results it says you are ready.
    game.onLobbyRestartKey = () => {
      if (this.results.mode !== 'room') return false;
      ready();
      return true;
    };
    this.results = new ResultsPanel(uiRoot, {
      ready,
      close: () => this.dismissResults(),
      restart: () => game.restartRun(),
      mainMenu: () => this.mainMenu(),
    });
    this.pausePanel = new PausePanel(uiRoot, {
      resume: () => game.toggleSoloPause(),
      restart: () => game.restartRun(),
      mainMenu: () => this.mainMenu(),
    });
    game.onSoloPause = (paused) => this.pausePanel.setOpen(paused);
    game.onCrashMenu = () => this.openCrashMenu();
    game.onRideUndone = () => { if (this.runMenu.isCrashMenu) this.runMenu.close(false); };
    game.onSoloResult = (result, outcome) => {
      if (result && outcome) this.results.showSolo(result, game.speedUnits, game.passes, outcome);
      else if (this.results.mode === 'solo') this.results.hide();
    };
    game.runKeys.onEscape = () => {
      const s = this.session;
      if (!s) return game.toggleSoloPause();
      if (!this.runMenu.isOpen && game.crashCameraActive) this.openCrashMenu(); // skip the wait
      else this.runMenu.toggle(lobbyView(s.state));
    };
    game.runHud.onPickTarget = (id) => this.session?.watchTarget(id);
    // Hidden tab: the session pauses the car and tells the room at once (no frames run while hidden).
    document.addEventListener('visibilitychange', () => this.session?.setHidden(document.hidden));
    // Someone is here (the room's away rule). Capture phase: the panels keep their keys to themselves.
    const active = () => this.session?.noteActivity();
    for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel']) {
      window.addEventListener(type, active, { capture: true, passive: true });
    }
    window.addEventListener('popstate', () => this.route());
    const early = (): void => { roomPart().catch(() => { /* asked for again when it is needed */ }); };
    if (roomCodeFromPath(location.pathname)) early(); else setTimeout(early, ROOM_PART_AFTER_MS);
    setInterval(() => { this.lobby.updateLinks(); this.runMenu.tick(); }, LINK_LIGHT_MS);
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
      this.showHome();
    }
  }

  get currentSession(): MultiplayerSession | null {
    return this.session;
  }

  private route(): void {
    const code = roomCodeFromPath(location.pathname);
    this.asked++;
    if (this.session && this.session.code === code) return;
    this.made = '';
    this.closeSession();
    this.lobby.hide();
    this.game.showMenu();
    if (code) this.menu.showJoin(code);
    else this.showHome();
  }

  private solo(): void {
    this.asked++;
    this.closeSession();
    this.lobby.hide();
    this.menu.hide();
    this.game.startSolo();
  }

  /** Counts what the player asked for: a new room that comes after they went elsewhere (the browser's Back) is not joined. */
  private asked = 0;
  /**
   * The room this page made, until we have been in it: it starts with the weather, time and traffic picked in the menu. Its code comes
   * into the address only when we are in (render): whoever is in first leads, and before that nobody else can have the link.
   */
  private made = '';
  /** How many were in the room, and whether the results were on screen, when we last looked: what changes is heard. */
  private here = 0;
  private over = false;

  private closedAt = Number.NEGATIVE_INFINITY;
  private closedWhy: string | null = null;

  /** The start menu; a line in it says so when no room can be made today (asked at most once a minute). */
  private showHome(): void {
    this.menu.showHome();
    if (this.closedWhy) this.menu.setStatus(this.closedWhy);
    if (performance.now() - this.closedAt < 60_000) return;
    this.closedAt = performance.now();
    void roomsClosed().then((why) => {
      const before = this.closedWhy;
      this.closedWhy = why;
      if (this.menu.atHome || (before && this.menu.status === before)) this.menu.setStatus(why);
    });
  }

  private async create(nickname: string): Promise<void> {
    this.nickname = nickname;
    saveNickname(this.local, nickname);
    this.menu.setBusy(true, 'Creating a room…');
    const mine = ++this.asked;
    try {
      const code = await createRoom();
      if (mine !== this.asked) return;
      this.made = code;
      history.pushState(null, '', '/'); // (the step from the menu into the room: Back leads out of it from now on)
      this.join(code, nickname);
    } catch (err) {
      if (mine !== this.asked) return;
      this.menu.setBusy(false);
      this.menu.setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  private join(code: string, nickname: string): void {
    this.nickname = nickname;
    saveNickname(this.local, nickname);
    this.closeSession();
    const path = `${ROOM_LINK_PREFIX}${code}`;
    if (code !== this.made && location.pathname !== path) history.pushState(null, '', path);
    writeKey(this.tab, ACTIVE_ROOM_KEY, code);
    const mine = ++this.asked;
    this.menu.setBusy(true, 'Joining…'); // (until its file is here: mostly it is)
    roomPart().then((part) => { if (mine === this.asked) this.enter(part, code, nickname); }, () => {
      if (mine !== this.asked) return;
      this.menu.setBusy(false);
      this.menu.showJoin(code);
      this.menu.setStatus('A part of the game did not load. Check your connection and try again.', true);
    });
  }

  private enter(part: typeof import('./multiplayer'), code: string, nickname: string): void {
    const session = new part.MultiplayerSession({
      code, url: wsUrl(location, code), nickname, clientId: getClientId(this.tab), host: this.game.runHost,
      store: this.tab, // our crash in the current run survives a reload of this tab
      ...(code === this.made ? { sky: this.store.get().sky, traffic: this.store.get().traffic } : {}),
    });
    session.onChange = (state) => this.render(session, state);
    this.session = session;
    this.menu.hide();
    this.game.enterMultiplayer(session);
    session.setHidden(document.hidden);
    session.chooseCar(this.store.get().driving.car);
    session.chooseLook(this.store.get().driving.look);
    this.render(session, session.state);
    session.connect();
  }

  private retry(): void {
    const code = this.session?.code;
    if (code) this.join(code, this.nickname);
  }

  private leave(): void {
    this.asked++;
    this.made = '';
    this.closeSession();
    writeKey(this.tab, ACTIVE_ROOM_KEY, '');
    history.replaceState(null, '', '/');
    this.lobby.hide();
    this.game.showMenu();
    this.showHome();
  }

  /** Solo: back to the start menu (pause panel, crash result). */
  private mainMenu(): void {
    this.game.showMenu();
    this.showHome();
  }

  /** Run menu choice: a seat or spectating also hands the camera back from your ragdoll. */
  private chooseRunRole(role: PlayerRole, seat?: SeatRef): void {
    this.session?.chooseRole(role, seat);
    if (role !== 'driver') this.game.leaveCrashCamera();
  }

  /** The crash menu: the run menu with crash wording (ride along in a car with a free seat, or watch). */
  private openCrashMenu(): void {
    const s = this.session;
    if (!s) return;
    this.runMenu.setCrashed(s.comesBack ? 'back' : this.game.crash.flow.source === 'ride' ? 'rider' : 'driver', this.game.byBomb ? 'The bomb went off' : undefined);
    this.runMenu.open(lobbyView(s.state));
    if (this.runMenu.isOpen) this.game.crashMenuOpened();
    else this.runMenu.setCrashed(null); // not a run screen any more (the run just ended)
  }

  private dismissResults(): void {
    const s = this.session;
    s?.dismissResults(); // per session: results in another room show as usual
    this.results.hide();
    if (s) this.render(s, s.state);
  }

  /** The road is drawn from now on (main.ts). */
  roadReady(): void {
    this.roadIsUp = true;
    if (this.readyLater) this.sayReady();
  }

  /** "I'm ready", or not any more. Before there is a road to see the room is not told: a run would begin, and we would drive into the dark. */
  private sayReady(): void {
    const s = this.session;
    if (!s) return;
    if (this.roadIsUp || findPlayer(s.state.room, s.you)?.ready) { this.readyLater = false; s.toggleReady(); } else this.readyLater = !this.readyLater;
    this.render(s, s.state);
  }

  private closeSession(): void {
    this.readyLater = false;
    this.runMenu.close();
    if (this.results.mode === 'room') this.results.hide();
    this.lastScreen = null;
    this.menuRun = -1;
    const s = this.session;
    if (!s) return;
    this.session = null;
    this.here = 0;
    this.over = false;
    s.onChange = () => {};
    s.close();
  }

  private render(session: MultiplayerSession, state: LobbyState): void {
    if (session !== this.session) return;
    if (state.room && this.made) { // from now on the room knows better
      if (session.code === this.made) history.replaceState(null, '', `${ROOM_LINK_PREFIX}${session.code}`);
      this.made = '';
    }
    const view = lobbyView(state);
    // A run just ended: everyone keeps watching it (the epilogue), then the results, then the lobby.
    const results = state.room?.results ?? null;
    const showResults = session.resultsReady && results !== null && results.length > 0;
    // Who they looked like when the run ended: later somebody may be gone, or somebody new have the place.
    if (this.faces.of !== session || results === null) { this.faces.of = session; this.faces.looks.clear(); }
    if (results !== null && this.faces.looks.size === 0) for (const r of results) this.faces.looks.set(r.id, session.lookOf(r.id));
    this.soundOf(state, showResults);
    if (session.inEpilogue || showResults) this.lobby.hide();
    else this.lobby.render(view, session.sky, session.race, session.bumping, session.traffic, session.endless);
    // A restart leads from one run right into the next: a menu opened in the last one is not to stand over it. (Whoever does not drive gets it anew, below.)
    const run = state.room?.run?.runId ?? -1;
    if (run >= 0 && this.menuRun >= 0 && run !== this.menuRun) { this.runMenu.close(false); this.game.leaveCrashCamera(); this.lastScreen = null; }
    this.menuRun = run;
    this.runMenu.render(view);
    this.game.runHud.render(view);
    if (showResults && results) this.results.showRoom(results, state.you, this.game.speedUnits, !!view.me?.ready, this.game.passes.points, state.room?.raced, winsLine(state.room?.players ?? []), (id) => this.faces.looks.get(id) ?? DEFAULT_LOOK, session.race.party ? MODE_NAMES[modeOf(session.race)] : '', this.resultsWait(view));
    else if (this.results.mode === 'room') this.results.hide();
    // Out of the run, or joined one under way: open the run menu once with the choices (ride, watch,
    // drive next run); closing it leaves the player watching. After a crash it waits for the crash menu.
    const arrived = (view.screen === 'out' || view.screen === 'waiting') && view.screen !== this.lastScreen;
    if (arrived && !this.game.crashCameraActive) this.runMenu.open(view);
    this.lastScreen = view.screen;
  }

  /** On the results: how many are ready, and who is not. */
  private resultsWait(view: LobbyView): string {
    const p = view.ready, here = view.players.reduce((n, q) => n + (q.connected ? 1 : 0), 0);
    if (!p || here < 2 || p.ready === 0) return '';
    const line = waitLine(p, view.me, here);
    return p.blocked ? line : `${readyText(p)}. ${line}`.trim();
  }

  /** Friends coming and going, and the end of a run, can be heard. */
  private soundOf(state: LobbyState, over: boolean): void {
    if (!state.room) return;
    let here = 0;
    for (const p of state.room.players) if (p.connected) here++;
    if (this.here > 0 && here !== this.here) this.game.sound.play(here > this.here ? 'join' : 'leave', 'ui');
    this.here = here;
    if (over && !this.over) this.game.sound.play('over', 'ui');
    this.over = over;
  }

  // ---------------------------------------------------------------- browser checks (console only)

  /** The results panel with made-up results, as the room sends them (`you`: whose row is highlighted). */
  debugResults(results: RunResult[], you = 0): void {
    this.results.showRoom(results, you, this.game.speedUnits, false);
  }

  /**
   * The crash menu over a made-up room (no server needed): you (slot 0) crashed and are out; P1 drives with
   * two free seats, P2 drives with a full car. Its buttons act on no session.
   */
  debugCrashMenu(): void {
    const p = (id: number, over: Partial<RoomSnapshot['players'][number]>) => ({
      id, nickname: ['Ann', 'Ben', 'Cy', 'Dee', 'Eli', 'Fay'][id], connected: true, ready: false, restart: false, status: 'driving' as const,
      leader: id === 0, away: false, role: 'driver' as const, seat: null, hazards: false, car: 'fortuner' as const, ...over,
    });
    const room: RoomSnapshot = {
      code: 'DEBUG2', phase: 'running', build: BUILD_ID, run: { runId: 1, seed: 1, t0: 0, sky: RANDOM_SKY, cars: Array<null>(8).fill(null), race: CRUISE }, sky: RANDOM_SKY, race: CRUISE,
      players: [
        p(0, { status: 'out' }), p(1, {}), p(2, {}),
        p(3, { status: 'riding', role: 'passenger', seat: { car: 1, seat: 1 } }),
        p(4, { status: 'riding', role: 'passenger', seat: { car: 2, seat: 1 } }),
        p(5, { status: 'riding', role: 'passenger', seat: { car: 2, seat: 2 } }),
      ],
    };
    const state = lobbyReducer(initialLobbyState('DEBUG2'), { type: 'message', msg: { t: 'welcome', you: 0, room, now: 0 } });
    this.runMenu.setCrashed('driver');
    this.runMenu.open(lobbyView(state));
  }
}
