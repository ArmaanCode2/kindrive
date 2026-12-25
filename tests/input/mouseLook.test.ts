// Looking round with the mouse: at the edge of the screen it cannot go on, and the view used to stop there, wherever that was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../../src/input/input';

type Listener = (e: unknown) => void;
let page: Record<string, Listener[]>, canvas: Record<string, Listener[]>, input: InputManager;
const on = (store: Record<string, Listener[]>) => (type: string, fn: Listener) => { (store[type] ??= []).push(fn); };
const fire = (store: Record<string, Listener[]>, type: string, e: unknown) => { for (const fn of store[type] ?? []) fn(e); };
const move = (screenX: number, movementX = 0) => fire(page, 'pointermove', { screenX, movementX, movementY: 0 });
/** How far it looks round in a second without the mouse moving. */
const turned = (): number => { let sum = 0; for (let i = 0; i < 60; i++) sum += input.poll(1 / 60).lookX; return sum; };

beforeEach(() => {
  page = {}; canvas = {};
  vi.stubGlobal('window', { addEventListener: on(page) }); vi.stubGlobal('screen', { width: 1920, availLeft: 0 });
  input = new InputManager({ addEventListener: on(canvas) } as unknown as HTMLElement);
});
afterEach(() => vi.unstubAllGlobals());

describe('the mouse at the edge of the screen', () => {
  it('goes on looking round while the button is held, to that side, and stops as soon as it moves away', () => {
    fire(canvas, 'pointerdown', { button: 2 }); move(300, -400); expect(input.poll(1 / 60).lookX).toBeCloseTo(-1.6, 9); expect(turned()).toBe(0);
    move(0, -300); input.poll(1 / 60); expect(turned()).toBeCloseTo(-2.5, 6);
    move(40, 40); input.poll(1 / 60); expect(turned()).toBe(0);
    move(1919, 1879); input.poll(1 / 60); expect(turned()).toBeCloseTo(2.5, 6);
    fire(page, 'pointerup', { button: 2 }); expect(turned()).toBe(0);
  });
  it('does nothing without the button, on a second screen beside it, or after the button was let go there', () => {
    move(0, -10); expect(turned()).toBe(0);
    fire(canvas, 'pointerdown', { button: 2 }); move(2400, 500); input.poll(1 / 60); expect(turned()).toBe(0);
    move(0, -2400); fire(page, 'pointerup', { button: 2 }); input.poll(1 / 60); fire(canvas, 'pointerdown', { button: 2 }); expect(turned()).toBe(0);
  });
  it('does not whip round after a long frame', () => {
    fire(canvas, 'pointerdown', { button: 2 }); move(0, 0); expect(Math.abs(input.poll(5).lookX)).toBeLessThanOrEqual(0.25 + 1e-9);
  });
});
