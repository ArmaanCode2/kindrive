// The photo studio for the player cars: the model a car is made from and our car, in the same light, from the same place.
// Driven by studio.mjs. The models themselves are not in the repository (car_models/raw/<id>/).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { cabinParts, loadCar, playerCar, playerWheel, rearWheel, steeringPlace } from '../../../src/render/playerModels';
import { bringSkin, isPictured } from '../../../src/render/playerModels';
import { SKIN_PARS, SKIN_STEPS, SKIN_VERTEX, SKIN_VERTEX_PARS, skinOf } from '../../../src/render/skins';
import { SHAPES } from '../../../src/vehicle/shapes';
import type { CarId } from '../../../src/vehicle/cars';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface Cam { deg: number; up: number; far: number; aim?: [number, number, number]; fov?: number; eye?: [number, number, number] }
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.02, 200), pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.background = new THREE.Color(0xc9ccd1);
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(4, 8, 5); scene.add(sun);
const things: Record<string, THREE.Object3D> = {}, mask = new THREE.MeshBasicMaterial({ color: 0, side: THREE.DoubleSide });

/** Place a model in the game's space (metres, y = 0 the road, +Z ahead, +X left, z = 0 the middle of the car). */
async function source(id: string, place: { scale: number; back?: boolean; quarter?: boolean; wide?: number; x: number; y: number; z: number }): Promise<string[]> {
  const g = await new GLTFLoader().loadAsync(`/car_models/raw/${id}/scene.gltf`), o = new THREE.Group(), names = new Set<string>();
  g.scene.traverse((m) => { const q = m as THREE.Mesh; if (q.isMesh) { const s = q.material as THREE.MeshStandardMaterial; s.side = THREE.DoubleSide; names.add(s.name); } else if ((m as THREE.Line).isLine) m.visible = false; });
  o.add(g.scene); g.scene.scale.multiplyScalar(place.scale); if (place.back && !place.quarter) g.scene.rotation.y += Math.PI; if (place.quarter) g.scene.rotation.y += place.back ? -Math.PI / 2 : Math.PI / 2; o.scale.x = place.wide ?? 1; o.position.set(place.x, place.y, place.z);
  things.source = o; scene.add(o); return [...names];
}
/** Show only some materials of the source (a pattern), or all of them; `paint`: give those a colour. */
function only(pattern: string | null, not: string | null = null): void {
  things.source.traverse((m) => { const q = m as THREE.Mesh; if (q.isMesh) { const n = `${(q.material as THREE.Material).name} ${q.name}`; q.visible = (!pattern || new RegExp(pattern).test(n)) && (!not || !new RegExp(not).test(n)); } });
}
/** Our own meshes in the studio's light: colour, metal and roughness of every point as the game has them; `paint`: the player's colour. */
function ours(paint: number, side: THREE.Side = THREE.FrontSide, id: CarId = 'brz'): THREE.Material {
  const skin = isPictured(id); if (skin) paint = 0xffffff;
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, side, clearcoat: 0.6, clearcoatRoughness: 0.08 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uPaint = { value: new THREE.Color(paint) };
    s.vertexShader = 'attribute vec4 surface, finish; varying vec4 vSurface, vFinish;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface; vFinish = finish;');
    s.fragmentShader = 'uniform vec3 uPaint; varying vec4 vSurface, vFinish;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix( vec3( 1.0 ), uPaint, vSurface.w );').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x * ( 1.0 - 0.7 * vSurface.w );');
  };
  if (skin) {
    const plain = m.onBeforeCompile; m.customProgramCacheKey = () => 'studio-skin';
    m.onBeforeCompile = (s, r) => {
      plain.call(m, s, r); Object.assign(s.uniforms, skinOf(id)); s.vertexShader = SKIN_VERTEX_PARS + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${SKIN_VERTEX}`);
      // (Lacquer and metal as each material of the model says, not one for all.)
      s.fragmentShader = s.fragmentShader.replace('vFinish.x * ( 1.0 - 0.7 * vSurface.w )', 'vFinish.x').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = vSurface.x;');
      s.fragmentShader = SKIN_PARS + s.fragmentShader.replace('#include <color_fragment>', `${SKIN_STEPS}\n#include <color_fragment>\ndiffuseColor.rgb = kdPictured( diffuseColor.rgb, 1.0 );`).replace('#include <normal_fragment_maps>', 'normal = kdRelief( normal, dFdx( - vViewPosition ), dFdy( - vViewPosition ) );');
    };
  }
  return m;
}
const PAINTS: Record<CarId, number> = { swift: 0x0d3f8f, fortuner: 0xf2f2f0, brz: 0x123a86, porsche: 0xf2c20c, m8: 0x1b4f8a, scorpio: 0x1f3a2c, alto: 0xb3161c, wrangler: 0xc4210f, nano: 0xe8560c, ferrari: 0xb01016, m4: 0xffffff, amg: 0xffffff };
/** Our car at a level of detail: `game`, from outside with its glass and wheels; `inside`, what the driver sits in. */
async function game(id: CarId, level: 0 | 1 | 2 | 3, paint = PAINTS[id]): Promise<number[]> {
  await loadCar(id, 2); if (level < 2) await loadCar(id, level); await bringSkin(renderer, id, level);
  const c = playerCar(id, level), o = new THREE.Group(), s = SHAPES[id], mat = ours(paint, THREE.FrontSide, id), glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0e13, transparent: true, opacity: 0.55, roughness: 0.05, side: THREE.DoubleSide }), [wide, high] = rearWheel(id);
  o.add(new THREE.Mesh(c.body, mat), new THREE.Mesh(c.glass, glass));
  for (const [w, sx, sy] of [[s.front, 1, 1], [s.rear, wide, high]] as const) for (const side of [1, -1]) { const m = new THREE.Mesh(playerWheel(id, level), mat); m.scale.set(sx, sy, sy); if (side < 0) m.rotation.y = Math.PI; m.position.set(side * w.x, w.radius, w.z); o.add(m); }
  const i = new THREE.Group(), q = cabinParts(id, level), rim = q.rim && new THREE.Mesh(q.rim, mat); i.add(new THREE.Mesh(q.cabin, mat)); if (q.shell) i.add(new THREE.Mesh(q.shell, ours(paint, THREE.DoubleSide, id))); if (rim) { rim.applyMatrix4(steeringPlace(id)); i.add(rim); }
  for (const [k, v] of [['game', o], ['inside', i]] as const) { if (things[k]) scene.remove(things[k]); things[k] = v; scene.add(v); }
  return [c.body.index!.count / 3, playerWheel(id, level).index!.count / 3, q.cabin.index!.count / 3];
}
function shoot(what: string, c: Cam, w: number, h: number, flat = false): string {
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = c.fov ?? 24;
  const a = (c.deg * Math.PI) / 180, aim = new THREE.Vector3(...(c.aim ?? [0, 0.62, 0]));
  if (c.eye) camera.position.set(...c.eye); else camera.position.set(Math.sin(a) * c.far, c.up, Math.cos(a) * c.far).add(new THREE.Vector3(aim.x, 0, aim.z));
  camera.up.set(0, 1, 0); if (c.up > 6 * c.far) camera.up.set(0, 0, 1);
  camera.lookAt(aim); camera.updateProjectionMatrix();
  for (const [k, o] of Object.entries(things)) o.visible = k === what;
  scene.overrideMaterial = flat ? mask : null; scene.background = new THREE.Color(flat ? 0xffffff : 0xc9ccd1);
  renderer.render(scene, camera); return renderer.domElement.toDataURL('image/jpeg', 0.9);
}
Object.assign(window, { studio: { source, only, game, shoot, things, scene, camera, renderer, THREE } });
