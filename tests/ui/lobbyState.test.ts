import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { describe, expect, it } from 'vitest';
import {
  initialLobbyState, isRunScreen, lobbyReducer, lobbyView, nextChoice, opensAgain, playerTag, readyProgress, readyText, restartProgress, restartText, roleChoices,
  findPlayer, roleText, runToStart, SEAT_NAMES, viewModeOf, waitLine, type LobbyAction, type LobbyState,
} from '../../src/ui/lobbyState';
import { BUILD_ID, MAX_PLAYERS, type PlayerInfo, type RoomSnapshot } from '../../src/net/protocol';
import { PARTY } from '../../src/game/party';
import { choiceOf } from '../../src/game/race';
import { choiceName } from '../../src/ui/modePicker';

const player = (id: number, over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  id, nickname: `P${id}`, connected: true, ready: false, restart: false, status: 'lobby', leader: id === 0, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over,
});

const room = (over: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  code: 'ABC234', phase: 'lobby', players: [player(0), player(1)], run: null, build: BUILD_ID, sky: RANDOM_SKY, race: CRUISE, ...over,
});

const running = (players: PlayerInfo[], runId = 1): RoomSnapshot =>
  room({ phase: 'running', players, run: { runId, seed: 99, t0: 1_000_000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } });

function apply(...actions: LobbyAction[]): LobbyState {
  return actions.reduce(lobbyReducer, initialLobbyState('ABC234'));
}

const welcome = (r: RoomSnapshot, you = 1): LobbyAction => ({ type: 'message', msg: { t: 'welcome', you, room: r, now: 0 } });
const roomMsg = (r: RoomSnapshot): LobbyAction => ({ type: 'message', msg: { t: 'room', room: r } });

describe('what the next run will be', () => {
  it('is told during a run, once the leader has picked something else than what is played', () => {
    const run = running([player(0, { status: 'driving' }), player(1, { status: 'driving' })]);
    expect(nextChoice(run)).toBeNull();
    expect(nextChoice({ ...run, race: choiceOf('race', 5) })).toEqual({ km: 5, strict: false });
    expect(nextChoice(room({ race: choiceOf('race', 5) }))).toBeNull(); // (in the lobby everybody sees it anyway)
    expect(nextChoice(null)).toBeNull();
    expect([CRUISE, choiceOf('race', 20), choiceOf('last'), choiceOf('copilot'), PARTY[2]].map(choiceName)).toEqual(['Cruise', 'Race, 20 km', 'Last one out', 'Co-pilot, 5 km', 'Party night, Police chase, 5 km']);
  });
});

describe('lobby reducer', () => {
  it('starts connecting, then shows the lobby after the welcome', () => {
    const s0 = initialLobbyState('ABC234');
    expect(lobbyView(s0).screen).toBe('connecting');
    const s1 = apply({ type: 'connection', state: 'open' }, welcome(room()));
    const v = lobbyView(s1);
    expect(v.screen).toBe('lobby');
    expect(v.me?.id).toBe(1);
    expect(v.players.map((p) => p.id)).toEqual([0, 1]);
    expect(v.code).toBe('ABC234');
  });

  it('follows room broadcasts (ready states, new players)', () => {
    const s = apply(welcome(room()), roomMsg(room({ players: [player(0, { ready: true }), player(1, { ready: true }), player(2)] })));
    const v = lobbyView(s);
    expect(v.me?.ready).toBe(true);
    expect(v.players).toHaveLength(3);
  });

  it('lists players in slot order', () => {
    const s = apply(welcome(room({ players: [player(3), player(0), player(1)] })));
    expect(lobbyView(s).players.map((p) => p.id)).toEqual([0, 1, 3]);
  });

  it('returns the same state object for messages that change nothing (no needless re-render)', () => {
    const s1 = apply(welcome(room()));
    const s2 = lobbyReducer(s1, { type: 'message', msg: { t: 'pong', t1: 1, t2: 2 } });
    expect(s2).toBe(s1);
    const s3 = lobbyReducer(s1, { type: 'connection', state: s1.connection });
    expect(s3).toBe(s1);
  });

  it('shows the run screen for a driving player, waiting for a mid-run joiner, out after the grace', () => {
    const driving = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'driving' })])));
    expect(lobbyView(driving).screen).toBe('run');
    const paused = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'paused' })])));
    expect(lobbyView(paused).screen).toBe('run');
    const waiting = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'waiting' })])));
    expect(lobbyView(waiting).screen).toBe('waiting');
    const out = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'out' })])));
    expect(lobbyView(out).screen).toBe('out');
  });

  it('flags reconnecting without losing the room', () => {
    const s = apply(welcome(room()), { type: 'connection', state: 'reconnecting' });
    const v = lobbyView(s);
    expect(v.reconnecting).toBe(true);
    expect(v.screen).toBe('lobby');
    expect(lobbyView(lobbyReducer(s, { type: 'connection', state: 'open' })).reconnecting).toBe(false);
  });

  it('says when a full day is over, in the player\'s own time', () => {
    const v = lobbyView(apply({ type: 'fatal', code: 'DAY_FULL', message: 'full' }));
    expect(v.error?.title).toBe('KinDrive is full for today');
    expect(v.error?.action).toBe('menu');
    expect(opensAgain(Date.UTC(2027, 0, 5, 20, 30))).toMatch(/in 3 h 30 min\.$/);
    expect(opensAgain(Date.UTC(2027, 0, 5, 23, 48))).toMatch(/in 12 min\.$/);
  });

  it('shows "lobby full" for ROOM_FULL, and a later close does not replace it', () => {
    const s = apply(
      { type: 'fatal', code: 'ROOM_FULL', message: 'full' },
      { type: 'connection', state: 'closed' },
    );
    const v = lobbyView(s);
    expect(v.screen).toBe('error');
    expect(v.error?.title).toBe(`This lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS})`);
    expect(v.error?.action).toBe('menu');
  });

  it('lets a fatal error replace an earlier "connection lost" (close and error can arrive in either order)', () => {
    const s = apply(
      { type: 'connection', state: 'open' },
      { type: 'connection', state: 'closed' },
      { type: 'fatal', code: 'VERSION_MISMATCH', message: 'build' },
    );
    expect(lobbyView(s).error?.action).toBe('reload');
  });

  it('treats a fatal error sent as an error message like onFatal (idempotent)', () => {
    const s = apply({ type: 'message', msg: { t: 'error', code: 'ROOM_FULL', message: 'full' } });
    expect(lobbyView(s).screen).toBe('error');
    const again = lobbyReducer(s, { type: 'fatal', code: 'ROOM_FULL', message: 'full' });
    expect(again).toBe(s);
  });

  it('keeps non-fatal server errors as a notice', () => {
    const s = apply(welcome(room()), { type: 'message', msg: { t: 'error', code: 'RATE_LIMITED', message: 'slow down' } });
    const v = lobbyView(s);
    expect(v.screen).toBe('lobby');
    expect(v.notice).toBe('slow down');
  });

  it('shows the version mismatch when the room was created on another build', () => {
    const s = apply(welcome(room({ build: `${BUILD_ID}-other` })));
    const v = lobbyView(s);
    expect(v.screen).toBe('error');
    expect(v.error?.title).toMatch(/different version/);
    expect(v.error?.action).toBe('reload');
  });

  it('says "connection lost" after a close once connected, "could not connect" before that', () => {
    const lost = apply({ type: 'connection', state: 'open' }, welcome(room()), { type: 'connection', state: 'closed' });
    expect(lobbyView(lost).error?.title).toMatch(/Connection lost/);
    expect(lobbyView(lost).error?.action).toBe('retry');
    const never = apply({ type: 'connection', state: 'closed' });
    expect(lobbyView(never).error?.title).toMatch(/Couldn't connect/);
    const failed = apply({ type: 'failed', message: 'not implemented' });
    expect(lobbyView(failed).error?.detail).toMatch(/not implemented/);
  });

  it('ignores everything after a failure', () => {
    const s = apply({ type: 'fatal', code: 'NOT_FOUND', message: 'nope' });
    expect(lobbyReducer(s, welcome(room()))).toBe(s);
  });
});

describe('restart progress', () => {
  it('counts connected players only and names who has not pressed', () => {
    const r = running([
      player(0, { status: 'driving', restart: true }),
      player(1, { status: 'driving', restart: false, nickname: 'Bea' }),
      player(2, { status: 'out', restart: true }),
      player(3, { status: 'paused', connected: false, restart: false }),
    ]);
    const p = restartProgress(r, 0)!;
    expect(p.pressed).toBe(2);
    expect(p.total).toBe(3);
    expect(p.youPressed).toBe(true);
    expect(p.waitingFor).toEqual(['Bea']);
    expect(restartText(p)).toBe('2 of 3 pressed restart');
  });

  it('leaves away players out of the count and out of "waiting for"', () => {
    const r = running([
      player(0, { status: 'driving', restart: true }),
      player(1, { status: 'driving', restart: false, nickname: 'Bea' }),
      player(2, { status: 'out', restart: false, nickname: 'Afk', away: true }),
    ]);
    const p = restartProgress(r, 0)!;
    expect(p.pressed).toBe(1);
    expect(p.total).toBe(2);
    expect(p.waitingFor).toEqual(['Bea']);
    expect(restartText(p)).toBe('1 of 2 pressed restart');
  });

  it('does not count an away player who had pressed', () => {
    const r = running([
      player(0, { status: 'driving', restart: true }),
      player(1, { status: 'paused', restart: true, away: true }),
    ]);
    const p = restartProgress(r, 0)!;
    expect(p.pressed).toBe(1);
    expect(p.total).toBe(1);
  });

  it('says someone has to drive next run when everyone pressed and the run still did not restart', () => {
    const p = restartProgress(running([player(0, { status: 'out', restart: true }), player(1, { status: 'spectating', role: 'spectator', restart: true })]), 0)!;
    expect(p.blocked).toBe(true);
    expect(restartText(p)).toMatch(/has to drive/i);
    const q = restartProgress(running([player(0, { status: 'driving', restart: true }), player(1, { status: 'driving' })]), 0)!;
    expect(q.blocked).toBe(false);
    expect(restartText(q)).toBe('1 of 2 pressed restart');
  });

  it('is only shown while a run is in progress', () => {
    expect(restartProgress(room(), 0)).toBeNull();
    const s = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'driving' })])));
    expect(lobbyView(s).restart).not.toBeNull();
  });
});

describe('ready progress', () => {
  it('says in one line what the lobby waits for, to each player their own', () => {
    const line = (players: PlayerInfo[], you: number) => { const r = room({ players }); return waitLine(readyProgress(r), findPlayer(r, you), players.filter((p) => p.connected).length); };
    const ann = player(0, { nickname: 'Ann' }), bea = player(1, { nickname: 'Bea' }), on = { ready: true };
    expect(line([ann], 0)).toBe('Nobody else is here yet. Send the link.'); expect(line([{ ...ann, ...on }], 0)).toBe(''); expect(line([ann, { ...bea, connected: false }], 0)).toBe('Nobody else is here yet. Send the link.');
    expect(line([ann, bea], 0)).toBe(''); expect(line([{ ...ann, ...on }, bea], 0)).toBe('Waiting for Bea.'); expect(line([{ ...ann, ...on }, bea], 1)).toBe('Everybody waits for you.'); expect(line([{ ...ann, ...on }, { ...bea, ...on }], 0)).toBe('');
    expect(line([ann, { ...bea, away: true }], 0)).toBe(''); expect(line([ann, { ...bea, ...on, away: true }], 0)).toBe(''); expect(line([ann, { ...bea, ...on }, player(2, { away: true })], 0)).toBe('Everybody waits for you.'); // (somebody must be waiting)
    const five = [{ ...ann, ...on }, ...[1, 2, 3, 4].map((id) => player(id))]; expect(line(five, 0)).toBe('Waiting for 4 players.'); expect(line(five.slice(0, 4), 0)).toBe('Waiting for P1, P2, P3.');
    expect(line([{ ...ann, ...on, role: 'spectator' }, { ...bea, ...on, role: 'spectator' }], 0)).toMatch(/someone has to drive/);
  });

  it('whoever comes in the middle of a run drives in the next one, without a word', () => {
    const late = running([player(0, { status: 'driving' }), player(1, { status: 'waiting' })]);
    expect(roleChoices(late, 1, null)!.drivesNext).toBe(true); expect(roleChoices(late, 1, 'spectator')!.drivesNext).toBe(false);
  });

  it('counts connected players who are not away', () => {
    const r = room({
      players: [
        player(0, { ready: true }),
        player(1, { ready: false, nickname: 'Bea' }),
        player(2, { ready: false, nickname: 'Afk', away: true }),
        player(3, { ready: true, connected: false }),
      ],
    });
    const p = readyProgress(r)!;
    expect(p.ready).toBe(1);
    expect(p.total).toBe(2);
    expect(p.waitingFor).toEqual(['Bea']);
    expect(readyText(p)).toBe('1 of 2 ready');
  });

  it('says someone has to drive when everyone is ready but nobody picked a car (the run cannot start)', () => {
    const r = room({ players: [player(0, { ready: true, role: 'spectator' }), player(1, { ready: true, role: 'passenger', seat: { car: 0, seat: 1 } })] });
    const p = readyProgress(r)!;
    expect(p.blocked).toBe(true);
    expect(readyText(p)).toMatch(/has to drive/i);
    // Co-pilot seats the teams anew at the start: one of those who are here drives. Only watchers start nothing there, either.
    const team = [player(0, { away: true }), player(1, { ready: true, role: 'passenger', seat: { car: 0, seat: 1 } })];
    expect(readyProgress(room({ players: team }))!.blocked).toBe(true);
    expect(readyProgress(room({ players: team, race: { km: 5, strict: false, mode: 'copilot' } }))!.blocked).toBe(false);
    expect(readyProgress(room({ players: [player(0, { ready: true, role: 'spectator' })], race: { km: 5, strict: false, mode: 'copilot' } }))!.blocked).toBe(true);
    // Someone not ready yet: the ordinary count.
    const q = readyProgress(room({ players: [player(0, { ready: true, role: 'spectator' }), player(1, { role: 'spectator' })] }))!;
    expect(q.blocked).toBe(false);
    expect(readyText(q)).toBe('1 of 2 ready');
  });

  it('does not ask for a driver when there is one: the room only waits out the gap after the last start', () => {
    const p = readyProgress(room({ players: [player(0, { ready: true }), player(1, { ready: true, role: 'spectator' })] }))!;
    expect(p.blocked).toBe(false);
    expect(readyText(p)).toBe('2 of 2 ready');
    // In a run the page cannot know who drives next: the text holds either way.
    const all = restartProgress(running([player(0, { status: 'driving', restart: true }), player(1, { status: 'out', restart: true })]), 0)!;
    expect(restartText(all)).toMatch(/if it does not start in a few seconds/i);
  });

  it('is shown in the lobby only', () => {
    const s = apply(welcome(room({ players: [player(0, { ready: true }), player(1)] })));
    expect(lobbyView(s).ready).toEqual({ ready: 1, total: 2, waitingFor: ['P1'], blocked: false });
    expect(readyProgress(running([player(0, { status: 'driving' })]))).toBeNull();
  });
});

describe('away players', () => {
  it('are marked away in the view', () => {
    const s = apply(welcome(room({ players: [player(0), player(1), player(2, { away: true })] })));
    const v = lobbyView(s);
    expect(v.players.map((p) => p.away)).toEqual([false, false, true]);
    expect(playerTag(v.players[2], 'lobby')).toBe('away');
    expect(playerTag(v.players[1], 'lobby')).toBe('not ready');
  });

  it('get the away tag in a run and in the run HUD too; offline still wins', () => {
    expect(playerTag(player(0, { status: 'out', away: true }), 'run')).toBe('away');
    expect(playerTag(player(0, { status: 'paused', away: true, restart: true }), 'hud')).toBe('away');
    expect(playerTag(player(0, { status: 'out', away: true, connected: false }), 'run')).toBe('offline');
    expect(playerTag(player(0, { status: 'driving', restart: true }), 'run')).toBe('pressed restart');
    expect(playerTag(player(0, { status: 'paused' }), 'run')).toBe('paused');
    expect(playerTag(player(0, { status: 'lobby', ready: true }), 'lobby')).toBe('ready');
    expect(playerTag(player(0, { status: 'driving' }), 'hud')).toBe('');
    expect(playerTag(player(0, { status: 'driving', restart: true }), 'hud')).toBe('restart');
  });
});

describe('runToStart', () => {
  const players = [player(0, { status: 'driving' }), player(1, { status: 'driving' })];

  it('returns the run when the player drives in a run not applied yet', () => {
    const s = apply(welcome(running(players, 4)));
    expect(runToStart(s, -1)).toEqual({ runId: 4, seed: 99, t0: 1_000_000, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE });
    expect(runToStart(s, 4)).toBeNull();
  });

  it('returns null for waiting or out players, in the lobby, and before the welcome', () => {
    expect(runToStart(apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'waiting' })]))), -1)).toBeNull();
    expect(runToStart(apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'out' })]))), -1)).toBeNull();
    expect(runToStart(apply(welcome(room())), -1)).toBeNull();
    expect(runToStart(initialLobbyState('ABC234'), -1)).toBeNull();
  });
});

// ---------------------------------------------------------------- P3: roles, seats, view modes

describe('roles and seats (P3)', () => {
  const seat = (car: number, n: number) => ({ car, seat: n });

  it('keeps a refused role request as a short message until the next request', () => {
    const s1 = apply(welcome(room()), { type: 'message', msg: { t: 'denied', reason: 'seat-taken' } });
    expect(lobbyView(s1).denied).toMatch(/taken/i);
    const s2 = lobbyReducer(s1, { type: 'roleRequested' });
    expect(lobbyView(s2).denied).toBeNull();
    // A second request with nothing to clear changes nothing (no re-render).
    expect(lobbyReducer(s2, { type: 'roleRequested' })).toBe(s2);
    expect(lobbyView(apply(welcome(room()), { type: 'message', msg: { t: 'denied', reason: 'not-now' } })).denied).toMatch(/run/i);
    expect(lobbyView(apply(welcome(room()), { type: 'message', msg: { t: 'denied', reason: 'no-such-car' } })).denied).toMatch(/car/i);
  });

  it('forgets a refusal when the run starts or ends (it was about the other phase)', () => {
    const s1 = apply(welcome(room()), { type: 'message', msg: { t: 'denied', reason: 'seat-taken' } });
    const s2 = lobbyReducer(s1, roomMsg(running([player(0, { status: 'driving' }), player(1, { status: 'driving' })])));
    expect(s2.denied).toBeNull();
    const s3 = lobbyReducer(lobbyReducer(s2, { type: 'message', msg: { t: 'denied', reason: 'no-such-car' } }), roomMsg(room()));
    expect(s3.denied).toBeNull();
    // Within a phase it stays.
    const s4 = lobbyReducer(s1, roomMsg(room({ players: [player(0, { ready: true }), player(1)] })));
    expect(s4.denied).toBe('seat-taken');
  });

  it('ignores events in the reducer (the session plays them; no re-render)', () => {
    const s = apply(welcome(room()));
    expect(lobbyReducer(s, { type: 'message', msg: { t: 'event', kind: 'horn', car: 0, by: 0, at: 5 } })).toBe(s);
  });

  it('gives every player in a run the run screen (HUD and run menu), the lobby panel otherwise', () => {
    expect(['run', 'out', 'waiting'].every((s) => isRunScreen(s as never))).toBe(true);
    expect(['lobby', 'connecting', 'error'].some((s) => isRunScreen(s as never))).toBe(false);
  });

  it('shows the run screen to riders and spectators', () => {
    const riding = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'riding', role: 'passenger', seat: seat(0, 2) })])));
    expect(lobbyView(riding).screen).toBe('run');
    const watching = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'spectating', role: 'spectator' })])));
    expect(lobbyView(watching).screen).toBe('run');
  });

  it('offers driving, every driver\'s three seats (taken ones named) and spectating in the lobby', () => {
    const r = room({
      players: [
        player(0, { nickname: 'Ann' }),
        player(1, { nickname: 'Ben', role: 'passenger', seat: seat(0, 1) }),
        player(2, { nickname: 'Cy' }),
        player(3, { nickname: 'Dee', role: 'spectator' }),
        player(4, { nickname: 'Eve', connected: false }),
      ],
    });
    const c = roleChoices(r, 2)!;
    expect(c.canDrive).toBe(true);
    expect(c.canRide).toBe(true);
    expect(c.canLeaveCar).toBe(false);
    expect(c.role).toBe('driver');
    // Own car and non-drivers are not offered; a disconnected driver's car is not either.
    expect(c.cars.map((car) => car.driver)).toEqual([0]);
    expect(c.cars[0].nickname).toBe('Ann');
    expect(c.cars[0].seats.map((s) => s.seat)).toEqual([1, 2, 3]);
    expect(c.cars[0].seats[0].takenBy).toBe('Ben');
    expect(c.cars[0].seats[1].takenBy).toBeNull();
    expect(c.cars[0].seats[0].name).toBe(SEAT_NAMES[1]);
    // The passenger sees their own seat marked as theirs.
    const mine = roleChoices(r, 1)!;
    expect(mine.role).toBe('passenger');
    expect(mine.cars.find((car) => car.driver === 0)!.seats[0].mine).toBe(true);
    expect(mine.cars.map((car) => car.driver)).toEqual([0, 2]);
  });

  it('mid-run offers only cars on the road to players without a car, and "leave car" to drivers', () => {
    const r = running([
      player(0, { nickname: 'Ann', status: 'driving' }),
      player(1, { nickname: 'Ben', status: 'paused' }),
      player(2, { nickname: 'Cy', status: 'out' }),
      player(3, { nickname: 'Dee', status: 'waiting', role: 'spectator' }),
      player(4, { nickname: 'Eve', status: 'riding', role: 'passenger', seat: seat(0, 3) }),
    ]);
    const waiting = roleChoices(r, 3)!;
    expect(waiting.canDrive).toBe(false);
    expect(waiting.canRide).toBe(true);
    expect(waiting.cars.map((c) => c.driver)).toEqual([0, 1]);
    expect(waiting.cars[0].seats[2].takenBy).toBe('Eve');
    const driver = roleChoices(r, 0)!;
    expect(driver.canLeaveCar).toBe(true);
    expect(driver.canRide).toBe(false);
    expect(driver.cars).toEqual([]);
    expect(roleChoices(r, 2)!.canRide).toBe(true);
    expect(roleChoices(null, 0)).toBeNull();
    expect(roleChoices(r, 7)).toBeNull();
  });

  it('remembers the standing role: the lobby choice, or "drive next run" asked for mid-run', () => {
    const inLobby = apply(welcome(room({ players: [player(0), player(1, { role: 'spectator' })] })));
    expect(inLobby.standingRole).toBe('spectator');
    // The run starts: the current role may change for this run only; the standing one stays.
    const run = lobbyReducer(inLobby, roomMsg(running([player(0, { status: 'driving' }), player(1, { status: 'riding', role: 'passenger', seat: seat(0, 1) })])));
    expect(run.standingRole).toBe('spectator');
    expect(roleChoices(run.room, 1, run.standingRole)!.canDriveNext).toBe(true);
    expect(roleChoices(run.room, 1, run.standingRole)!.drivesNext).toBe(false);
    // Mid-run "drive next run": only the standing role changes.
    const next = lobbyReducer(run, { type: 'roleRequested', role: 'driver' });
    expect(next.standingRole).toBe('driver');
    expect(lobbyView(next).choices!.drivesNext).toBe(true);
    // A mid-run seat or spectating is for this run only.
    expect(lobbyReducer(next, { type: 'roleRequested', role: 'spectator' }).standingRole).toBe('driver');
    // Unchanged requests change nothing.
    expect(lobbyReducer(next, { type: 'roleRequested', role: 'driver' })).toBe(next);
    // A reload mid-run does not know it.
    expect(apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'spectating', role: 'spectator' })]))).standingRole).toBeNull();
  });

  it('offers "drive next run" mid-run only to players without a car', () => {
    const r = running([player(0, { status: 'driving' }), player(1, { status: 'out' })]);
    expect(roleChoices(r, 1, null)!.canDriveNext).toBe(true);
    expect(roleChoices(r, 0, null)!.canDriveNext).toBe(false);
    expect(roleChoices(room(), 1, 'driver')!.canDriveNext).toBe(false); // the lobby offers "drive" itself
  });

  it('describes each player\'s role for the rosters', () => {
    const r = room({
      players: [
        player(0, { nickname: 'Ann' }),
        player(1, { nickname: 'Ben', role: 'passenger', seat: seat(0, 2) }),
        player(2, { nickname: 'Cy', role: 'spectator' }),
        player(3, { nickname: 'Dee', role: 'passenger', seat: seat(6, 1) }),
      ],
    });
    expect(roleText(r, r.players[0])).toBe('drives');
    expect(roleText(r, r.players[1])).toBe('rides with Ann');
    expect(roleText(r, r.players[2])).toBe('watches');
    expect(roleText(r, r.players[3])).toBe('rides');
  });
});

describe('view mode (P3)', () => {
  const seat = (car: number, n: number) => ({ car, seat: n });
  const viewOf = (players: PlayerInfo[], you = 1) => viewModeOf(apply(welcome(running(players), you)));

  it('drives with a car, rides in a driver\'s car, spectates otherwise', () => {
    expect(viewOf([player(0, { status: 'driving' }), player(1, { status: 'paused' })])).toBe('drive');
    expect(viewOf([player(0, { status: 'driving' }), player(1, { status: 'riding', role: 'passenger', seat: seat(0, 1) })])).toBe('ride');
    expect(viewOf([player(0, { status: 'paused' }), player(1, { status: 'riding', role: 'passenger', seat: seat(0, 1) })])).toBe('ride');
    expect(viewOf([player(0, { status: 'driving' }), player(1, { status: 'spectating', role: 'spectator' })])).toBe('spectate');
    expect(viewOf([player(0, { status: 'driving' }), player(1, { status: 'out' })])).toBe('spectate');
    expect(viewOf([player(0, { status: 'driving' }), player(1, { status: 'waiting' })])).toBe('spectate');
    // Riding in a car that has gone out: watch instead (the room moves the rider to spectating next).
    expect(viewOf([player(0, { status: 'out' }), player(1, { status: 'riding', role: 'passenger', seat: seat(0, 1) })])).toBe('spectate');
  });

  it('is none in the lobby, before the welcome and after a failure', () => {
    expect(viewModeOf(apply(welcome(room())))).toBe('none');
    expect(viewModeOf(initialLobbyState('ABC234'))).toBe('none');
    const failed = apply(welcome(running([player(0, { status: 'driving' }), player(1, { status: 'driving' })])), { type: 'fatal', code: 'NOT_FOUND', message: 'x' });
    expect(viewModeOf(failed)).toBe('none');
  });
});
