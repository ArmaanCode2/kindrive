// Solo play stops and waits for the player (never in a room, where the run goes on for everyone):
// - waiting: a new solo run holds its clock, and so its traffic, until the player first drives; reading the
//   controls first is not punished by the traffic, which never brakes;
// - paused: Esc (the pause panel) or the settings dialog stops the world where it is.
// Pure state; game.ts acts on it.
import type { GameMode } from './game';

/** Pedal travel that counts as driving off. */
const DRIVE_OFF = 0.05;

export class SoloPause {
  /** The run has not started: clock held until the first pedal. */
  waiting = false;
  /** The pause panel is open. */
  menu = false;
  /** The settings dialog is open. */
  settings = false;

  /** The world stands still. */
  paused(mode: GameMode): boolean {
    return mode === 'solo' && (this.menu || this.settings);
  }

  /** A new run on screen in `mode`: only a solo one waits. The settings dialog stays as it is. */
  newRun(mode: GameMode): void {
    this.waiting = mode === 'solo';
    this.menu = false;
  }

  /** Once a frame while driving is possible. True on the frame the player drives off. */
  driveOff(throttle: number, brake: number): boolean {
    if (!this.waiting || (throttle <= DRIVE_OFF && brake <= DRIVE_OFF)) return false;
    this.waiting = false;
    return true;
  }
}
