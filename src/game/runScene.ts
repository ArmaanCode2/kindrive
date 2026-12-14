// When the game restarts its simulation as the run on screen changes (BUG-010). Ragdolls, traffic hits and
// claims, a crashed or hosted car: all of it belongs to one run, for every role (driver, rider, spectator,
// a driver who left the car), so every change of the run on screen (a new run, or back to the lobby)
// restarts the simulation on the player's spawn slot. Except right after the session itself put the new run
// on the simulation (a driver's startRun did exactly that reset already, and synced the run clock after it).

/**
 * `prevRunId` / `nextRunId`: the run on this client's timeline before and now (-1: none, the lobby).
 * `appliedRunId`: the run the session last started on the simulation for our own car.
 */
export function sceneNeedsRestart(prevRunId: number, nextRunId: number, appliedRunId: number): boolean {
  if (nextRunId === prevRunId) return false;
  return !(nextRunId >= 0 && nextRunId === appliedRunId);
}
