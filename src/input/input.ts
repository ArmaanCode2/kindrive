// Keyboard, mouse (free-look) and gamepad (standard mapping) folded into one per-frame input.
//
// Keyboard: W/Up throttle, S/Down brake (reverse when stopped), A/D or Left/Right steer,
// Space handbrake, Q/E shift down/up (manual gearbox), C camera, R restart run, F3 performance overlay, hold right mouse to look around.
// Gamepad: left stick steer, RT throttle, LT brake, A handbrake, LB/RB shift down/up, Y camera, Back restart, right stick look.
//
// Player settings (setControls): steering sensitivity (keyboard wheel speed and stick response curve,
// see steering.ts) and the stick dead zone. Mouse sensitivity and invert-look are applied by the
// camera code, not here. setBlocked(true) while a dialog (settings) has the keyboard.
import { applyDeadzone, setKeyboardSteerRate, stickResponse } from './steering';

export interface FrameInput {
  throttle: number;
  brake: number;
  /** Target steering -1..1, positive = left. Keyboard gives -1/0/1, sticks give analog values. */
  steer: number;
  handbrake: boolean;
  /** Free-look deltas this frame (radians-ish units) and whether free-look is active. */
  lookX: number;
  lookY: number;
  looking: boolean;
  /** Manual gearbox: +1 or -1 on the frame of the press, else 0. */
  shift: number;
  cameraNext: boolean;
  restart: boolean;
  togglePerf: boolean;
  /** F4: cycle the quality choice Auto -> Low -> Mid -> High (saved in the settings). */
  cycleTier: boolean;
  /** True if a gamepad supplied analog input this frame. */
  analog: boolean;
  /** A button of the gamepad (any but the triggers) went down in this frame. */
  padTap: boolean;
  /** The gamepad's camera button went down. */
  padView: boolean;
  /** Its third button (X) did: the boost or the spikes of a police chase. */
  padExtra: boolean;
  /** Its cross, pressed in this frame: 1 up, 2 down, 3 left, 4 right; 0 none. */
  padCross: number;
}

/** Somebody is at the controls in this frame: any of them, the buttons of a gamepad, too. (A gamepad sends the page no events.) */
export const inUse = (f: Readonly<FrameInput>): boolean =>
  f.analog || f.looking || f.throttle > 0 || f.brake > 0 || f.handbrake || f.padTap || f.shift !== 0 || f.restart || f.cameraNext;

/** The settings InputManager uses (GameSettings.controls has them). */
export interface ControlOptions {
  /** 0.5..1.5, 1 = unchanged. */
  steeringSensitivity: number;
  /** Stick dead zone 0..0.3. */
  gamepadDeadzone: number;
  /** It may shake (default: yes). */
  gamepadRumble?: boolean;
}

const DEFAULT_DEADZONE = 0.12;
/** Right stick at full deflection: free-look speed, radians a second (times the mouse sensitivity). */
const PAD_LOOK_RATE = 3;
/** The mouse is at the edge of the screen and cannot go on: the view turns on by itself, radians a second, once the mouse has been there so long, s. */
const EDGE_LOOK_RATE = 2.5, EDGE_REST = 0.08;
/**
 * At which edge of the screen `x` (MouseEvent.screenX) is: -1 left, 1 right, 0 at neither. It counts on over all screens that stand
 * beside each other, and nobody tells a page about the others; but where the mouse has already been further out (`from`, `to`: as far
 * as it was seen), another one begins, and that is no edge.
 */
const edgeOf = (x: number, from: number, to: number): number => {
  const s = (globalThis as { screen?: Screen & { availLeft?: number; left?: number } }).screen;
  if (!s || !(s.width > 0) || !Number.isFinite(x)) return 0;
  // Only Firefox says where the screen begins (left). The others say where the room for windows does (availLeft): right of a bar that
  // stands on the left. On the first screen, which begins at 0, that is plain; on another the bar may stand on either side.
  const bar = Math.max(0, s.width - (s.availWidth ?? s.width)), room = s.availLeft ?? 0, left = s.left ?? (room >= 0 && room <= bar ? 0 : room);
  const edge = edgeFrom(x, left, s.width) || (s.left === undefined && left !== 0 ? edgeFrom(x, left - bar, s.width) : 0);
  return (edge < 0 && x < from + 1) || (edge > 0 && x > to - 1) ? edge : 0;
};
/** The same for a screen that begins at `left`. (With a scale of 125 % the last place is not a whole number.) */
const edgeFrom = (x: number, left: number, width: number): number => (x >= left && x < left + 1 ? -1 : x >= left + width - 1.5 && x <= left + width ? 1 : 0);
/** Longest frame the stick look counts, seconds (a stall must not whip the camera round). */
const MAX_LOOK_SECONDS = 0.1;
/** Standard-mapping buttons with press edges: Y = camera, Back = restart, LB and RB = gears. */
const PAD_CAMERA = 3;
const PAD_EXTRA = 2;
const PAD_RESTART = 8;
const PAD_DOWN = 4;
const PAD_UP = 5;
const PREVENT_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F3', 'F4']);
/** Keys pressed with focus in one of these belong to the page (Space clicks a focused button). */
const INTERACTIVE = 'button, input, select, textarea, a, [role="dialog"], .panel';

/**
 * Whether a key event's target is a control or inside a dialog or panel (run menu, results, lobby):
 * then the game neither drives from the key nor calls preventDefault on it.
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null;
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest(INTERACTIVE) != null;
}

/**
 * The key is the page's: it went to a control, and focus is still on one now that the event reaches
 * the window. A control that hands focus back to the game while handling this very key (the settings
 * gear blurs itself on the first driving key) no longer owns it, so that key drives.
 */
function pageOwnsKey(e: KeyboardEvent): boolean {
  if (!isInteractiveTarget(e.target)) return false;
  const doc = (globalThis as { document?: Document }).document;
  return !doc || isInteractiveTarget(doc.activeElement);
}

const clamp = (v: number, lo: number, hi: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Whether any button but the two triggers (6 and 7) is down. */
function anyButton(pad: Gamepad): boolean {
  for (let i = 0; i < pad.buttons.length; i++) if (i !== 6 && i !== 7 && pad.buttons[i].pressed) return true;
  return false;
}

function standardPad(): Gamepad | null {
  const pads = navigator.getGamepads?.();
  if (!pads) return null;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected && p.mapping === 'standard') return p;
  }
  return null;
}

/** One shake lasts, and the next is asked for after, ms. A pad nobody has touched for this long lies on the table. */
const SHAKE_MS = 140, SHAKE_EVERY_MS = 100, PAD_IDLE_MS = 8000;

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private mouseLook = false;
  private mouseDX = 0;
  private mouseDY = 0;
  /** While it looks round: which mouse it is, at which edge of the screen it was stopped, and since when, s; how far to both sides it has been. */
  private lookPointer = -1;
  /** The right button went down on the picture: the menu that the browser opens when it is let go, wherever that is, is not wanted. */
  private noMenu = false;
  private mouseEdge = 0;
  private edgeFor = 0;
  private seenFrom = Number.POSITIVE_INFINITY;
  private seenTo = Number.NEGATIVE_INFINITY;
  private readonly padPrev: boolean[] = [];
  private deadzone = DEFAULT_DEADZONE;
  private sensitivity = 1;
  private blocked = false;
  /** The gamepad shakes only for whoever drives with it: when it was last touched, ms. */
  private padUsed = Number.NEGATIVE_INFINITY;
  /** A gamepad is what they drive with right now. */
  get padInUse(): boolean { return performance.now() - this.padUsed < PAD_IDLE_MS; }
  private rumbles = true;
  private shaking = false;
  private shakeNext = 0;
  private readonly shake = { duration: SHAKE_MS, strongMagnitude: 0, weakMagnitude: 0 };
  /** Returned by every poll() (no per-frame allocation): read it before the next poll. */
  private readonly out: FrameInput = {
    throttle: 0, brake: 0, steer: 0, handbrake: false, lookX: 0, lookY: 0, looking: false, shift: 0,
    cameraNext: false, restart: false, togglePerf: false, cycleTier: false, analog: false, padTap: false, padView: false, padExtra: false, padCross: 0,
  };
  private padHeld = false;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.blocked || pageOwnsKey(e)) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
    });
    // Always released, wherever the focus went while the key was down.
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // Alt-Tab never delivers the keyup / pointerup: let go of everything.
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pressed.clear();
      this.endLook();
      this.mouseDX = this.mouseDY = 0;
    });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('contextmenu', (e) => { if (this.noMenu) e.preventDefault(); this.noMenu = false; });
    window.addEventListener('pointerdown', () => { this.noMenu = false; }, true); // (before the picture hears of it)
    target.addEventListener('pointerdown', (e) => {
      this.noMenu = e.button === 2;
      if (e.button !== 2 || this.blocked) return;
      this.mouseLook = true;
      this.mouseDX = this.mouseDY = 0;
      this.mouseEdge = this.edgeFor = 0;
      this.lookPointer = e.pointerId;
      // From here on we hear of it wherever it goes, over the tabs and out of the window, too, and of its button.
      try { target.setPointerCapture(e.pointerId); } catch { /* (it is gone already) */ }
    });
    // (A mouse says pointerup only with its last button; that the right one alone was let go comes as a pointermove.)
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => { if (e.pointerId === this.lookPointer) this.endLook(); });
    target.addEventListener('lostpointercapture', (e) => { if (e.pointerId === this.lookPointer) this.endLook(); });
    window.addEventListener('pointermove', (e) => {
      if (Number.isFinite(e.screenX)) { this.seenFrom = Math.min(this.seenFrom, e.screenX); this.seenTo = Math.max(this.seenTo, e.screenX); }
      if (!this.mouseLook || e.pointerId !== this.lookPointer) return;
      if ((e.buttons & 2) === 0) { this.endLook(); return; }
      // It was moved against the edge; up and down along it changes nothing.
      const edge = edgeOf(e.screenX, this.seenFrom, this.seenTo);
      if (edge === 0 || e.movementX !== 0) this.mouseEdge = edge * e.movementX > 0 ? edge : 0;
      if (this.mouseEdge === 0) this.edgeFor = 0;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
  }

  /** Apply the player's control settings (steering sensitivity, stick dead zone). */
  setControls(c: ControlOptions): void {
    this.sensitivity = clamp(c.steeringSensitivity, 0.5, 1.5, 1);
    this.deadzone = clamp(c.gamepadDeadzone, 0, 0.3, DEFAULT_DEADZONE);
    setKeyboardSteerRate(this.sensitivity);
    this.rumbles = c.gamepadRumble ?? true;
  }

  /**
   * While blocked (the settings dialog is open) poll() reports no input at all. Held keys and mouse
   * look are released on both edges: a key held when the dialog opened has its keyup inside the
   * dialog, and must not stay stuck down afterwards.
   */
  setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    this.keys.clear();
    this.pressed.clear();
    this.endLook();
    this.mouseDX = this.mouseDY = 0;
  }

  private endLook(): void {
    if (!this.mouseLook) return;
    this.mouseLook = false;
    this.mouseEdge = this.edgeFor = 0;
    try { this.target.releasePointerCapture(this.lookPointer); } catch { /* (it was let go) */ }
  }

  get isBlocked(): boolean {
    return this.blocked;
  }

  /** This frame's input. `frameSeconds`: time since the last poll (the stick turns the view at a rate). */
  poll(frameSeconds = 1 / 60): FrameInput {
    const out = this.out;
    const keys = this.keys;
    const pressed = this.pressed;
    const pad = standardPad();
    if (this.blocked) {
      out.throttle = out.brake = out.steer = out.lookX = out.lookY = out.shift = 0;
      out.handbrake = out.looking = out.cameraNext = out.restart = out.togglePerf = out.cycleTier = out.analog = out.padTap = out.padView = out.padExtra = false;
      out.padCross = 0;
      pressed.clear();
      this.mouseDX = this.mouseDY = 0;
      // Keep the button history current, so a button held through the dialog is not a press after it.
      if (pad) {
        this.padEdge(pad, PAD_CAMERA);
        this.padEdge(pad, PAD_EXTRA);
        this.padEdge(pad, PAD_RESTART);
        this.padEdge(pad, PAD_DOWN);
        this.padEdge(pad, PAD_UP);
        for (let i = 12; i <= 15; i++) this.padEdge(pad, i);
        this.padHeld = anyButton(pad);
      }
      return out;
    }

    out.throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
    out.brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
    out.steer = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    out.handbrake = keys.has('Space');
    out.lookX = this.mouseDX * 0.004;
    out.lookY = this.mouseDY * 0.004;
    out.looking = this.mouseLook;
    if (this.mouseEdge !== 0) {
      const dt = Math.min(MAX_LOOK_SECONDS, Math.max(0, frameSeconds));
      this.edgeFor += dt;
      if (this.edgeFor > EDGE_REST) out.lookX += this.mouseEdge * EDGE_LOOK_RATE * dt;
    }
    out.shift = (pressed.has('KeyE') ? 1 : 0) - (pressed.has('KeyQ') ? 1 : 0);
    out.cameraNext = pressed.has('KeyC');
    out.restart = pressed.has('KeyR');
    out.togglePerf = pressed.has('F3');
    out.cycleTier = pressed.has('F4');
    out.analog = out.padTap = out.padView = out.padExtra = false;
    out.padCross = 0;
    pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;

    if (pad) {
      const dz = this.deadzone;
      const sx = stickResponse(applyDeadzone(pad.axes[0] ?? 0, dz), this.sensitivity);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      // The stick only takes over steering when it is actually deflected, so holding a trigger while
      // steering with the keyboard keeps the keyboard steering.
      if (Math.abs(sx) > 0) {
        out.analog = true;
        out.steer = -sx;
      }
      if (Math.abs(sx) > 0 || rt > 0.02 || lt > 0.02 || pad.buttons[0]?.pressed) this.padUsed = performance.now();
      out.throttle = Math.max(out.throttle, rt > 0.02 ? rt : 0);
      out.brake = Math.max(out.brake, lt > 0.02 ? lt : 0);
      out.handbrake ||= !!pad.buttons[0]?.pressed;
      const lx = applyDeadzone(pad.axes[2] ?? 0, dz);
      const ly = applyDeadzone(pad.axes[3] ?? 0, dz);
      if (lx || ly) {
        out.looking = true;
        const turn = PAD_LOOK_RATE * Math.min(MAX_LOOK_SECONDS, Math.max(0, frameSeconds));
        out.lookX += lx * turn;
        out.lookY += ly * turn;
      }
      // Evaluate both edges (each updates its button's history).
      const held = anyButton(pad);
      out.padTap = held && !this.padHeld;
      this.padHeld = held;
      const camera = this.padEdge(pad, PAD_CAMERA);
      const restart = this.padEdge(pad, PAD_RESTART);
      const up = this.padEdge(pad, PAD_UP), down = this.padEdge(pad, PAD_DOWN);
      if (up !== down) out.shift = up ? 1 : -1;
      out.padView = camera;
      out.padExtra = this.padEdge(pad, PAD_EXTRA);
      for (let i = 12; i <= 15; i++) if (this.padEdge(pad, i)) out.padCross = i - 11;
      out.cameraNext ||= camera;
      out.restart ||= restart;
    }
    return out;
  }

  /**
   * Shake the gamepad, 0..1 for its big and its small motor. For every frame: it is told ten times a second at most, each
   * time for a little longer than until the next, so it stops by itself.
   */
  rumble(strong: number, weak: number, now: number): void {
    const on = (strong > 0.02 || weak > 0.02) && this.rumbles && !this.blocked && now - this.padUsed < PAD_IDLE_MS;
    if ((!on && !this.shaking) || now < this.shakeNext) return;
    this.shaking = on;
    this.shakeNext = now + SHAKE_EVERY_MS;
    if (!on) return;
    this.shakeFor(strong, weak, SHAKE_MS);
  }

  /** One jolt: a hard hit, a crash. */
  jolt(strong: number, ms: number): void {
    const now = performance.now();
    if (!this.rumbles || now - this.padUsed >= PAD_IDLE_MS) return;
    this.shakeNext = now + ms;
    this.shakeFor(strong, strong, ms);
  }

  private shakeFor(strong: number, weak: number, ms: number): void {
    const motor = standardPad()?.vibrationActuator;
    if (typeof motor?.playEffect !== 'function') return;
    const s = this.shake;
    s.duration = ms;
    s.strongMagnitude = Math.min(1, Math.max(0, strong));
    s.weakMagnitude = Math.min(1, Math.max(0, weak));
    motor.playEffect('dual-rumble', s).catch(() => {}); // (a pad without motors, or one that was just unplugged)
  }

  get element(): HTMLElement {
    return this.target;
  }

  /** True on the frame button i goes down; records its state for the next frame. */
  private padEdge(pad: Gamepad, i: number): boolean {
    const down = !!pad.buttons[i]?.pressed;
    const edge = down && !this.padPrev[i];
    this.padPrev[i] = down;
    return edge;
  }
}
