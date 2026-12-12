// Keys of a multiplayer run (P3) that the driving input (src/input) does not handle: H horn, G hazard
// lights, [ and ] previous / next driver while spectating, Esc the run menu. Edge presses, collected
// between frames and taken once a frame. Listens in the capture phase so it sees Esc before the settings
// dialog closes itself on it; ignored while the dialog is open (`blocked`) and while typing in a field.
export interface RunKeyPresses {
  horn: boolean;
  hazards: boolean;
  prevTarget: boolean;
  nextTarget: boolean;
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class RunKeys {
  /** Esc pressed (not repeated, not while typing or blocked). */
  onEscape: () => void = () => {};
  private readonly pending: RunKeyPresses = { horn: false, hazards: false, prevTarget: false, nextTarget: false };
  /** Returned by take(), reused every frame. */
  private readonly out: RunKeyPresses = { horn: false, hazards: false, prevTarget: false, nextTarget: false };

  constructor(private readonly blocked: () => boolean) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || typing(e.target) || this.blocked()) return;
      const p = this.pending;
      switch (e.code) {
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
    o.horn = live && p.horn;
    o.hazards = live && p.hazards;
    o.prevTarget = live && p.prevTarget;
    o.nextTarget = live && p.nextTarget;
    p.horn = p.hazards = p.prevTarget = p.nextTarget = false;
    return o;
  }
}
