// Fixed-timestep accumulator (Glenn Fiedler, "Fix Your Timestep").
// The renderer produces time; the simulation consumes it in fixed steps.

export interface StepPlan {
  /** Physics steps to run this frame. */
  steps: number;
  /** Blend factor between the previous and current physics state, in [0, 1). */
  alpha: number;
  /** Time thrown away because more than maxSteps were owed (brief slow motion beats a death spiral). */
  droppedSeconds: number;
}

export class FixedStepper {
  private accumulator = 0;

  constructor(
    readonly dt = 1 / 60,
    readonly maxSteps = 3,
    readonly maxFrameSeconds = 0.25,
  ) {}

  advance(frameSeconds: number): StepPlan {
    const frame = Number.isFinite(frameSeconds) && frameSeconds > 0
      ? Math.min(frameSeconds, this.maxFrameSeconds)
      : 0;
    this.accumulator += frame;

    // A small epsilon keeps exact 1/60 frames from losing a step to rounding.
    let steps = Math.floor((this.accumulator + 1e-9) / this.dt);
    let droppedSeconds = 0;
    if (steps > this.maxSteps) {
      droppedSeconds = (steps - this.maxSteps) * this.dt;
      steps = this.maxSteps;
      this.accumulator -= droppedSeconds;
    }
    this.accumulator = Math.max(0, this.accumulator - steps * this.dt);
    const alpha = Math.min(this.accumulator / this.dt, 0.999999);
    return { steps, alpha, droppedSeconds };
  }

  reset(): void {
    this.accumulator = 0;
  }
}
