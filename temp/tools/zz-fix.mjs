// Throwaway (agent check): a repair to try, only on a cloud machine.
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'src/traffic/trafficPhysics.ts'; let t = readFileSync(f, 'utf8');
const put = (a, b) => { if (t.split(a).length !== 2) throw new Error('not once: ' + a); t = t.replace(a, () => b); };
put('if (ev.totalForceMagnitude() * PHYSICS_DT < MODELS[e.model].mass * BRUSH) return;', 'const mass = MODELS[e.model].mass, push = ev.totalForceMagnitude() * PHYSICS_DT * (e.mode === \'kinematic\' ? mass / (mass + this.ownMass) : 1);\n    if (push < Math.min(mass, 2100) * BRUSH) return;');
put('private chassisHandle = -1;', 'private chassisHandle = -1;\n  private ownMass = 1200;');
put('this.chassisHandle = playerChassis.handle;', 'this.chassisHandle = playerChassis.handle;\n    this.ownMass = playerChassis.parent()!.mass();');
writeFileSync(f, t);
