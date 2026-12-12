import { describe, expect, it } from 'vitest';
import { EVENT_CAPACITY, EVENT_MAX_LATE_MS, EventQueue, eventRunMs } from '../../src/game/timeline';

function drain(q: EventQueue, timelineMs: number): number[] {
  const played: number[] = [];
  q.drain(timelineMs, (car) => played.push(car));
  return played;
}

describe('event timeline', () => {
  it('maps the server time of an event to run time', () => {
    expect(eventRunMs(1_005_000, 1_000_000)).toBe(5000);
  });

  it('plays an event once the timeline reaches it: at once on the present, later on the delayed playback', () => {
    const q = new EventQueue();
    q.push(5000, 2);
    // Driver: present run time 5040 (the event travelled 40 ms) - plays now.
    expect(drain(q, 5040)).toEqual([2]);
    expect(drain(q, 5100)).toEqual([]);
    // Rider: playback runs 150 ms behind the present - not yet, then when playback passes 5000.
    q.push(5000, 3);
    expect(drain(q, 4890)).toEqual([]);
    expect(q.size).toBe(1);
    expect(drain(q, 5001)).toEqual([3]);
    expect(q.size).toBe(0);
  });

  it('plays due events in time order and keeps the others', () => {
    const q = new EventQueue();
    q.push(300, 1);
    q.push(100, 2);
    q.push(900, 3);
    q.push(200, 4);
    expect(drain(q, 350)).toEqual([2, 4, 1]);
    expect(drain(q, 1000)).toEqual([3]);
  });

  it('drops events far behind the timeline (a hidden tab, a stall) instead of honking late', () => {
    const q = new EventQueue();
    q.push(1000, 1);
    expect(drain(q, 1000 + EVENT_MAX_LATE_MS + 1)).toEqual([]);
    expect(q.size).toBe(0);
  });

  it('plays everything at once without a timeline (no run clock yet)', () => {
    const q = new EventQueue();
    q.push(1000, 1);
    q.push(99999, 2);
    expect(drain(q, Number.NaN)).toEqual([1, 2]);
  });

  it('keeps the newest events when full', () => {
    const q = new EventQueue();
    for (let i = 0; i < EVENT_CAPACITY + 3; i++) q.push(i, i);
    expect(q.size).toBe(EVENT_CAPACITY);
    const played = drain(q, EVENT_CAPACITY + 3);
    expect(played[0]).toBe(3);
    expect(played[played.length - 1]).toBe(EVENT_CAPACITY + 2);
    q.push(1, 1);
    q.clear();
    expect(q.size).toBe(0);
  });
});
