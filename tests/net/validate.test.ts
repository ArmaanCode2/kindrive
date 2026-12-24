import { CRUISE, NO_CARS, RANDOM_SKY } from '../protocol6';
import { describe, expect, it } from 'vitest';
import { MAX_SERVER_TEXT, parseServerMessage } from '../../src/net/validate';
import type { PlayerInfo, RoomSnapshot } from '../../src/net/protocol';

function player(over: Partial<PlayerInfo> = {}): PlayerInfo {
  return { id: 0, nickname: 'Ana', connected: true, ready: false, restart: false, status: 'lobby', leader: true, away: false, role: 'driver', seat: null, hazards: false, car: 'fortuner' as const, ...over };
}

function room(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return { code: 'ABC234', phase: 'lobby', players: [player()], run: null, build: 'dev', sky: RANDOM_SKY, race: CRUISE, ...over };
}

const parse = (v: unknown) => parseServerMessage(JSON.stringify(v));

describe('parseServerMessage', () => {
  it('accepts every valid message type and returns a clean copy', () => {
    const r = room({
      phase: 'running',
      run: { runId: 3, seed: 4294967295, t0: 1_700_000_000_123.5, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE },
      players: [player(), player({ id: 7, nickname: 'Bo', leader: false, status: 'waiting', connected: false })],
    });
    const welcome = parse({ t: 'welcome', you: 7, room: r, now: 1_700_000_000_000, extra: 'ignored' });
    expect(welcome).toEqual({ t: 'welcome', you: 7, room: r, now: 1_700_000_000_000 });
    expect(parse({ t: 'room', room: room() })).toEqual({ t: 'room', room: room() });
    expect(parse({ t: 'pong', t1: 12.5, t2: 1_700_000_000_000 })).toEqual({ t: 'pong', t1: 12.5, t2: 1_700_000_000_000 });
    expect(parse({ t: 'error', code: 'ROOM_FULL', message: 'Lobby full' }))
      .toEqual({ t: 'error', code: 'ROOM_FULL', message: 'Lobby full' });
  });

  it('drops unknown properties at every level', () => {
    const raw = room();
    (raw as any).secret = 1;
    (raw.players[0] as any).isAdmin = true;
    const msg = parse({ t: 'room', room: raw });
    expect(msg).not.toBeNull();
    expect('secret' in (msg as any).room).toBe(false);
    expect('isAdmin' in (msg as any).room.players[0]).toBe(false);
  });

  it('accepts an empty roster and every status and phase', () => {
    expect(parse({ t: 'room', room: room({ players: [] }) })).not.toBeNull();
    for (const status of ['lobby', 'driving', 'paused', 'out', 'waiting']) {
      expect(parse({ t: 'room', room: room({ players: [player({ status: status as PlayerInfo['status'] })] }) })).not.toBeNull();
    }
  });

  it('counts nickname length in code points, so 16 emoji are fine', () => {
    const emoji = '\u{1F697}'.repeat(16);
    expect(parse({ t: 'room', room: room({ players: [player({ nickname: emoji })] }) })).not.toBeNull();
    expect(parse({ t: 'room', room: room({ players: [player({ nickname: emoji + 'x' })] }) })).toBeNull();
  });

  const bad: [string, unknown][] = [
    ['not an object', 'hello'],
    ['null', null],
    ['an array', [1, 2]],
    ['no type', { room: room() }],
    ['unknown type', { t: 'kick', you: 1 }],
    ['a client message type', { t: 'ping', t1: 1 }],
    ['welcome: you out of range', { t: 'welcome', you: 8, room: room(), now: 1 }],
    ['welcome: negative you', { t: 'welcome', you: -1, room: room(), now: 1 }],
    ['welcome: fractional you', { t: 'welcome', you: 1.5, room: room(), now: 1 }],
    ['welcome: you as a string', { t: 'welcome', you: '1', room: room(), now: 1 }],
    ['welcome: missing now', { t: 'welcome', you: 1, room: room() }],
    ['welcome: missing room', { t: 'welcome', you: 1, now: 1 }],
    ['room: bad code', { t: 'room', room: room({ code: 'abc234' }) }],
    ['room: code with a 0', { t: 'room', room: room({ code: 'ABC230' }) }],
    ['room: long code', { t: 'room', room: room({ code: 'ABC2345' }) }],
    ['room: bad phase', { t: 'room', room: room({ phase: 'paused' as any }) }],
    ['room: players not an array', { t: 'room', room: room({ players: {} as any }) }],
    ['room: 9 players', { t: 'room', room: room({ players: Array.from({ length: 9 }, (_, i) => player({ id: i % 8 })) }) }],
    ['room: duplicate player ids', { t: 'room', room: room({ players: [player(), player()] }) }],
    ['room: player id 8', { t: 'room', room: room({ players: [player({ id: 8 })] }) }],
    ['room: nickname not a string', { t: 'room', room: room({ players: [player({ nickname: 5 as any })] }) }],
    ['room: nickname too long', { t: 'room', room: room({ players: [player({ nickname: 'x'.repeat(17) })] }) }],
    ['room: connected not boolean', { t: 'room', room: room({ players: [player({ connected: 1 as any })] }) }],
    ['room: ready missing', { t: 'room', room: room({ players: [{ ...player(), ready: undefined as any }] }) }],
    ['room: bad status', { t: 'room', room: room({ players: [player({ status: 'dead' as any })] }) }],
    ['room: leader not boolean', { t: 'room', room: room({ players: [player({ leader: 'yes' as any })] }) }],
    ['room: player null', { t: 'room', room: room({ players: [null as any] }) }],
    ['room: run not an object', { t: 'room', room: room({ run: 5 as any }) }],
    ['room: seed too big', { t: 'room', room: room({ run: { runId: 1, seed: 2 ** 32, t0: 1, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } }) }],
    ['room: unknown weather', { t: 'room', room: room({ sky: { weather: 'snow', time: 'day' } as any }) }],
    ['room: no weather', { t: 'room', room: room({ sky: undefined }) }],
    ['player: unknown car', { t: 'room', room: room({ players: [player({ car: 'tank' as any })] }) }],
    ['run: a car too few', { t: 'room', room: room({ run: { runId: 1, seed: 1, t0: 1, sky: RANDOM_SKY, cars: NO_CARS.slice(1), race: CRUISE } }) }],
    ['run: unknown car', { t: 'room', room: room({ run: { runId: 1, seed: 1, t0: 1, sky: RANDOM_SKY, cars: [...NO_CARS.slice(1), 'tank' as any], race: CRUISE } }) }],
    ['room: negative seed', { t: 'room', room: room({ run: { runId: 1, seed: -1, t0: 1, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } }) }],
    ['room: fractional runId', { t: 'room', room: room({ run: { runId: 1.5, seed: 1, t0: 1, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } }) }],
    ['room: t0 not a number', { t: 'room', room: room({ run: { runId: 1, seed: 1, t0: '1' as any, sky: RANDOM_SKY, cars: NO_CARS, race: CRUISE } }) }],
    ['room: build too long', { t: 'room', room: room({ build: 'x'.repeat(33) }) }],
    ['room: build missing', { t: 'room', room: { ...room(), build: undefined } }],
    ['pong: t2 missing', { t: 'pong', t1: 1 }],
    ['pong: t1 a string', { t: 'pong', t1: '1', t2: 2 }],
    ['error: unknown code', { t: 'error', code: 'HACKED', message: 'x' }],
    ['error: message not a string', { t: 'error', code: 'ROOM_FULL', message: 7 }],
    ['error: message too long', { t: 'error', code: 'ROOM_FULL', message: 'x'.repeat(501) }],
  ];
  for (const [name, value] of bad) {
    it(`rejects ${name}`, () => {
      expect(parse(value)).toBeNull();
    });
  }

  it('rejects non-JSON, non-finite numbers and oversized text', () => {
    expect(parseServerMessage('{not json')).toBeNull();
    expect(parseServerMessage('')).toBeNull();
    expect(parseServerMessage('{"t":"pong","t1":1e999,"t2":1}')).toBeNull();
    const big = JSON.stringify({ t: 'error', code: 'ROOM_FULL', message: 'x', pad: 'y'.repeat(MAX_SERVER_TEXT) });
    expect(parseServerMessage(big)).toBeNull();
  });

  it('is not fooled by a __proto__ key', () => {
    const msg = parseServerMessage('{"t":"pong","t1":1,"t2":2,"__proto__":{"polluted":true}}');
    expect(msg).toEqual({ t: 'pong', t1: 1, t2: 2 });
    expect(({} as any).polluted).toBeUndefined();
  });
});

describe('parseServerMessage: Phase 4 events and results', () => {
  const body = { px: 1, py: 0.6, pz: 500, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 30, wx: 0, wy: 0, wz: 0 };
  const crashEvent = {
    t: 'event', kind: 'crash', car: 2, at: 1_700_000_000_000, runMs: 41_250, seed: 123,
    state: { ...body, dx: 0, dy: 0, dz: 1 }, occupants: [2, 5], seats: [0, 1],
  };
  const parse = (v: unknown) => parseServerMessage(JSON.stringify(v));

  it('accepts a well-formed crash event and rebuilds it from known fields only', () => {
    const m = parse({ ...crashEvent, extra: 'x', state: { ...crashEvent.state, evil: 1 } });
    expect(m).toEqual(crashEvent);
  });

  it('rejects crash events with bad states, occupants or seats', () => {
    expect(parse({ ...crashEvent, state: { ...crashEvent.state, vz: 1e6 } })).toBeNull();
    expect(parse({ ...crashEvent, state: { ...crashEvent.state, dx: 0, dy: 0, dz: 0 } })).toBeNull();
    expect(parse({ ...crashEvent, state: { ...crashEvent.state, qw: 0 } })).toBeNull();
    expect(parse({ ...crashEvent, occupants: [2, 5, 1, 3, 4], seats: [0, 1, 2, 3, 3] })).toBeNull();
    expect(parse({ ...crashEvent, seats: [0] })).toBeNull();
    expect(parse({ ...crashEvent, seats: [0, 9] })).toBeNull();
    expect(parse({ ...crashEvent, car: 8 })).toBeNull();
  });

  it('accepts claim events and rejects bad traffic ids', () => {
    const claim = { t: 'event', kind: 'claim', id: 4_000_000_000, by: 1, at: 5, runMs: 9_000, state: body };
    expect(parse(claim)).toEqual(claim);
    expect(parse({ ...claim, id: -1 })).toBeNull();
    expect(parse({ ...claim, id: 1.5 })).toBeNull();
    expect(parse({ ...claim, state: { ...body, px: 'x' } })).toBeNull();
  });

  it('parses run results in the room snapshot and rejects bad ones', () => {
    const room = (results: unknown) => ({
      t: 'room', room: { code: 'ABC234', phase: 'lobby', players: [], run: null, build: 'dev', sky: RANDOM_SKY, race: CRUISE, results },
    });
    const good = [{ id: 0, nickname: 'Ann', distance: 1234.5, timeMs: 61_000, outcome: 'crashed' }];
    expect(parse(room(good))).toEqual({ t: 'room', room: { code: 'ABC234', phase: 'lobby', players: [], run: null, build: 'dev', sky: RANDOM_SKY, race: CRUISE, results: good } });
    expect(parse(room(null))).toEqual({ t: 'room', room: { code: 'ABC234', phase: 'lobby', players: [], run: null, build: 'dev', sky: RANDOM_SKY, race: CRUISE, results: null } });
    expect(parse(room([{ ...good[0], outcome: 'flew' }]))).toBeNull();
    expect(parse(room([{ ...good[0], distance: -1 }]))).toBeNull();
    expect(parse(room([{ ...good[0], nickname: 'x'.repeat(40) }]))).toBeNull();
  });
});

describe('introductions (P5)', () => {
  const d = { k: 'offer', n: 3, sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' };
  const text = (over: object) => JSON.stringify({ t: 'signal', from: 2, link: 77, d, ...over });

  it('passes a well-formed one with only the known fields', () => {
    expect(parseServerMessage(text({ x: 1, d: { ...d, y: 2 } }))).toEqual({ t: 'signal', from: 2, link: 77, d });
  });

  it.each([
    ['no sender', { from: undefined }], ['a sender outside the room', { from: 8 }], ['no link id', { link: undefined }],
    ['a link id that is no u32', { link: -1 }], ['no data', { d: null }], ['an unknown kind', { d: { k: 'x', n: 1 } }],
  ])('rejects %s', (_what, over) => {
    expect(parseServerMessage(text(over))).toBeNull();
  });
});
