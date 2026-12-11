import * as THREE from 'three';

const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ec4e6);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 600);
camera.position.set(0, 3, -8);
camera.lookAt(0, 0, 10);

scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a4030, 1.2));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 400), new THREE.MeshLambertMaterial({ color: 0x3a3d42 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => renderer.render(scene, camera));
