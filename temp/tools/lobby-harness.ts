// Dev-only harness (lobby-harness.html): the real panels on made-up rooms. In the console, or from a script in Brave (lobby/panels.mjs):
//   __show({ n: 4, mode: 'copilot', km: 5, lead: false, ready: [2], seats: { 1: [0, 1] } })   the lobby
//   __menu(), __join('H7KQ2M'), __results({...}), __runMenu({...}), __pause()                 the other panels
import type { LinkInfo } from '../../src/net/contracts';
import type { PlayerInfo, RoomSnapshot, RunResult } from '../../src/net/protocol';
import { PARTY } from '../../src/game/party';
import { choiceOf, type Mode, type RaceChoice } from '../../src/game/race';
import { LOOK_IDS } from '../../src/game/characters';
import { SettingsStore } from '../../src/game/settings';
import { mountSettings } from '../../src/ui/settings/index';
import { driverPickers } from '../../src/ui/carPicker';
import { LobbyScreen } from '../../src/ui/lobbyScreen';
import { initialLobbyState, lobbyReducer, lobbyView, type LobbyView } from '../../src/ui/lobbyState';
import { StartMenu } from '../../src/ui/menu';
import { modePicker, MODE_NAMES } from '../../src/ui/modePicker';
import { PausePanel } from '../../src/ui/pausePanel';
import { winsLine } from '../../src/ui/results';
import { ResultsPanel } from '../../src/ui/resultsPanel';
import { RolePanel } from '../../src/ui/rolePanel';
import { skyPicker } from '../../src/ui/skyPicker';
import { switchPicker } from '../../src/ui/switchPicker';

interface Case {
  n: number; mode?: Mode; km?: number; party?: number; strict?: boolean; cloth?: 'thin' | 'thick'; lead?: boolean; me?: number; names?: string[];
  ready?: number[]; off?: number[]; away?: number[]; watch?: number[]; seats?: Record<number, [car: number, seat: number]>; wins?: Record<number, number>;
  sky?: RoomSnapshot['sky']; traffic?: RoomSnapshot['traffic']; bumping?: boolean; endless?: boolean; denied?: 'seat-taken' | 'no-such-car' | 'not-now'; notice?: string; reconnecting?: boolean; code?: string;
}
const NAMES = ['Ann', 'Ben', 'Cem', 'Dana', 'Émilie', 'Finn', 'Gül', 'Hiro'], PATHS = ['direct', 'direct', 'relayed', 'direct', 'connecting', 'direct', 'direct', 'offline'] as const;
const root = document.getElementById('ui')!, store = new SettingsStore(null), log: string[] = [];
const did = (what: string) => (...a: unknown[]): void => { log.push([what, ...a.map((x) => JSON.stringify(x))].join(' ')); };
let mine = 0;
const raceOf = (s: Case): RaceChoice => (s.party !== undefined ? { ...PARTY[s.party] } : choiceOf(s.mode ?? 'cruise', s.km ?? 0, s.strict ?? false, s.cloth ? { cloth: s.cloth } : {}));

function roomOf(s: Case, phase: RoomSnapshot['phase'] = 'lobby'): RoomSnapshot {
  const names = s.names ?? NAMES, leader = s.lead === false ? 0 : (s.me ?? 0);
  mine = s.me ?? (s.lead === false ? 1 : 0);
  const players = Array.from({ length: s.n }, (_, id): PlayerInfo => ({
    id, nickname: names[id], connected: !s.off?.includes(id), ready: !!s.ready?.includes(id), restart: false, status: phase === 'running' ? 'driving' : 'lobby', leader: id === leader, away: !!s.away?.includes(id),
    role: s.seats?.[id] ? 'passenger' : s.watch?.includes(id) ? 'spectator' : 'driver', seat: s.seats?.[id] ? { car: s.seats[id][0], seat: s.seats[id][1] } : null, hazards: false, car: 'brz', look: LOOK_IDS[id % LOOK_IDS.length], ...(s.wins?.[id] ? { wins: s.wins[id] } : {}),
  }));
  return { code: s.code ?? 'H7KQ2M', phase, build: 'dev', players, run: null, sky: s.sky ?? { weather: 'random', time: 'random' }, race: raceOf(s), bumping: s.bumping ?? s.mode === 'chase', endless: s.endless ?? s.mode === 'chase', traffic: s.traffic ?? 'normal' };
}
function viewOf(s: Case, room: RoomSnapshot): LobbyView {
  let state = lobbyReducer(initialLobbyState(room.code), { type: 'connection', state: 'open' });
  state = lobbyReducer(state, { type: 'message', msg: { t: 'welcome', you: mine, room, now: 0 } });
  if (s.denied) state = lobbyReducer(state, { type: 'message', msg: { t: 'denied', reason: s.denied } });
  if (s.notice) state = lobbyReducer(state, { type: 'message', msg: { t: 'error', code: 'BAD_MESSAGE', message: s.notice } });
  if (s.reconnecting) state = lobbyReducer(state, { type: 'connection', state: 'reconnecting' });
  return lobbyView(state);
}

const soloSky = skyPicker(did('sky'), did('traffic'));
soloSky.show(store.get().sky, store.get().traffic, true);
const extra = switchPicker('respawns', 'Endless respawns', 'After a crash you drive on from the same place.', did('respawns'));
const menu = new StartMenu(root, { solo: did('solo'), create: did('create'), join: did('join'), named: did('named'), best: () => 'Your best in this traffic: 12.4 km, 3,250 points' }, 'Ann', driverPickers(store), soloSky.root);
const lobby = new LobbyScreen(root, {
  toggleReady: did('ready'), removePlayer: did('remove'), chooseBumping: did('bumping'), chooseEndless: did('endless'), leave: did('leave'), retry: did('retry'), chooseRole: did('role'),
  linkInfo: (id): LinkInfo | null => (id === mine ? null : { path: PATHS[id], delayMs: 14 + id * 9 }),
}, (code) => `https://kindrive.example.dev/r/${code}`, driverPickers(store), skyPicker(did('sky'), did('traffic')), modePicker(did('mode'), did('teams')));
let next: RaceChoice = choiceOf('cruise');
const runMenu = new RolePanel(root, { chooseRole: did('role'), leaveCar: did('leave-car'), leaveRoom: did('leave'), vote: did('vote'), voting: () => 'now', nextRace: () => next }, modePicker(did('mode'), null));
const results = new ResultsPanel(root, { ready: did('ready'), close: did('close'), restart: did('restart'), mainMenu: did('menu') }), pause = new PausePanel(root, { resume: did('resume'), restart: did('restart'), mainMenu: did('menu') });
mountSettings(document.body, store, { onOpenChange: () => {}, inRun: () => false });

const clear = (): void => { menu.hide(); lobby.hide(); runMenu.close(); results.hide(); pause.setOpen(false); };
Object.assign(window, {
  __log: log,
  /** The lobby; a second call is a redraw, as when the room changes. */
  __show: (s: Case) => { if (!lobby.visible) clear(); const room = roomOf(s); lobby.render(viewOf(s, room), room.sky, room.race, room.bumping, room.traffic); lobby.updateLinks(); },
  __fail: (code: 'ROOM_FULL' | 'VERSION_MISMATCH' | 'NOT_FOUND') => { clear(); lobby.render(lobbyView(lobbyReducer(initialLobbyState('H7KQ2M'), { type: 'fatal', code, message: '' }))); },
  __connecting: () => { clear(); lobby.render(lobbyView(initialLobbyState('H7KQ2M'))); },
  /** `more`: with another switch under the weather, to see that it fits. */
  __menu: (more?: boolean) => { clear(); menu.showHome(); extra.root.remove(); if (more === true) soloSky.root.after(extra.root); },
  __join: (code: string) => { clear(); menu.showJoin(code); },
  __pause: () => { clear(); pause.setOpen(true); },
  __runMenu: (s: Case & { status?: PlayerInfo['status']; crashed?: boolean }) => {
    clear();
    const room = roomOf(s, 'running');
    next = room.race;
    if (s.status) { const me = room.players[mine]; me.status = s.status; if (s.status !== 'driving') me.role = s.status === 'riding' ? 'passenger' : 'spectator'; }
    if (s.crashed) runMenu.setCrashed('driver');
    runMenu.open(viewOf(s, room));
  },
  __results: (s: Case & { done?: boolean }) => {
    clear();
    const room = roomOf(s), mode = s.mode ?? 'cruise', metres = [8420, 6110, 5980, 3120, 2890, 1770, 940, 310];
    const all = Array.from({ length: s.n }, (_, i): RunResult => ({ id: i, nickname: (s.names ?? NAMES)[i], distance: metres[i], timeMs: metres[i] * 26, outcome: mode === 'race' && i < 2 ? 'finished' : 'crashed', ...(mode === 'race' && i < 2 ? { raceMs: 158_300 + i * 2_410 } : {}), pass: 60 - i * 7 }));
    results.showRoom(all, mine, 'kmh', !!s.done, 1250, room.race, winsLine(room.players), (id) => LOOK_IDS[id % LOOK_IDS.length], s.party !== undefined ? MODE_NAMES.last : '', s.done ? 'Waiting for Ben.' : '');
  },
  __solo: () => { clear(); results.showSolo({ id: 0, nickname: '', distance: 8420, timeMs: 251_000, outcome: 'crashed' }, 'kmh', { points: 3250, count: 41, longest: 7 }, { before: { distance: 6100, points: 4100 }, distance: true, points: false }); },
});
menu.showHome();
document.documentElement.dataset.up = '1';
