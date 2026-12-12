import { describe, expect, it } from 'vitest';
import { MAX_SERVER_TEXT, parseServerMessage } from '../../src/net/validate';
import type { PlayerInfo, RoomSnapshot } from '../../src/net/protocol';

function player(over: Partial<PlayerInfo> = {}): PlayerInfo {
  return { id: 0, nickname: 'Ana', connected: true, ready: false, restart: false, status: 'lobby', leader: true, away: false, role: 'driver', seat: null, hazards: false, ...over };
}

function room(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return { code: 'ABC234', phase: 'lobby', players: [player()], run: null, build: 'dev', ...over };
}

const parse = (v: unknown) => parseServerMessage(JSON.stringify(v));

describe('parseServerMessage', () => {
  it('accepts every valid message type and returns a clean copy', () => {
    const r = room({
      phase: 'running',
      run: { runId: 3, seed: 4294967295, t0: 1_700_000_000_123.5 },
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
    ['room: seed too big', { t: 'room', room: room({ run: { runId: 1, seed: 2 ** 32, t0: 1 } }) }],
    ['room: negative seed', { t: 'room', room: room({ run: { runId: 1, seed: -1, t0: 1 } }) }],
    ['room: fractional runId', { t: 'room', room: room({ run: { runId: 1.5, seed: 1, t0: 1 } }) }],
    ['room: t0 not a number', { t: 'room', room: room({ run: { runId: 1, seed: 1, t0: '1' as any } }) }],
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
