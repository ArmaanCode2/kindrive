// Shifting by hand: Q and E, LB and RB. One press is one gear, however long it is held.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager, inUse } from '../../src/input/input';

const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
let on: Record<string, (e: unknown) => void>;
const key = (code: string, repeat = false) => on.keydown({ code, repeat, target: null, preventDefault() {} });
const make = () => new InputManager({ addEventListener: () => {} } as unknown as HTMLElement);

beforeEach(() => {
  on = {};
  for (const b of pad.buttons) b.pressed = false;
  vi.stubGlobal('window', { addEventListener: (type: string, fn: (e: unknown) => void) => { on[type] ??= fn; } });
  vi.stubGlobal('navigator', { getGamepads: () => [pad] });
});
afterEach(() => vi.unstubAllGlobals());

describe('gear presses', () => {
  it('E is up, Q is down, once per press', () => {
    const input = make();
    key('KeyE');
    expect(input.poll().shift).toBe(1);
    key('KeyE', true); // held: the keyboard repeats
    expect(input.poll().shift).toBe(0);
    key('KeyQ');
    expect(input.poll().shift).toBe(-1);
  });

  it('RB is up, LB is down, once per press', () => {
    const input = make();
    pad.buttons[5].pressed = true;
    expect(input.poll().shift).toBe(1);
    expect(input.poll().shift).toBe(0);
    pad.buttons[5].pressed = false;
    pad.buttons[4].pressed = true;
    expect(input.poll().shift).toBe(-1);
  });

  it('nothing while a dialog has the keyboard, and a button held through it is no press after it', () => {
    const input = make();
    input.setBlocked(true);
    pad.buttons[5].pressed = true;
    key('KeyE');
    expect(input.poll().shift).toBe(0);
    input.setBlocked(false);
    expect(input.poll().shift).toBe(0);
  });

  it('every button of a gamepad says that somebody is there, also one that is held (Still there?)', () => {
    const input = make();
    expect(inUse(input.poll())).toBe(false);
    for (let i = 0; i < pad.buttons.length; i++) {
      pad.buttons[i].pressed = true; pad.buttons[i].value = 1;
      expect(inUse(input.poll()), `button ${i}`).toBe(true);
      pad.buttons[i].pressed = false; pad.buttons[i].value = 0;
      expect(inUse(input.poll())).toBe(false);
    }
    pad.buttons[0].pressed = true; // the handbrake
    for (let k = 0; k < 5; k++) expect(inUse(input.poll())).toBe(true);
  });

  it('any button is a tap, once, but no trigger: with those one drives (it ends the text at the finish)', () => {
    const input = make();
    pad.buttons[7].pressed = true; expect(input.poll().padTap).toBe(false);
    pad.buttons[1].pressed = true; expect(input.poll().padTap).toBe(true); expect(input.poll().padTap).toBe(false);
    pad.buttons[1].pressed = false; input.poll(); input.setBlocked(true); pad.buttons[2].pressed = true; expect(input.poll().padTap).toBe(false);
    input.setBlocked(false); expect(input.poll().padTap).toBe(false);
  });
});
