// Who the player is and where the room lives: room codes and links, the nickname (remembered in
// localStorage) and the client id (a random UUID in sessionStorage, so a reload gets the same seat back).
// Pure helpers; storage and randomness are passed in so they can be tested without a browser.
import {
  MAX_CLIENT_ID, MAX_NICKNAME, ROOM_CODE_PATTERN, ROOM_LINK_PREFIX, WS_PATH_PREFIX,
} from '../net/protocol';

/** The part of Storage these helpers use (localStorage and sessionStorage both fit). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const NICKNAME_KEY = 'kindrive.nickname';
const CLIENT_ID_KEY = 'kindrive.clientId';

/** Uppercase, drop spaces and dashes; null unless the result is a valid room code. */
export function normalizeRoomCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]+/g, '');
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

/** The room code in a `/r/CODE` path, or null. */
export function roomCodeFromPath(pathname: string): string | null {
  const m = /^\/r\/([^/]+)\/?$/.exec(pathname);
  return m ? normalizeRoomCode(m[1]) : null;
}

export function roomLink(origin: string, code: string): string {
  return `${origin}${ROOM_LINK_PREFIX}${code}`;
}

/** Same-origin WebSocket URL for a room (Vite proxies /ws to the room server in development). */
export function wsUrl(loc: { protocol: string; host: string }, code: string): string {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${WS_PATH_PREFIX}${code}`;
}

/** Trim, collapse runs of whitespace, drop control characters, cap at MAX_NICKNAME characters. */
export function cleanNickname(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const visible = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  return Array.from(visible.replace(/\s+/g, ' ').trim()).slice(0, MAX_NICKNAME).join('').trim();
}

export function loadNickname(store: KeyValueStore): string {
  try {
    return cleanNickname(store.getItem(NICKNAME_KEY) ?? '');
  } catch {
    return ''; // storage blocked (private mode, iframes)
  }
}

export function saveNickname(store: KeyValueStore, nickname: string): void {
  try {
    store.setItem(NICKNAME_KEY, nickname);
  } catch {
    // Ignore: the nickname still works for this visit.
  }
}

/** Format 16 random bytes as a version 4 UUID. */
export function uuidFromBytes(bytes: Uint8Array): string {
  const b = Uint8Array.from(bytes.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** crypto.randomUUID only exists in secure contexts (not on a LAN address over plain http). */
export function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function' && globalThis.isSecureContext !== false) return crypto.randomUUID();
  return uuidFromBytes(crypto.getRandomValues(new Uint8Array(16)));
}

/** This tab's client id: created once, then reused (a reload keeps it, a new tab gets a new one). */
export function getClientId(store: KeyValueStore, make: () => string = randomUuid): string {
  try {
    const saved = store.getItem(CLIENT_ID_KEY);
    if (saved && saved.length <= MAX_CLIENT_ID) return saved;
    const id = make();
    store.setItem(CLIENT_ID_KEY, id);
    return id;
  } catch {
    return make();
  }
}
