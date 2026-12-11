// Keyboard, mouse (free-look) and gamepad (standard mapping) folded into one per-frame input.
//
// Keyboard: W/Up throttle, S/Down brake (reverse when stopped), A/D or Left/Right steer,
// Space handbrake, C camera, R restart run, F3 performance overlay, hold right mouse to look around.
// Gamepad: left stick steer, RT throttle, LT brake, A handbrake, Y camera, Back restart, right stick look.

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
  cameraNext: boolean;
  restart: boolean;
  togglePerf: boolean;
  /** F4: cycle the quality override Auto -> Low -> Mid -> High. */
  cycleTier: boolean;
  /** True if a gamepad supplied analog input this frame. */
  analog: boolean;
}

const STICK_DEADZONE = 0.12;

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private mouseLook = false;
  private mouseDX = 0;
  private mouseDY = 0;
  private padPrev: boolean[] = [];

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F3', 'F4'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('pointerdown', (e) => {
      if (e.button === 2) this.mouseLook = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 2) this.mouseLook = false;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.mouseLook) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
  }

  poll(): FrameInput {
    const k = (code: string) => this.keys.has(code);
    const edge = (code: string) => this.pressed.has(code);
    const out: FrameInput = {
      throttle: k('KeyW') || k('ArrowUp') ? 1 : 0,
      brake: k('KeyS') || k('ArrowDown') ? 1 : 0,
      steer: (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0),
      handbrake: k('Space'),
      lookX: this.mouseDX * 0.004,
      lookY: this.mouseDY * 0.004,
      looking: this.mouseLook,
      cameraNext: edge('KeyC'),
      restart: edge('KeyR'),
      togglePerf: edge('F3'),
      cycleTier: edge('F4'),
      analog: false,
    };
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;

    const pad = navigator.getGamepads?.().find((p) => p && p.connected && p.mapping === 'standard');
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < STICK_DEADZONE ? 0 : (v - Math.sign(v) * STICK_DEADZONE) / (1 - STICK_DEADZONE));
      const sx = dz(pad.axes[0] ?? 0);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      // The stick only takes over steering when it is actually deflected, so holding a trigger while
      // steering with the keyboard keeps the keyboard steering.
      if (Math.abs(sx) > 0) {
        out.analog = true;
        out.steer = -sx;
      }
      out.throttle = Math.max(out.throttle, rt > 0.02 ? rt : 0);
      out.brake = Math.max(out.brake, lt > 0.02 ? lt : 0);
      out.handbrake ||= !!pad.buttons[0]?.pressed;
      const lx = dz(pad.axes[2] ?? 0);
      const ly = dz(pad.axes[3] ?? 0);
      if (lx || ly) {
        out.looking = true;
        out.lookX += lx * 0.05;
        out.lookY += ly * 0.05;
      }
      const now = pad.buttons.map((b) => b.pressed);
      const padEdge = (i: number) => now[i] && !this.padPrev[i];
      out.cameraNext ||= padEdge(3);
      out.restart ||= padEdge(8);
      this.padPrev = now;
    }
    return out;
  }

  get element(): HTMLElement {
    return this.target;
  }
}
