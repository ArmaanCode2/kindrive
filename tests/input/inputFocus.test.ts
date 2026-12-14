// BUG-008: keys pressed while a button or other control has focus belong to that control (Space
// activates a focused dialog button, and must not drive the car or be swallowed), and losing the
// window releases everything, free-look included. Node: window and the canvas are minimal fakes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager, isInteractiveTarget } from '../../src/input/input';

type Listener = (e: unknown) => void;

/** A minimal element: tag, attributes, classes, parent; closest() over a simple selector list. */
interface FakeEl { tagName: string; attrs: Record<string, string>; classes: string[]; parent: FakeEl | null; closest(sel: string): FakeEl | null }
function el(tagName: string, parent: FakeEl | null = null, attrs: Record<string, string> = {}, classes: string[] = []): FakeEl {
  const self: FakeEl = {
    tagName, attrs, classes, parent,
    closest(sel: string) {
      const parts = sel.split(',').map((x) => x.trim().toLowerCase());
      const matches = (n: FakeEl) => parts.some((s) => {
        if (s.startsWith('.')) return n.classes.includes(s.slice(1));
        const attr = /^\[(\w+)="?([\w-]+)"?\]$/.exec(s);
        if (attr) return n.attrs[attr[1]] === attr[2];
        return n.tagName.toLowerCase() === s;
      });
      for (let n: FakeEl | null = self; n; n = n.parent) if (matches(n)) return n;
      return null;
    },
  };
  return self;
}

let winListeners: Record<string, Listener[]>;
let canvasListeners: Record<string, Listener[]>;
const on = (store: Record<string, Listener[]>) => (type: string, fn: Listener) => { (store[type] ??= []).push(fn); };
const fire = (store: Record<string, Listener[]>, type: string, e: unknown) => { for (const fn of store[type] ?? []) fn(e); };

function key(type: 'keydown' | 'keyup', code: string, target: unknown) {
  const e = { type, code, repeat: false, target, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; } };
  fire(winListeners, type, e);
  return e;
}

let input: InputManager;
const body = el('BODY');
const canvas = el('CANVAS', body);

beforeEach(() => {
  winListeners = {};
  canvasListeners = {};
  vi.stubGlobal('window', { addEventListener: on(winListeners) });
  input = new InputManager({ addEventListener: on(canvasListeners) } as unknown as HTMLElement);
});
afterEach(() => vi.unstubAllGlobals());

describe('isInteractiveTarget', () => {
  it('is true inside buttons, form fields, links, dialogs and panels; false for the page and canvas', () => {
    const dialog = el('DIV', body, { role: 'dialog' });
    const panel = el('DIV', body, {}, ['panel', 'menu']);
    expect(isInteractiveTarget(el('BUTTON', body) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(el('INPUT', body) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(el('SELECT', body) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(el('TEXTAREA', body) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(el('A', body) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(el('SPAN', el('BUTTON', body)) as unknown as EventTarget)).toBe(true); // inside a button
    expect(isInteractiveTarget(el('DIV', dialog) as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(panel as unknown as EventTarget)).toBe(true);
    expect(isInteractiveTarget(body as unknown as EventTarget)).toBe(false);
    expect(isInteractiveTarget(canvas as unknown as EventTarget)).toBe(false);
    expect(isInteractiveTarget(null)).toBe(false);
    expect(isInteractiveTarget({} as EventTarget)).toBe(false); // window or a non-element
  });
});

describe('InputManager keys and focus', () => {
  it('drives from keys pressed on the page or canvas, and keeps Space/arrows from scrolling', () => {
    const e = key('keydown', 'Space', body);
    key('keydown', 'KeyW', canvas);
    const f = input.poll();
    expect(f.handbrake).toBe(true);
    expect(f.throttle).toBe(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it('leaves keys on a focused button or a dialog alone: no driving, no preventDefault', () => {
    const ready = el('BUTTON', el('DIV', body, {}, ['panel']));
    const space = key('keydown', 'Space', ready);
    const w = key('keydown', 'KeyW', ready);
    const arrow = key('keydown', 'ArrowDown', el('DIV', el('DIV', body, { role: 'dialog' })));
    key('keydown', 'KeyC', ready);
    const f = input.poll();
    expect(space.defaultPrevented).toBe(false); // the button gets its click
    expect(arrow.defaultPrevented).toBe(false);
    expect(w.defaultPrevented).toBe(false);
    expect(f.handbrake).toBe(false);
    expect(f.throttle).toBe(0);
    expect(f.brake).toBe(0);
    expect(f.cameraNext).toBe(false);
  });

  it('drives from a key whose control gave focus back while handling it (settings gear), not while focus stays', () => {
    const gear = el('BUTTON', body);
    vi.stubGlobal('document', { activeElement: body, body }); // the gear blurred itself in its own handler
    const w = key('keydown', 'KeyW', gear);
    expect(input.poll().throttle).toBe(1);
    expect(w.defaultPrevented).toBe(false); // W has no default to prevent anyway
    const sp = key('keydown', 'Space', gear);
    expect(sp.defaultPrevented).toBe(true);
    key('keyup', 'KeyW', body);
    key('keyup', 'Space', body);
    vi.stubGlobal('document', { activeElement: gear, body }); // focus stays on the button
    const sp2 = key('keydown', 'Space', gear);
    key('keydown', 'KeyW', gear);
    const f = input.poll();
    expect(f.throttle).toBe(0);
    expect(f.handbrake).toBe(false);
    expect(sp2.defaultPrevented).toBe(false);
  });

  it('still releases a key held while driving when it comes up over a control', () => {
    key('keydown', 'KeyW', canvas);
    expect(input.poll().throttle).toBe(1);
    key('keyup', 'KeyW', el('BUTTON', body));
    expect(input.poll().throttle).toBe(0);
  });

  it('on window blur releases keys, presses and free-look', () => {
    key('keydown', 'KeyA', canvas);
    key('keydown', 'KeyR', canvas);
    fire(canvasListeners, 'pointerdown', { button: 2 });
    fire(winListeners, 'pointermove', { movementX: 40, movementY: -10 });
    fire(winListeners, 'blur', {});
    const f = input.poll();
    expect(f.steer).toBe(0);
    expect(f.restart).toBe(false);
    expect(f.looking).toBe(false);
    expect(f.lookX).toBe(0);
    expect(f.lookY).toBe(0);
    // Mouse moves after the blur (button released outside the window) don't turn the view.
    fire(winListeners, 'pointermove', { movementX: 40, movementY: 5 });
    expect(input.poll().lookX).toBe(0);
  });
});
