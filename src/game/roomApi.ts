// The room server's HTTP side: creating a room. (Joining is the WebSocket at /ws/CODE.)
import { API_CREATE_ROOM, ROOM_CODE_PATTERN } from '../net/protocol';

type FetchLike = (input: string, init?: { method?: string }) => Promise<Response>;

/** POST /api/rooms and return the new room's code. Errors carry a message fit to show the player. */
export async function createRoom(fetchImpl: FetchLike = (i, init) => fetch(i, init)): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(API_CREATE_ROOM, { method: 'POST' });
  } catch {
    throw new Error("Couldn't reach the room server. Check your connection and try again.");
  }
  if (!res.ok) throw new Error(`The room server couldn't create a room (HTTP ${res.status}).`);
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
