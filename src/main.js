import * as THREE from 'three/webgpu';
import { positionGeometry } from 'three/tsl';
import { sphUV, wrapped } from './tsl.js';
import { makeSkyTexture, makePlanetTexture } from './textures.js';

// ── renderer, scene, camera ──
const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();                          // WebGPU device (or WebGL2 fallback)
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 20000);

const resize = () => {
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

// ── lights: sun from direction (1, 0.4, 0.3) + faint ambient ──
const sun = new THREE.DirectionalLight(0xfff1dc, 3);
sun.position.set(1, 0.4, 0.3).normalize().multiplyScalar(100);
scene.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.08));

// ── sky: a big sphere seen from inside, following the camera ──
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(15000, 64, 32),
  new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false })
);
sky.material.colorNode = wrapped(makeSkyTexture(), sphUV(positionGeometry.normalize()));
sky.frustumCulled = false;
sky.renderOrder = -1;                           // drawn first, behind everything
scene.add(sky);

// ── planet: object-space direction → (u, v), so the texture turns with the planet ──
const planet = new THREE.Mesh(
  new THREE.SphereGeometry(400, 128, 64),
  new THREE.MeshStandardNodeMaterial({ roughness: 0.9 })
);
planet.material.colorNode = wrapped(makePlanetTexture(), sphUV(positionGeometry.normalize()));
planet.position.set(0, 0, -6000);
scene.add(planet);

camera.position.set(0, 0, 0);
camera.lookAt(planet.position);

// TEMP: remove in B2
const keys = new Set();
addEventListener('keydown', e => keys.add(e.code));
addEventListener('keyup', e => keys.delete(e.code));
const toPlanet = new THREE.Vector3();

// ── HUD ──
const hud = document.getElementById('hud');
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback';
let frames = 0, fpsTime = 0, fps = 0;

// ── game clock ──
let paused = false;
let last = performance.now();

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);   // real dt, capped at 0.1 s
  last = now;
  const gameDt = paused ? 0 : dt;

  // game updates use gameDt
  planet.rotation.y += 0.02 * gameDt;

  // TEMP: remove in B2 — hold T to fly towards the planet at 300 units/s
  if (keys.has('KeyT')) {
    toPlanet.subVectors(planet.position, camera.position);
    const step = Math.min(300 * gameDt, toPlanet.length() - 420);   // stop just above the surface
    if (step > 0) camera.position.addScaledVector(toPlanet.normalize(), step);
  }

  sky.position.copy(camera.position);

  // FPS over ~0.5 s windows
  frames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = frames / fpsTime; frames = 0; fpsTime = 0; }
  hud.textContent = `FPS ${fps.toFixed(0)}\n${backend}`;

  renderer.render(scene, camera);
});
