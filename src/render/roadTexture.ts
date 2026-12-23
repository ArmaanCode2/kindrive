// Generates the asphalt texture with lane markings painted in, so markings never z-fight
// with the road and the whole carriageway is one draw call per chunk.
// u = 0 at the outer paved edge, u = 1 at the median barrier foot; v repeats every CHUNK.textureRepeat metres.
import * as THREE from 'three';
import { Rng } from '../core/prng';
import { ASPHALT_INNER, CHUNK } from '../world/chunkGeometry';
import { GROOVES } from '../vehicle/rumble';
import { ROAD } from '../world/road';

export function createRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const width = ROAD.outerEdge - ASPHALT_INNER; // metres across
  const px = (metresFromOuter: number) => (metresFromOuter / width) * W;
  const py = (metresAlong: number) => (metresAlong / CHUNK.textureRepeat) * H;

  g.fillStyle = '#47494d';
  g.fillRect(0, 0, W, H);
  // Grain: small stones a little lighter or darker than the tar.
  const rng = new Rng(1234);
  for (let i = 0; i < 26000; i++) {
    const l = 60 + Math.floor(rng.next() * 26);
    g.fillStyle = `rgb(${l},${l + 1},${l + 4})`;
    g.fillRect(rng.next() * W, rng.next() * H, 1 + rng.next(), 1 + rng.next());
  }
  // Two soft darker tracks a lane, where the wheels run.
  for (let lane = 0; lane < ROAD.lanes; lane++) {
    const laneStart = ROAD.outerShoulder + lane * ROAD.laneWidth;
    for (const track of [ROAD.laneWidth / 2 - 0.85, ROAD.laneWidth / 2 + 0.85]) {
      const x0 = px(laneStart + track - 0.6), x1 = px(laneStart + track + 0.6), wear = g.createLinearGradient(x0, 0, x1, 0);
      wear.addColorStop(0, 'rgba(22,22,25,0)');
      wear.addColorStop(0.5, 'rgba(22,22,25,0.2)');
      wear.addColorStop(1, 'rgba(22,22,25,0)');
      g.fillStyle = wear;
      g.fillRect(x0, 0, x1 - x0, H);
    }
  }
  // Grooves milled into the shoulders just outside the lines: tyres sing on them (vehicle/rumble.ts).
  const inner = ROAD.outerShoulder + ROAD.lanes * ROAD.laneWidth, pitch = 0.3, across = GROOVES.to - GROOVES.from;
  for (const from of [ROAD.outerShoulder - GROOVES.to, inner + GROOVES.from]) for (let k = 0; k < Math.round(CHUNK.textureRepeat / pitch); k++) {
    g.fillStyle = 'rgba(18,18,20,0.5)'; g.fillRect(px(from), py(k * pitch), px(across), py(0.15));
    g.fillStyle = 'rgba(150,152,156,0.22)'; g.fillRect(px(from), py(k * pitch + 0.15), px(across), py(0.035));
  }
  const line = 0.15;
  g.fillStyle = '#e9e9e2';
  // Solid outer edge line between shoulder and slow lane.
  g.fillRect(px(ROAD.outerShoulder - line / 2), 0, px(line), H);
  // Dashed lane dividers: 3 m dash, 9 m gap.
  for (let k = 1; k < ROAD.lanes; k++) {
    const x = px(ROAD.outerShoulder + k * ROAD.laneWidth - line / 2);
    g.fillRect(x, 0, px(line), py(3));
  }
  // Solid inner edge line next to the inner shoulder.
  g.fillStyle = '#e6d36a';
  g.fillRect(px(ROAD.outerShoulder + ROAD.lanes * ROAD.laneWidth - line / 2), 0, px(line), H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}
