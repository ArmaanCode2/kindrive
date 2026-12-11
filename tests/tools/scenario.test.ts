import { beforeAll, describe, expect, it } from 'vitest';
import type { RemoteCarTracker, RemotePose } from '../../src/net/contracts';
import { initPhysics } from '../../src/physics/physics';
import { DEFAULT_TIMELINE, createRoom, minimumSeconds, runScenario } from '../../tools/scenario';
import { FakeEnv, FakeTracker } from './fakeRoom';

beforeAll(async () => {
  await initPhysics();
});

describe('room scenario on a fake room (virtual time)', () => {
  it('runs every scripted step and passes with a well-behaved room and tracker', async () => {
    const env = new FakeEnv();
    const result = await runScenario(env, { bots: 4, seconds: 30 });
    if (result.failures.length > 0) console.log(result.report);
    expect(result.failures).toEqual([]);
    expect(result.seconds).toBe(minimumSeconds(DEFAULT_TIMELINE));
    const names = result.checks.map((c) => c.name);
    for (const part of ['own slot', 'same run', 'paused while hidden', 'driving again', 'out after', 'rejoined',
      'restart presses', 'nothing restarts', 'new run for every bot', 'new seed', 'drives again']) {
      expect(names.some((n) => n.includes(part)), part).toBe(true);
    }
    expect(result.checks.every((c) => c.ok)).toBe(true);
    // Every bot saw two runs, and the report has the table.
    for (const m of result.metrics) expect(m.runs.length).toBe(2);
    expect(result.report).toContain('max jump');
    expect(result.report).toContain('PASS');
    // The out bot and the hider were exercised.
    expect(result.metrics[3].rejoins).toBe(1);
    expect(env.lines.some((l) => l.includes('bot1: tab hidden'))).toBe(true);
  });

  it('fails when a remote car jumps more than 1 m between frames', async () => {
    const env = new FakeEnv((): RemoteCarTracker => {
      const inner = new FakeTracker();
      let calls = 0;
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push: (r) => inner.push(r),
        reset: () => inner.reset(),
        sample(now: number, out: RemotePose) {
          const ok = inner.sample(now, out);
          if (++calls === 1500) out.pz += 2; // one 2 m glitch
          return ok;
        },
      };
    });
    const result = await runScenario(env, { bots: 3, seconds: 0 });
    expect(result.failures.some((f) => f.includes('jump'))).toBe(true);
    expect(result.report).toContain('FAIL');
  });

  it('records an exception inside a network callback as a bot error and still prints the report', async () => {
    const env = new FakeEnv((): RemoteCarTracker => {
      const inner = new FakeTracker();
      let pushes = 0;
      return {
        get lastRunMs() { return inner.lastRunMs; },
        push(r) {
          if (++pushes === 300) throw new Error('tracker exploded');
          inner.push(r);
        },
        reset: () => inner.reset(),
        sample: (now: number, out: RemotePose) => inner.sample(now, out),
      };
    });
    const result = await runScenario(env, { bots: 3, seconds: 0 });
    expect(result.failures.some((f) => f.includes('exception in onCarState: tracker exploded'))).toBe(true);
    expect(result.report).toContain('max jump');
    expect(result.report).toContain('FAIL');
  });

  it('fails a check when the room never restarts', async () => {
    const env = new FakeEnv();
    const original = env.hub.startRun.bind(env.hub);
    let runs = 0;
    env.hub.startRun = () => { if (++runs === 1) original(); };
    const result = await runScenario(env, { bots: 3, seconds: 0 });
    expect(result.failures.some((f) => f.includes('the last press starts a new run'))).toBe(true);
  });

  it('needs at least 3 bots', async () => {
    await expect(runScenario(new FakeEnv(), { bots: 2, seconds: 60 })).rejects.toThrow(/at least 3/);
  });
});

describe('createRoom', () => {
  it('fails clearly when the server is not reachable', async () => {
    const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    await expect(createRoom('http://127.0.0.1:8787', refused as unknown as typeof fetch))
      .rejects.toThrow('server not reachable at http://127.0.0.1:8787 (ECONNREFUSED)');
  });

  it('returns the code from POST /api/rooms and rejects anything else', async () => {
    const reply = (status: number, body: unknown) => (async (url: string, init: RequestInit) => {
      expect(url).toBe('http://h:1/api/rooms');
      expect(init.method).toBe('POST');
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    await expect(createRoom('http://h:1', reply(200, { code: 'ABC234' }))).resolves.toBe('ABC234');
    await expect(createRoom('http://h:1', reply(200, { code: 'abc' }))).rejects.toThrow(/room code/);
    await expect(createRoom('http://h:1', reply(503, {}))).rejects.toThrow(/HTTP 503/);
  });
});
