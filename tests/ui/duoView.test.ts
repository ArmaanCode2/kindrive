// The sign of Two Drivers: the inputs as whole per cent, the words of the start by the run's clock, and what each did before a crash.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DuoShown } from '../../src/game/duoNews';
import { RESULTS_DELAY_MS } from '../../src/net/protocol';
import { atPedals, atWheel, CRASH_SHOWN_MS, DuoView, newDuoShown, pressedTo, ROLE_FADE_MS, teamLine, turnedTo } from '../../src/ui/duoView';
import { Tag } from './page';

let body: Tag, parent: Tag, view: DuoView;
beforeEach(() => {
  body = new Tag('body'); parent = new Tag('div');
  vi.stubGlobal('document', { createElement: (tag: string) => new Tag(tag), createElementNS: (_: string, tag: string) => new Tag(tag), body });
  Object.assign(parent, { prepend: (...nodes: Tag[]): void => { parent.append(...nodes); } });
  view = new DuoView(parent as unknown as HTMLElement);
});
afterEach(() => { vi.unstubAllGlobals(); });

const at = (selector: string, n = 0): Tag => parent.querySelectorAll(selector)[n];
const moved = (t: Tag): string | undefined => (t.style as unknown as { transform?: string }).transform;
const shown = (more: Partial<DuoShown> = {}): DuoShown => ({ ...newDuoShown(), part: 'steer', steers: 'Ann', pedals: 'Ben', startMs: 5000, ...more });

describe('the inputs', () => {
  it('are whole per cent, and nonsense is nothing', () => {
    expect([-2, -1, -0.004, 0, 0.5, 1, 7, Number.NaN].map(turnedTo)).toEqual([-100, -100, 0, 0, 50, 100, 100, 0]);
    expect([-1, 0, 0.26, 1, 3, Number.NaN].map(pressedTo)).toEqual([0, 0, 26, 100, 100, 0]);
  });

  it('move the wheel to the side it is turned to, and fill the pedals', () => {
    view.show(shown({ wheel: 0.5, gas: 1, brake: 0.3 }), 0);
    expect([moved(at('svg', 3)), moved(at('.duo-fill', 0)), moved(at('.duo-fill', 1))]).toEqual(['rotate(-57.5deg)', 'scaleY(0.3)', 'scaleY(1)']); // (left: against the clock; the brake is the left one)
    view.show(shown({ wheel: -1 }), 16);
    expect([moved(at('svg', 3)), moved(at('.duo-fill', 0)), moved(at('.duo-fill', 1))]).toEqual(['rotate(115deg)', 'scaleY(0)', 'scaleY(0)']);
  });
});

describe('the sign', () => {
  it('says who has what', () => {
    expect((['steer', 'pedals', 'back', 'both'] as const).map((p) => [atWheel(p, 'Ann'), atPedals(p, 'Ben')])).toEqual([['You', 'Ben'], ['Ann', 'You'], ['Ann', 'Ben'], ['You', 'You']]);
    expect(atPedals('steer', '')).toBe('Nobody');
    view.show(shown(), 0);
    expect(parent.querySelectorAll('.duo-name').map((n) => n.textContent)).toEqual(['You', 'Ben']);
    view.show(shown({ part: 'both', alone: true, pedals: 'Ann' }), 16);
    expect(parent.querySelectorAll('.duo-name').map((n) => n.textContent)).toEqual(['You', 'You']);
    expect(at('.duo-line').textContent).toBe('This run does not count');
  });

  it('shows the hearts, all of them where they do not run out, and what one has to know', () => {
    const lost = (): number => parent.querySelectorAll('.lost').length;
    view.show(shown(), 0); expect(lost()).toBe(0);
    view.show(shown({ hits: 2 }), 16); expect(lost()).toBe(2); expect(at('.duo-hearts').getAttribute('aria-label')).toBe('1 of 3 hearts');
    view.show(shown({ hits: 7, endless: true }), 32); expect(lost()).toBe(0); expect(at('.duo-line').textContent).toBe('7 hard hits');
    expect([teamLine(false, true, false, 2), teamLine(false, false, true, 2), teamLine(false, true, true, 1)]).toEqual(['', 'Nobody at the pedals', 'One hard hit']);
  });

  it('is there only for whoever sits in a car of a team', () => {
    expect(at('.duo').hidden).toBe(true);
    view.show(shown(), 0); expect([at('.duo').hidden, body.classList.contains('duo-on')]).toEqual([false, true]);
    view.show(shown({ part: null }), 16); expect([at('.duo').hidden, body.classList.contains('duo-on')]).toEqual([true, false]);
  });
});

describe('the words of the start', () => {
  it('stand until the run begins and go by themselves', () => {
    const role = at('.duo-role');
    view.show(shown({ part: 'pedals', startMs: -3000 }), 0);
    expect([role.hidden, role.firstElementChild!.textContent]).toEqual([false, 'You have gas and brake']);
    view.show(shown({ part: 'pedals', startMs: -1 }), 16); expect(role.hidden).toBe(false);
    view.show(shown({ part: 'pedals', startMs: 10 }), 32); expect([role.hidden, role.classList.contains('going')]).toEqual([false, true]);
    view.show(shown({ part: 'pedals', startMs: ROLE_FADE_MS }), 48); expect(role.hidden).toBe(true);
    view.show(shown({ part: 'pedals', startMs: -3000 }), 64); expect([role.hidden, role.classList.contains('going')]).toEqual([false, false]); // (the next run)
  });

  it('do not come for a page that opens later, nor while it does not know the time', () => {
    for (const startMs of [10, 60_000, Number.NaN]) { view.show(shown({ startMs }), 0); expect(at('.duo-role').hidden, String(startMs)).toBe(true); }
  });
});

describe('what each did before a crash', () => {
  const words = { title: 'One team, one idea', lines: ['Ben: gas 100 %', 'Ann: wheel straight'] as const };
  it('stands until the car is nearly back', () => {
    const card = at('.duo-crash'); view.show(shown(), 0); expect(card.hidden).toBe(true);
    view.crash(words, 1000); expect(card.children.map((c) => c.textContent)).toEqual([words.title, ...words.lines]);
    view.show(shown(), 999 + CRASH_SHOWN_MS); expect(card.hidden).toBe(false);
    view.show(shown(), 1000 + CRASH_SHOWN_MS); expect(card.hidden).toBe(true);
  });

  it('after the last heart it is read until the results come, whichever was first: the crash or the end of the run', () => {
    const card = at('.duo-crash'), over = shown({ part: null });
    view.show(shown(), 0); view.crash(words, 1000); view.show(over, 1100); expect(card.shown).toBe(true);
    view.show(over, 1100 + RESULTS_DELAY_MS); expect(card.hidden).toBe(true);
    view.crash(words, 9000); expect(card.hidden).toBe(false); view.show(over, 9000 + RESULTS_DELAY_MS); expect(card.hidden).toBe(true);
    view.crash(words, 20_000); view.clear(); expect(card.hidden).toBe(true);
  });
});

describe('leaving the room', () => {
  it('takes everything along, and another run brings it back', () => {
    view.show(shown({ startMs: -2000 }), 0); view.clear();
    const [root, role] = [parent.querySelectorAll('.duo')[0] ?? parent.children[0], at('.duo-role')];
    expect([(root as Tag).hidden, role.hidden]).toEqual([true, true]);
    view.show(shown({ startMs: -2000 }), 100); expect([(root as Tag).hidden, role.hidden]).toEqual([false, false]);
  });
});
