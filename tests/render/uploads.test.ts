import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Courier, moving, sendPart, showInstances } from '../../src/render/uploads';

describe('sendPart', () => {
  it('sends the parts that changed, and everything once too many wait (a window without a size draws nothing)', () => {
    const data = new THREE.InstancedBufferAttribute(new Float32Array(4000), 4);
    const version = data.version;
    sendPart(data, 8, 4);
    sendPart(data, 40, 12);
    expect(data.updateRanges).toEqual([{ start: 8, count: 4 }, { start: 40, count: 12 }]);
    expect(data.version).toBeGreaterThan(version);
    for (let i = 0; i < 10_000; i++) sendPart(data, (i % 900) * 4, 4);
    expect(data.updateRanges.length).toBeLessThanOrEqual(64);
    expect(data.updateRanges[0]).toEqual({ start: 0, count: 4000 }); // and with it whatever waited before
  });
});

describe('meshes that are filled anew for every picture', () => {
  it('send only what is shown, with one range each that is used again', () => {
    const mesh = moving(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 50));
    mesh.setColorAt(0, new THREE.Color()); moving(mesh);
    expect([mesh.instanceMatrix.usage, mesh.instanceColor!.usage]).toEqual([THREE.DynamicDrawUsage, THREE.DynamicDrawUsage]);
    showInstances(mesh, 3); expect([mesh.count, mesh.visible]).toEqual([3, true]);
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 48 }]); expect(mesh.instanceColor!.updateRanges).toEqual([{ start: 0, count: 9 }]);
    const range = mesh.instanceMatrix.updateRanges[0], version = mesh.instanceMatrix.version;
    showInstances(mesh, 7); expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 112 }]); expect(mesh.instanceMatrix.updateRanges[0]).toBe(range); expect(mesh.instanceMatrix.version).toBeGreaterThan(version);
    const before = mesh.instanceMatrix.version; showInstances(mesh, 0); expect([mesh.count, mesh.visible]).toEqual([0, false]); expect(mesh.instanceMatrix.version).toBe(before);
  });
});

describe('Courier', () => {
  it('has a shape drawn once, one triangle of it into a target of its own, and leaves everything as it was', () => {
    const target = new THREE.WebGLRenderTarget(8, 8), drawn: [THREE.BufferGeometry, number, number, THREE.WebGLRenderTarget | null][] = []; let now: THREE.WebGLRenderTarget | null = target;
    const renderer = {
      getRenderTarget: () => now, setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { now = t; },
      render: (scene: THREE.Scene) => { const g = (scene.children[0] as THREE.Mesh).geometry; drawn.push([g, g.drawRange.start, g.drawRange.count, now]); },
    } as unknown as THREE.WebGLRenderer, courier = new Courier(renderer), shape = new THREE.BoxGeometry();
    courier.send(shape);
    expect(drawn).toHaveLength(1); expect(drawn[0].slice(0, 3)).toEqual([shape, 0, 3]); expect(drawn[0][3]).not.toBe(target);
    expect(now).toBe(target); expect(shape.drawRange).toEqual({ start: 0, count: Infinity });
    courier.send(new THREE.BufferGeometry()); expect(drawn).toHaveLength(1); // nothing to send
  });
});
