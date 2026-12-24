// Ghost wreck view slots (P4 fix): a kind that is full says so, so the game draws that claimed car
// another way instead of letting it vanish (every claimed id is hidden from the schedule).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GhostWreckView } from '../../src/render/ghostWreck';
import { allCars } from '../allCars';

await allCars();

describe('GhostWreckView slots', () => {
  it('reports when a kind is full, per frame', () => {
    const view = new GhostWreckView(new THREE.Group(), 2);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    view.begin();
    expect(view.addTraffic(1, 7, 0, p, q)).toBe(true);
    expect(view.addTraffic(1, 7, 0, p, q)).toBe(true);
    expect(view.addTraffic(1, 7, 0, p, q)).toBe(false); // that look is full
    expect(view.addTraffic(2, 7, 0, p, q)).toBe(true); // other kinds have their own slots
    expect(view.addPlayer(p, q, 0xff0000)).toBe(true);
    expect(view.addTraffic(99, 7, 0, p, q)).toBe(false); // no such model
    view.end();
    view.begin();
    expect(view.addTraffic(1, 7, 0, p, q)).toBe(true); // a new frame starts empty
    view.end();
  });
});
