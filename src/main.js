import * as THREE from 'three/webgpu';
import { positionGeometry } from 'three/tsl';
import { sphUV, wrapped } from './tsl.js';
import { makeSkyTexture, makePlanetTexture } from './textures.js';
import { makeShip } from './ship.js';
import { Player } from './player.js';
import { AsteroidField } from './asteroids.js';
import { Laser } from './laser.js';
import { Explosions } from './effects.js';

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

// ── ship ──
const ship = makeShip();
ship.root.position.set(0, 0, 0);
scene.add(ship.root);
const player = new Player(ship);

// ── asteroids ──
const asteroids = new AsteroidField(scene);

// ── laser, explosions, score ──
const laser = new Laser(scene);
const explosions = new Explosions(scene);
let score = 0;
const muzzle = new THREE.Vector3();
const hitColor = new THREE.Color();

// ── keyboard: the set of keys held down ──
const keys = new Set();
const NO_SCROLL = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);
addEventListener('keydown', e => { if (NO_SCROLL.has(e.code)) e.preventDefault(); keys.add(e.code); });
addEventListener('keyup', e => keys.delete(e.code));

// N: toggle the normal map (to show T4 in the demo)
addEventListener('keydown', e => {
  if (e.code !== 'KeyN' || e.repeat) return;
  const mat = asteroids.material;
  mat.normalMap = mat.normalMap ? null : asteroids.normalMap;
  mat.needsUpdate = true;
});

// TEMP: remove in E3 — camera on a circle around the ship (radius 10, height 3); J/L turn it
let orbitAngle = 0;                             // 0 = behind the ship (+z)

// ── HUD ──
const hud = document.getElementById('hud');
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback';
let frames = 0, fpsTime = 0, fps = 0;

// ── game clock ──
let paused = false;
let gameTime = 0;
let last = performance.now();

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);   // real dt, capped at 0.1 s
  last = now;
  const gameDt = paused ? 0 : dt;

  // game updates use gameDt
  planet.rotation.y += 0.02 * gameDt;

  gameTime += gameDt;
  ship.update(gameTime);
  player.update(gameDt, keys);
  asteroids.update(gameDt);

  if (keys.has('Space')) laser.tryFire(muzzle.copy(player.position).setZ(player.position.z - 3), player.velocity);
  laser.update(gameDt, asteroids, (i, p) => {
    score++;
    asteroids.mesh.getColorAt(i, hitColor);
    explosions.spawn(p, hitColor, asteroids.radii[i]);
  });
  explosions.update(gameDt);

  // TEMP: remove in E3 — orbit camera, real dt so it works while paused
  if (keys.has('KeyJ')) orbitAngle -= 1.5 * dt;
  if (keys.has('KeyL')) orbitAngle += 1.5 * dt;
  const p = player.position;
  camera.position.set(p.x + 10 * Math.sin(orbitAngle), p.y + 3, p.z + 10 * Math.cos(orbitAngle));
  camera.lookAt(p.x, p.y, p.z - 3);             // a little in front of the ship

  sky.position.copy(camera.position);

  // FPS over ~0.5 s windows
  frames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = frames / fpsTime; frames = 0; fpsTime = 0; }
  // TEMP: real HUD in D3
  const info = `\nspeed ${player.speed.toFixed(0)}\ndistance ${Math.round(p.distanceTo(planet.position))}\nscore ${score}`;
  hud.textContent = `FPS ${fps.toFixed(0)}\n${backend}` + info;

  renderer.render(scene, camera);
});
