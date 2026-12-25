import { describe, expect, it } from 'vitest';
import {
  cleanNickname, getClientId, loadNickname, normalizeRoomCode, roomCodeFromPath, roomLink, saveNickname,
  uuidFromBytes, wsUrl, type KeyValueStore,
} from '../../src/ui/identity';
import { MAX_NICKNAME } from '../../src/net/protocol';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const throwingStore: KeyValueStore = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};

describe('room codes', () => {
  it('accepts codes in any case, with spaces or dashes', () => {
    expect(normalizeRoomCode('abc234')).toBe('ABC234');
    expect(normalizeRoomCode(' ab-c 234 ')).toBe('ABC234');
  });

  it('rejects codes with characters outside the alphabet or the wrong length', () => {
    expect(normalizeRoomCode('ABC23')).toBeNull();
    expect(normalizeRoomCode('ABC2345')).toBeNull();
    expect(normalizeRoomCode('ABC0O1')).toBeNull(); // 0, O and 1 are not in the alphabet
    expect(normalizeRoomCode('')).toBeNull();
  });

  it('reads the code from a /r/CODE path', () => {
    expect(roomCodeFromPath('/r/ABC234')).toBe('ABC234');
    expect(roomCodeFromPath('/r/abc234/')).toBe('ABC234');
    expect(roomCodeFromPath('/')).toBeNull();
    expect(roomCodeFromPath('/r/')).toBeNull();
    expect(roomCodeFromPath('/r/ABC0O1')).toBeNull();
    expect(roomCodeFromPath('/x/ABC234')).toBeNull();
  });

  it('builds the share link and the same-origin WebSocket URL', () => {
    expect(roomLink('https://kindrive.example', 'ABC234')).toBe('https://kindrive.example/r/ABC234');
    expect(wsUrl({ protocol: 'http:', host: '127.0.0.1:5173' }, 'ABC234')).toBe('ws://127.0.0.1:5173/ws/ABC234');
    expect(wsUrl({ protocol: 'https:', host: 'kindrive.example' }, 'ABC234')).toBe('wss://kindrive.example/ws/ABC234');
  });
});

describe('nicknames', () => {
  it('trims, collapses whitespace, strips control characters and caps the length', () => {
    expect(cleanNickname('  Ann   Lee ')).toBe('Ann Lee');
    expect(cleanNickname('a\u0000b\u001fc\u007f')).toBe('abc');
    expect(cleanNickname('x'.repeat(40))).toHaveLength(MAX_NICKNAME);
    expect(cleanNickname('   ')).toBe('');
  });

  it('is remembered in storage, and survives blocked storage', () => {
    const store = memoryStore();
    expect(loadNickname(store)).toBe('');
    saveNickname(store, 'Ann');
    expect(loadNickname(store)).toBe('Ann');
    expect(loadNickname(throwingStore)).toBe('');
    expect(() => saveNickname(throwingStore, 'Ann')).not.toThrow();
    saveNickname(store, ''); // (the field is empty while another name is typed: closing the page then must not cost the old one)
    expect(loadNickname(store)).toBe('Ann');
  });
});

describe('client id', () => {
  it('formats 16 random bytes as a version 4 UUID', () => {
    const bytes = new Uint8Array(16).map((_, i) => i * 17);
    const id = uuidFromBytes(bytes);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is created once per tab and reused after that', () => {
    const store = memoryStore();
    let n = 0;
    const make = () => `id-${++n}`;
    const a = getClientId(store, make);
    const b = getClientId(store, make);
    expect(a).toBe('id-1');
    expect(b).toBe('id-1');
  });

  it('still returns an id when storage is blocked', () => {
    expect(getClientId(throwingStore, () => 'fresh')).toBe('fresh');
  });
});
