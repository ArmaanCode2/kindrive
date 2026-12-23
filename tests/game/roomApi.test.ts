import { describe, expect, it } from 'vitest';
import { createRoom, roomsClosed } from '../../src/game/roomApi';
import { API_CREATE_ROOM } from '../../src/net/protocol';

type FetchLike = Parameters<typeof createRoom>[0];

const respond = (status: number, body: unknown): FetchLike => async () =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('createRoom', () => {
  it('POSTs to the create-room endpoint and returns the code', async () => {
    const calls: { url: string; method?: string }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      return new Response(JSON.stringify({ code: 'ABC234' }), { status: 200 });
    };
    await expect(createRoom(fetchImpl)).resolves.toBe('ABC234');
    expect(calls).toEqual([{ url: API_CREATE_ROOM, method: 'POST' }]);
  });

  it('fails with a readable message on an HTTP error', async () => {
    await expect(createRoom(respond(502, 'Bad Gateway'))).rejects.toThrow(/502/);
    await expect(createRoom(respond(503, { error: 'x', code: 'DAY_FULL' }))).rejects.toThrow(/full for today.*opens again at.*alone/);
    await expect(createRoom(respond(429, { error: 'x', code: 'RATE_LIMITED' }))).rejects.toThrow(/in a minute/);
    await expect(roomsClosed(respond(200, { open: true, rooms: false }))).resolves.toMatch(/full for today/);
    await expect(roomsClosed(respond(200, { open: true, rooms: true }))).resolves.toBeNull();
    await expect(roomsClosed(respond(500, 'broken'))).resolves.toBeNull();
  });

  it('fails when the server answers with something that is not a room code', async () => {
    await expect(createRoom(respond(200, { code: 'abc' }))).rejects.toThrow(/room code/);
    await expect(createRoom(respond(200, 'not json'))).rejects.toThrow(/room code/);
  });

  it('fails with a readable message when the server cannot be reached', async () => {
    const offline: FetchLike = async () => { throw new TypeError('Failed to fetch'); };
    await expect(createRoom(offline)).rejects.toThrow(/reach/);
  });
});
