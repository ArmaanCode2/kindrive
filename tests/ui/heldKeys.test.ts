// A panel that opens while a driving key is held must not have its focused button pressed by that key:
// Space (the handbrake) used to press "Ready for the next run" or close the crash menu when it was let go.
import { describe, expect, it } from 'vitest';
import { ignoreHeldKeys } from '../../src/ui/dom';

function key(panel: EventTarget, type: 'keydown' | 'keyup', code: string, repeat = false): Event {
  const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
  panel.dispatchEvent(e);
  return e;
}

/** Focus arrives in the panel from elsewhere on the page. */
function focus(panel: EventTarget): void {
  panel.dispatchEvent(Object.assign(new Event('focusin'), { relatedTarget: null }));
}

function panel(): EventTarget {
  const p = Object.assign(new EventTarget(), { contains: () => false });
  ignoreHeldKeys(p as unknown as HTMLElement);
  focus(p);
  return p;
}

describe('ignoreHeldKeys', () => {
  it('swallows the repeats and the release of a Space held since before the panel opened', () => {
    const p = panel();
    expect(key(p, 'keydown', 'Space', true).defaultPrevented).toBe(true);
    expect(key(p, 'keydown', 'Space', true).defaultPrevented).toBe(true);
    expect(key(p, 'keyup', 'Space').defaultPrevented).toBe(true);
  });

  it('leaves a fresh press alone, also right after the held one', () => {
    const p = panel();
    key(p, 'keydown', 'Space', true);
    key(p, 'keyup', 'Space');
    expect(key(p, 'keydown', 'Space').defaultPrevented).toBe(false);
    expect(key(p, 'keydown', 'Space', true).defaultPrevented).toBe(false);
    expect(key(p, 'keyup', 'Space').defaultPrevented).toBe(false);
  });

  it('forgets a press whose release went elsewhere (the button closed the panel) when it opens again', () => {
    const p = panel();
    key(p, 'keydown', 'Enter');
    focus(p);
    expect(key(p, 'keydown', 'Enter', true).defaultPrevented).toBe(true);
  });

  it('does not touch other keys (Tab, arrows, a held W)', () => {
    const p = panel();
    expect(key(p, 'keydown', 'KeyW', true).defaultPrevented).toBe(false);
    expect(key(p, 'keydown', 'Tab', true).defaultPrevented).toBe(false);
  });
});
