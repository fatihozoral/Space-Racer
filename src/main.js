import * as THREE from 'three/webgpu';

// ── renderer, scene, camera ──
const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();                          // WebGPU device (or WebGL2 fallback)
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 20000);
camera.position.set(0, 2, 8);
camera.lookAt(0, 0, 0);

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

// ── test sphere ──
const sphere = new THREE.Mesh(
  new THREE.SphereGeometry(1, 64, 32),
  new THREE.MeshStandardNodeMaterial({ color: 0x888888 })
);
scene.add(sphere);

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
  sphere.rotation.y += 0.5 * gameDt;

  // FPS over ~0.5 s windows
  frames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = frames / fpsTime; frames = 0; fpsTime = 0; }
  hud.textContent = `FPS ${fps.toFixed(0)}\n${backend}`;

  renderer.render(scene, camera);
});
