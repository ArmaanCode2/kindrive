import { describe, expect, it } from 'vitest';
import { buildJolt, buildRapier } from '../src/bench/scenes';

describe('benchmark scenes', () => {
  it('Rapier base scene builds 8 cars + 30 traffic bodies and steps', async () => {
    const scene = await buildRapier('base');
    expect(scene.bodies).toBe(38);
    for (let i = 0; i < 30; i++) scene.step();
    scene.dispose();
  });

  it('Rapier ragdoll scene adds 8 x 13 ragdoll bodies', async () => {
    const scene = await buildRapier('ragdolls');
    expect(scene.bodies).toBe(38 + 104);
    for (let i = 0; i < 30; i++) scene.step();
    scene.dispose();
  });

  it('Jolt base scene builds road + 8 cars + 30 traffic bodies and steps', async () => {
    const scene = await buildJolt('base');
    expect(scene.bodies).toBe(39);
    for (let i = 0; i < 30; i++) scene.step();
    scene.dispose();
  });

  it('Jolt ragdoll scene adds 8 x 13 ragdoll bodies', async () => {
    const scene = await buildJolt('ragdolls');
    expect(scene.bodies).toBe(39 + 104);
    for (let i = 0; i < 30; i++) scene.step();
    scene.relaunch();
    for (let i = 0; i < 10; i++) scene.step();
    scene.dispose();
  });

  it('Rapier ragdolls can be thrown again without errors', async () => {
    const scene = await buildRapier('ragdolls');
    for (let i = 0; i < 30; i++) scene.step();
    scene.relaunch();
    for (let i = 0; i < 10; i++) scene.step();
    scene.dispose();
  });
});
