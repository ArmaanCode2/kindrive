// The simple version of a car comes as a file of its own: that of the chosen car with the menu, the others behind it. Until a car
// is here another one stands in for it, and nothing that was made for the one is ever taken for the other.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CabinRenderer, hazardCorners } from '../../src/render/cabins';
import { cabinOf } from '../../src/render/cabinKit';
import { GhostWreckView } from '../../src/render/ghostWreck';
import { windscreenOf, WindshieldDecals } from '../../src/render/glass';
import { PlayerCarView } from '../../src/render/playerCarView';
import { hasCar, isShown, loadCar, playerCar, playerWheel, showCar, shownAs, steps } from '../../src/render/playerModels';
import { PoliceCars } from '../../src/render/police';
import { CAR_IDS, type CarId } from '../../src/vehicle/cars';

// The Fortuner's file does not come.
vi.mock('../../src/render/models/fortuner', () => { throw new Error('no connection'); });

const paint = new THREE.MeshLambertMaterial({ vertexColors: true });
const bodyOf = (v: PlayerCarView): THREE.BufferGeometry => (v.root.children[0] as THREE.InstancedMesh).geometry;
const come = async (id: CarId): Promise<void> => { await loadCar(id, 2); };

describe('cars that come one after the other', () => {
  it('without any there is nothing to draw, and it says so', () => {
    expect(CAR_IDS.some((id) => hasCar(id, 2) || isShown(id))).toBe(false);
    expect(() => playerCar('brz').body).toThrow(/not here/);
    expect(() => showCar('brz')).toThrow(/not here/);
  });

  it('the first stands in for all others, one of the same kind for its own kind, and each is itself once it is here', async () => {
    await come('swift');
    expect(isShown('swift')).toBe(false); // (here, but not made yet)
    showCar('swift');
    expect(CAR_IDS.map(shownAs)).toEqual(CAR_IDS.map(() => 'swift'));
    const swift = playerCar('swift').body;
    expect(playerCar('porsche').body).toBe(swift); expect(playerWheel('porsche')).toBe(playerWheel('swift')); expect(cabinOf('porsche')).toBe(cabinOf('swift')); expect(windscreenOf('porsche')).toBe(windscreenOf('swift'));

    const view = new PlayerCarView(paint, false); // (its first car is the BRZ, which is not here)
    expect(view.carId).toBe('swift'); expect(bodyOf(view)).toBe(swift);
    view.setCar('porsche'); expect(view.carId).toBe('swift');

    // What is made for all cars at once, with one of them here.
    const scene = new THREE.Scene(), decals = new WindshieldDecals(scene, 2), cabins = new CabinRenderer(scene), ghosts = new GhostWreckView(scene);
    ghosts.setDetail(2); decals.setDetail(2); cabins.setDetail(2);
    const police = new PoliceCars(scene, paint, paint, 0);
    expect(police.add('swift')).toBe(true); // no police yet: nothing to do
    police.prepare(); expect(police.ready).toBe(true);

    await come('brz');
    expect(playerCar('brz').body).not.toBe(swift); // can be made...
    view.setCar('brz'); expect(view.carId).toBe('swift'); // ...but is not shown before all of it is
    for (const make of steps('brz', 2)) make();
    ghosts.prepare('brz', 2); cabins.prepare('brz');
    let calls = 0; while (!police.add('brz')) calls++;
    expect(calls).toBeGreaterThan(5); expect(calls).toBeLessThan(60); // piece by piece
    showCar('brz'); ghosts.setDetail(2); decals.setDetail(2); cabins.setDetail(2);
    view.setCar('brz'); expect(view.carId).toBe('brz'); expect(bodyOf(view)).toBe(playerCar('brz').body);
    expect(shownAs('porsche')).toBe('brz'); expect(shownAs('fortuner')).toBe('swift'); // its own kind first
    expect(windscreenOf('brz')).not.toBe(windscreenOf('swift')); expect(hazardCorners('brz')).toHaveLength(4);
    // No two kinds share a glass: each has the numbers of its own cracks on it.
    const glass = scene.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).geometry.hasAttribute('damage')).map((m) => m.geometry);
    expect(glass).toHaveLength(CAR_IDS.length); expect(new Set(glass).size).toBe(CAR_IDS.length);

    // Police: both have their field, lamps and mountings.
    const before = scene.children.length; expect(police.add('brz')).toBe(true); expect(scene.children.length).toBe(before);
  });

  it('a file that does not come is asked for again, and holds nobody up', async () => {
    await expect(loadCar('fortuner', 2)).rejects.toThrow();
    expect(hasCar('fortuner', 2)).toBe(false); expect(isShown('fortuner')).toBe(false); expect(shownAs('fortuner')).toBe('swift');
    await come('porsche'); showCar('porsche'); expect(shownAs('porsche')).toBe('porsche');
  });
});
