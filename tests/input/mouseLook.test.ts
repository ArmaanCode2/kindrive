// Looking round with the mouse. At the edge of the screen it cannot go on, and the view used to stop there, wherever that was; and
// wherever the button is let go, the looking round has to end.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../../src/input/input';

type Listener = (e: unknown) => void;
const MOUSE = 1;
let page: Record<string, Listener[]>, canvas: Record<string, Listener[]>, input: InputManager, taken: number[], at = 0;
const on = (store: Record<string, Listener[]>) => (type: string, fn: Listener) => { (store[type] ??= []).push(fn); };
const fire = (store: Record<string, Listener[]>, type: string, e: object = {}) => { for (const fn of store[type] ?? []) fn({ pointerId: MOUSE, ...e }); };
/** The mouse goes to a place on the screens, with the right button down (2) or not. */
const move = (to: number, buttons = 2) => { const by = to - at; at = to; fire(page, 'pointermove', { screenX: to, movementX: by, movementY: 0, button: -1, buttons }); };
const press = (from: number) => { at = from; fire(canvas, 'pointerdown', { button: 2, buttons: 2, screenX: from }); };
/** Which way it goes on looking round by itself: after half a second of a mouse that does not move. */
const turns = (): number => { let sum = 0; input.poll(1 / 60); for (let i = 0; i < 30; i++) sum += input.poll(1 / 60).lookX; return Math.sign(sum); };
/** The screen that the window is on, as a browser tells it. */
const screen = (s: { width?: number; availWidth?: number; availLeft?: number; left?: number }) => {
  vi.stubGlobal('screen', { width: 1920, availWidth: s.width ?? 1920, ...s }); page = {}; canvas = {}; taken = [];
  vi.stubGlobal('window', { addEventListener: on(page) });
  input = new InputManager({ addEventListener: on(canvas), setPointerCapture: (id: number) => { taken.push(id); }, releasePointerCapture: (id: number) => { taken = taken.filter((t) => t !== id); } } as unknown as HTMLElement);
};

beforeEach(() => screen({ availLeft: 0 }));
afterEach(() => vi.unstubAllGlobals());

describe('the mouse at the edge of the screen', () => {
  it('goes on looking round while the button is held, to that side, and stops as soon as it moves away', () => {
    press(700); move(300); expect(input.poll(1 / 60).lookX).toBeCloseTo(-1.6, 9); expect(turns()).toBe(0);
    move(0); expect(turns()).toBe(-1); let sum = 0; for (let i = 0; i < 60; i++) sum += input.poll(1 / 60).lookX; expect(sum).toBeCloseTo(-2.5, 6);
    move(40); expect(turns()).toBe(0); move(1919); expect(turns()).toBe(1);
    // Up and down along the edge it is still there.
    fire(page, 'pointermove', { screenX: 1919, movementX: 0, movementY: 30, button: -1, buttons: 2 }); expect(turns()).toBe(1);
    move(1918.9); expect(turns()).toBe(0);
  });
  it('does nothing without the button, and nothing for whoever only presses it there', () => {
    move(0, 0); expect(turns()).toBe(0);
    press(0); expect(turns()).toBe(0); fire(page, 'pointermove', { screenX: 0, movementX: 0, movementY: 9, button: -1, buttons: 2 }); expect(turns()).toBe(0);
  });
  it('waits a moment, and does not whip round after a long frame', () => {
    press(50); move(0); input.poll(0.03); expect(input.poll(0.03).lookX).toBe(0); expect(input.poll(0.03).lookX).toBeLessThan(0);
    expect(Math.abs(input.poll(5).lookX)).toBeLessThanOrEqual(0.25 + 1e-9);
  });
  it('is where the screen ends, with a taskbar on the left or on the right, and with a scale of 125 %', () => {
    for (const s of [{ availLeft: 60, availWidth: 1860 }, { availLeft: 0, availWidth: 1860 }, { left: 0, availLeft: 60, availWidth: 1860 }, { left: 0, availLeft: 0, availWidth: 1860 }, { availLeft: 60, availWidth: 1800 }, {}]) {
      screen(s); press(900); move(0); expect(turns(), JSON.stringify(s)).toBe(-1); move(60); expect(turns(), JSON.stringify(s)).toBe(0); move(1919); expect(turns(), JSON.stringify(s)).toBe(1);
      screen(s); press(900); move(60); expect(turns(), JSON.stringify(s)).toBe(0); screen(s); press(900); move(1859); expect(turns(), JSON.stringify(s)).toBe(0);
    }
    screen({ width: 1536, availLeft: 0 }); press(900); move(1535.2); expect(turns()).toBe(1);
  });
  it('is at the outer edges when the window is on a second screen, right or left of the first, with a taskbar on either side', () => {
    for (const s of [{ availLeft: 1920 }, { availLeft: 1980, availWidth: 1860 }, { availLeft: 1920, availWidth: 1860 }, { left: 1920, availLeft: 1980, availWidth: 1860 }]) { screen(s); press(2800); move(3839); expect(turns(), JSON.stringify(s)).toBe(1); }
    for (const s of [{ availLeft: -1920 }, { availLeft: -1860, availWidth: 1860 }, { availLeft: -1920, availWidth: 1860 }, { left: -1920, availLeft: -1860, availWidth: 1860 }]) { screen(s); press(-900); move(-1920); expect(turns(), JSON.stringify(s)).toBe(-1); }
  });
  it('is not at the seam to another screen: the mouse goes on there, and the page has seen it', () => {
    // The first screen, another one right of it.
    press(900); move(1919); input.poll(1 / 60); move(1925); expect(turns()).toBe(0); // (it only passed)
    move(1919); expect(turns()).toBe(0); move(1800); move(1919); expect(turns()).toBe(0);
    fire(page, 'pointerup', { button: 2, buttons: 0 }); press(900); move(1919); expect(turns()).toBe(0); move(0); expect(turns()).toBe(-1);
    // The window on the right one of two.
    screen({ availLeft: 1920 }); press(2500); move(1920); input.poll(1 / 60); move(1900); expect(turns()).toBe(0); move(1921); move(1920); expect(turns()).toBe(0); move(3839); expect(turns()).toBe(1);
  });
});

describe('letting the button go', () => {
  /** All that can end it. */
  const ends: Record<string, () => void> = {
    'on the page': () => fire(page, 'pointerup', { button: 2, buttons: 0 }),
    'while another button stays down: that comes as a move': () => fire(page, 'pointermove', { screenX: 0, movementX: 0, movementY: 0, button: 2, buttons: 1 }),
    'unseen: the mouse comes back without it': () => fire(page, 'pointermove', { screenX: 0, movementX: 0, movementY: 0, button: -1, buttons: 0 }),
    'last, after another button': () => fire(page, 'pointerup', { button: 0, buttons: 0 }),
    'by the system': () => fire(page, 'pointercancel'),
    'by losing the pointer': () => fire(canvas, 'lostpointercapture'),
    'by another window': () => fire(page, 'blur'),
    'by the settings, open and closed again': () => { input.setBlocked(true); input.setBlocked(false); },
  };
  for (const [how, end] of Object.entries(ends)) it(`ends the looking round and the turning at the edge: ${how}`, () => {
    press(500); move(0); expect(turns()).toBe(-1);
    end();
    expect(input.poll(1 / 60).looking).toBe(false); expect(turns()).toBe(0); expect(taken).toEqual([]);
    move(400, 0); expect(input.poll(1 / 60).lookX).toBe(0); move(0, 0); expect(turns()).toBe(0);
    press(300); expect(input.poll(1 / 60).looking).toBe(true); expect(turns()).toBe(0); // (and it can begin again)
  });
  it('the mouse is ours while the button is held: beside a window that is not maximised it goes on turning the view', () => {
    press(900); expect(taken).toEqual([MOUSE]); move(1300); expect(input.poll(1 / 60).lookX).toBeCloseTo(1.6, 9); move(1919); expect(turns()).toBe(1);
  });
  it('no menu of the browser opens where it is let go, but everywhere else as ever', () => {
    const menu = (): boolean => { let held = false; fire(page, 'contextmenu', { preventDefault: () => { held = true; } }); return held; };
    expect(menu()).toBe(false); fire(page, 'pointerdown', { button: 2 }); press(500); fire(page, 'pointerup', { button: 2, buttons: 0 }); expect(menu()).toBe(true);
    expect(menu()).toBe(false); fire(page, 'pointerdown', { button: 2 }); press(500); fire(page, 'pointerup', { button: 2, buttons: 0 }); fire(page, 'pointerdown', { button: 2 }); expect(menu()).toBe(false); // (in a text field)
  });
  it('what the mouse did before is not added to the next look round, however long no picture came', () => {
    press(500); move(100); fire(page, 'pointerup', { button: 2, buttons: 0 }); press(500); move(490); expect(input.poll(1 / 60).lookX).toBeCloseTo(-0.04, 9);
  });
  it('another pointer changes nothing', () => {
    press(500); for (const type of ['pointerup', 'pointercancel']) fire(page, type, { pointerId: 7, button: 0, buttons: 0 });
    fire(page, 'pointermove', { pointerId: 7, screenX: 10, movementX: 90, movementY: 0, buttons: 0 }); const f = input.poll(1 / 60); expect(f.looking).toBe(true); expect(f.lookX).toBe(0);
  });
  it('looks round also where the pointer cannot be taken', () => {
    canvas = {}; input = new InputManager({ addEventListener: on(canvas), setPointerCapture: () => { throw new Error('NotFoundError'); } } as unknown as HTMLElement);
    press(500); move(400); expect(input.poll(1 / 60).lookX).toBeCloseTo(-0.4, 9); fire(page, 'pointerup', { button: 2, buttons: 0 }); expect(input.poll(1 / 60).looking).toBe(false);
  });
});
