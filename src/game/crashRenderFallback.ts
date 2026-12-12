// What runs in place of workstream E's crash render pieces until they are merged (see crashPorts.ts): no
// shake, no glass, no ragdoll view (no ragdolls exist before B either), no ragdoll camera (the game then
// chases the pelvis with the normal rig), traffic ghosts drawn as ordinary traffic, and a plain coasting
// model for ghost wrecks. At merge, game.ts builds its CrashRender from E's exports instead.
import type { BodyState } from '../net/protocol';
import type { CrashRender, WorldPose } from './crashPorts';

/** Fallback coasting: velocity decays at this rate (1/s); the wreck keeps its height above the road. */
const COAST_DECAY = 1.2;

/**
 * Fallback ghost-wreck model: horizontal velocity decaying exponentially to rest, the rotation as it was,
 * the height following the road under it. World coordinates.
 */
export function coastingWreckPose(s: BodyState, tSeconds: number, roadY: (z: number) => number, out: WorldPose): WorldPose {
  const t = tSeconds > 0 ? tSeconds : 0;
  const k = (1 - Math.exp(-COAST_DECAY * t)) / COAST_DECAY;
  out.px = s.px + s.vx * k;
  out.pz = s.pz + s.vz * k;
  out.py = s.py + (roadY(out.pz) - roadY(s.pz));
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  return out;
}

export function createFallbackCrashRender(): CrashRender {
  return {
    shake: () => {},
    setWindshield: () => {},
    drawRagdolls: () => {},
    followRagdoll: () => false,
    stopRagdollCamera: () => {},
    ghostWreckPose: coastingWreckPose,
    beginGhosts: () => {},
    endGhosts: () => {},
    addTrafficGhost: () => false,
  };
}
