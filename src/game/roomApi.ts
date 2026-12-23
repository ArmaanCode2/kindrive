// The room server's HTTP side: creating a room. (Joining is the WebSocket at /ws/CODE.)
import { API_CREATE_ROOM, API_STATUS, ROOM_CODE_PATTERN } from '../net/protocol';
import { opensAgain } from '../ui/lobbyState';

type FetchLike = (input: string, init?: { method?: string }) => Promise<Response>;

const dayFull = (): string => `KinDrive is full for today. ${opensAgain()} You can drive alone at any time.`;

/** What the menu says before anybody tries: why no room can be made right now, or null (also when nobody can tell). */
export async function roomsClosed(fetchImpl: FetchLike = (i, init) => fetch(i, init)): Promise<string | null> {
  try {
    const res = await fetchImpl(API_STATUS);
    return res.ok && ((await res.json()) as { rooms?: unknown } | null)?.rooms === false ? dayFull() : null;
  } catch {
    return null;
  }
}

/** POST /api/rooms and return the new room's code. Errors carry a message fit to show the player. */
export async function createRoom(fetchImpl: FetchLike = (i, init) => fetch(i, init)): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(API_CREATE_ROOM, { method: 'POST' });
  } catch {
    throw new Error("Couldn't reach the room server. Check your connection and try again.");
  }
  if (!res.ok) {
    const why = await res.json().then((b) => (b as { code?: unknown } | null)?.code, () => null);
    if (why === 'DAY_FULL') throw new Error(dayFull());
    if (why === 'RATE_LIMITED') throw new Error('Too many new rooms at once. Try again in a minute.');
    throw new Error(`The room server couldn't create a room (HTTP ${res.status}).`);
  }
  let code: unknown = null;
  try {
    code = ((await res.json()) as { code?: unknown } | null)?.code;
  } catch {
    // Not JSON: handled below.
  }
  if (typeof code !== 'string' || !ROOM_CODE_PATTERN.test(code)) {
    throw new Error('The room server answered without a valid room code.');
  }
  return code;
}
