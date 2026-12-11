import * as THREE from 'three';
import { initPhysics, PhysicsWorld } from './physics/physics';
import { TIERS } from './render/quality';
import { createRoadTexture } from './render/roadTexture';
import { createRenderer, createScene } from './render/scene';
import { ChunkManager } from './world/chunks';
import { Road, ROAD } from './world/road';

// Slice 3 preview: a camera driving the slow lane at 30 m/s to check road streaming.
async function boot(): Promise<void> {
  const container = document.getElementById('app')!;
  const renderer = createRenderer(container);
  if (!renderer) {
    document.getElementById('overlay')!.textContent = 'WebGL hardware acceleration is unavailable.';
    return;
  }
  await initPhysics();
  const tier = TIERS.mid;
  const ctx = createScene(renderer, tier);
  const physics = new PhysicsWorld();
  const road = new Road(20261211);
  const roadMat = new THREE.MeshLambertMaterial({ map: createRoadTexture(tier.anisotropy) });
  const decorMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const chunks = new ChunkManager(road, physics, ctx.scene, roadMat, decorMat, false);
  chunks.setAhead(tier.drawDistance);

  const camera = new THREE.PerspectiveCamera(65, 1, 0.5, tier.drawDistance + 50);
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  let worldZ = 0;
  const p = { x: 0, y: 0, z: 0 };
  const ahead = { x: 0, y: 0, z: 0 };
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    worldZ += 30 * dt;
    if (physics.localZ(worldZ) > 1000) {
      physics.originZ += 1000;
      chunks.rebase();
    }
    chunks.update(worldZ);
    road.pointAt(worldZ, ROAD.laneOffset(1, -1), p);
    road.pointAt(worldZ + 20, ROAD.laneOffset(1, -1), ahead);
    camera.position.set(p.x, p.y + 1.3, physics.localZ(p.z));
    camera.lookAt(ahead.x, ahead.y + 1.2, physics.localZ(ahead.z));
    ctx.sky.position.copy(camera.position);
    renderer.render(ctx.scene, camera);
    (window as unknown as { __kd: unknown }).__kd = { worldZ, originZ: physics.originZ, info: renderer.info.render };
  });
}

void boot();
