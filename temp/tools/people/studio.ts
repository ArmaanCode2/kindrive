// The photo studio for the characters: driven by studio.mjs.
import * as THREE from 'three';
import type { LookId } from '../../../src/game/characters';
import { AVATAR_PARTS, buildAvatarGeometries, NECK } from '../../../src/render/avatar';
import { isCharacter, loadPerson, personShapes, type PersonLevel } from '../../../src/render/people';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(20, 1, 0.02, 50), sun = new THREE.DirectionalLight(0xfff3e2, 2.6), rim = new THREE.DirectionalLight(0xbcd4ff, 1.1), sky = new THREE.HemisphereLight(0xdfeaff, 0x8a8078, 1.7);
sun.position.set(1.6, 2.4, 3); rim.position.set(-2.5, 1.5, -2); scene.add(sun, rim, sky);
const mat = new THREE.MeshLambertMaterial({ vertexColors: true }), group = new THREE.Group(); scene.add(group);
let head: THREE.Mesh | null = null;
async function show(look: LookId, level: PersonLevel, flat = false): Promise<number> {
  await loadPerson(look); group.clear(); mat.flatShading = flat;
  if (isCharacter(look)) { const g = personShapes(look, level); group.add(new THREE.Mesh(g.full, mat), (head = new THREE.Mesh(g.head, mat))); return (g.full.index!.count + g.head.index!.count) / 3; }
  const g = buildAvatarGeometries(), shirt = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xc23a2e }), skin = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xe9bc98 });
  group.add(new THREE.Mesh(g.full, shirt), (head = new THREE.Mesh(g.head, skin))); head.position.copy(NECK); return 0;
}
/** The head turned (radians), as for somebody who looks aside. */
function turn(yaw: number, pitch: number): void { if (!head) return; const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ')); head.matrixAutoUpdate = false; head.matrix.makeTranslation(NECK.x, NECK.y, NECK.z).multiply(m).multiply(new THREE.Matrix4().makeTranslation(-NECK.x, -NECK.y, -NECK.z)); }
/** Thrown about: every joint of the skeleton bent by `a` radians. */
function bent(look: LookId, level: PersonLevel, a: number): void {
  if (!isCharacter(look)) return;
  const g = personShapes(look, level).skinned, bones = AVATAR_PARTS.map(() => new THREE.Bone()), mesh = new THREE.SkinnedMesh(g, mat), up: Record<string, string> = { torso: 'pelvis', head: 'torso', upperArm: 'torso', forearm: 'upperArm', thigh: 'pelvis', shin: 'thigh' }, world = new Map<string, THREE.Matrix4>();
  AVATAR_PARTS.forEach((p, i) => {
    const side = /[LR]$/.test(p.name) && p.kind !== 'head' ? p.name.slice(-1) : '', base = side ? p.name.slice(0, -1) : p.name, parent = up[base], from = parent ? world.get(parent + (world.has(parent) ? '' : side)) ?? new THREE.Matrix4() : new THREE.Matrix4(), j = new THREE.Vector3(...p.a), bend = base === 'pelvis' ? 0 : base === 'shin' ? -a : base === 'forearm' ? -a : base === 'head' ? a * 0.4 : a * 0.5 * (side === 'R' ? -1 : 1);
    const m = from.clone().multiply(new THREE.Matrix4().makeTranslation(j)).multiply(new THREE.Matrix4().makeRotationX(bend)).multiply(new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)); world.set(p.name, m); bones[i].matrixAutoUpdate = bones[i].matrixWorldAutoUpdate = false; bones[i].matrixWorld.copy(m);
  });
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4()); mesh.frustumCulled = false; group.clear(); group.add(mesh);
}
function shoot(c: { deg: number; up: number; far: number; aim: [number, number, number]; fov: number }, w: number, h: number, back: number | null = 0x8f969e, type = 'image/jpeg'): string {
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = c.fov; const a = (c.deg * Math.PI) / 180, aim = new THREE.Vector3(...c.aim);
  camera.position.set(Math.sin(a) * c.far, c.up, Math.cos(a) * c.far).add(aim); camera.lookAt(aim); camera.updateProjectionMatrix(); sun.position.set(1.6, 2.4, 3).applyAxisAngle(new THREE.Vector3(0, 1, 0), a * 0.8);
  scene.background = back === null ? null : new THREE.Color(back); renderer.render(scene, camera); return renderer.domElement.toDataURL(type, 0.92);
}
(window as unknown as { studio: object }).studio = { show, shoot, bent, turn };
