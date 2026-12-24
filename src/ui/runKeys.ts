// Keys of a multiplayer run (P3) that the driving input (src/input) does not handle: H horn, G hazard
// lights, [ and ] previous / next driver while spectating, Esc the run menu; Co-pilot: P the driver's peek, the driving keys the guide's
// taps on the driver's shoulder (whoever guides has no car to steer); police chase: F the boost or the spikes. Edge presses, collected
// between frames and taken once a frame. Listens in the capture phase so it sees Esc before the settings
// dialog closes itself on it; ignored while the dialog is open (`blocked`) and while typing in a field.
import type { Tap } from '../game/copilot';

export interface RunKeyPresses {
  extra: boolean;
  peek: boolean;
  /** The last of them pressed since the frame before. */
  tap: Tap | null;
  horn: boolean;
  hazards: boolean;
  prevTarget: boolean;
  nextTarget: boolean;
}

const TAP_KEYS: Readonly<Record<string, Tap>> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'faster', KeyW: 'faster', ArrowDown: 'brake', KeyS: 'brake' };

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class RunKeys {
  /** Esc pressed (not repeated, not while typing or blocked). */
  onEscape: () => void = () => {};
  private readonly pending: RunKeyPresses = { extra: false, peek: false, tap: null, horn: false, hazards: false, prevTarget: false, nextTarget: false };
  /** Returned by take(), reused every frame. */
  private readonly out: RunKeyPresses = { extra: false, peek: false, tap: null, horn: false, hazards: false, prevTarget: false, nextTarget: false };

  constructor(private readonly blocked: () => boolean) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || typing(e.target) || this.blocked()) return;
      const p = this.pending;
      p.tap = TAP_KEYS[e.code] ?? p.tap;
      switch (e.code) {
        case 'KeyP': p.peek = true; break;
        case 'KeyF': p.extra = true; break;
        case 'KeyH': p.horn = true; break;
        case 'KeyG': p.hazards = true; break;
        case 'BracketLeft': p.prevTarget = true; break;
        case 'BracketRight': p.nextTarget = true; break;
        case 'Escape': this.onEscape(); break;
      }
    }, true);
  }

  /** This frame's presses (the same object every call); clears them. Nothing while blocked. */
  take(): RunKeyPresses {
    const p = this.pending, o = this.out;
    const live = !this.blocked();
    o.extra = live && p.extra;
    p.extra = false;
    o.peek = live && p.peek;
    o.tap = live ? p.tap : null;
    p.peek = false;
    p.tap = null;
    o.horn = live && p.horn;
    o.hazards = live && p.hazards;
    o.prevTarget = live && p.prevTarget;
    o.nextTarget = live && p.nextTarget;
    p.horn = p.hazards = p.prevTarget = p.nextTarget = false;
    return o;
  }
}
