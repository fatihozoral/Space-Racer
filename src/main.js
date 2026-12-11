import * as THREE from 'three/webgpu';
import { positionGeometry, uniform, vec3, dot, max, smoothstep, pow } from 'three/tsl';
import { sphUV, wrapped } from './tsl.js';
import { makeSkyTexture, makePlanetTexture } from './textures.js';
import { makeShip } from './ship.js';
import { Player } from './player.js';
import { AsteroidField } from './asteroids.js';
import { Laser } from './laser.js';
import { Explosions } from './effects.js';
import { Hud } from './hud.js';
import { spheresOverlap } from './collision.js';
import { ChaseCamera, IntroCamera, ViewSwitcher, FreeCamera } from './cameras.js';
import { PostFX } from './post.js';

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

// ── lights: sun from SUN_DIR + faint ambient ──
// the sun is ahead, right and above the ship, so the chase camera (looking from behind) sees it reflected
// in the cockpit and on the hull
const SUN_DIR = new THREE.Vector3(0.8, 0.5, -0.45).normalize();
const sun = new THREE.DirectionalLight(0xfff1dc, 3);
sun.position.copy(SUN_DIR).multiplyScalar(100);
scene.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.08));

// ── sky: a big sphere seen from inside, following the camera ──
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(15000, 64, 32),
  new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false })
);
// the sun drawn into the sky in TSL: visible in the sky, and since the sky goes into the cube map,
// it is also reflected on the ship
const skyDir = positionGeometry.normalize();
const c = max(dot(skyDir, uniform(SUN_DIR)), 0);                     // cos of the angle to the sun
const disk = smoothstep(0.9995, 0.9998, c).mul(25);                 // sharp disc, HDR
const halo = pow(c, 200).mul(1.5).add(pow(c, 64).mul(0.25));
sky.material.colorNode = wrapped(makeSkyTexture(), sphUV(skyDir)).rgb
  .add(disk.add(halo).mul(vec3(1.0, 0.9, 0.75)));                   // warm white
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

// ── reflections: a dynamic cube map rendered from the ship's position ──
const cubeRT = new THREE.CubeRenderTarget(256);
const cubeCam = new THREE.CubeCamera(1, 20000, cubeRT);   // six 90° cameras, one per cube face
scene.add(cubeCam);
ship.setEnvMap(cubeRT.texture);
let reflections = true;

// ── post-processing: bloom and the red hit flash ──
const post = new PostFX(renderer, scene, camera);

// ── asteroids ──
const asteroids = new AsteroidField(scene);

// ── laser, explosions, score ──
const laser = new Laser(scene);
const explosions = new Explosions(scene);
const muzzle = new THREE.Vector3();
const aim = new THREE.Vector3();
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

// B: bloom on/off · M: reflections on/off (demo)
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'KeyB') post.toggleBloom();
  else if (e.code === 'KeyM') {
    reflections = !reflections;
    ship.setEnvMap(reflections ? cubeRT.texture : null);
  }
});

// ── chase camera (Bézier segments) ──
const chase = new ChaseCamera(camera, player);
chase.snap();
const intro = new IntroCamera(camera, player, chase);
const views = new ViewSwitcher(camera, player, chase);
const free = new FreeCamera();

// intro over (finished or skipped): chase camera behind the ship, already moving with it
function endIntro() {
  chase.snapMoving();
  state = 'playing';
}

// ── HUD ──
const hud = new Hud();
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 fallback';
let frames = 0, fpsTime = 0, fps = 0;

// ── game state: 'start' | 'intro' | 'playing' | 'paused' | 'gameover' | 'win' | 'god' | 'godReturn' ──
const SHIP_RADIUS = 2.2;
const WIN_DISTANCE = 1.5 * 400;                 // reaching this close to the planet's centre wins
let state = 'start';
let score = 0, lives = 3, invulnerable = 0;
let gameTime = 0;                               // time spent in 'playing'
let last = performance.now();

hud.show('MEHTAP 405 — SPACE RACER', [
  'Reach the planet. Shoot asteroids for points. 3 lives.',
  'Red asteroids are on your path.',
  'Arrows: steer   W / S: speed   Space: fire',
  'C: camera view   G: god mode   P: pause   R: restart',
  'Demo: N normal map · B bloom · M reflections',
  'Press Enter to start',
]);

function restart() {
  player.reset(); asteroids.reset(); laser.reset(); explosions.reset();
  score = 0; lives = 3; invulnerable = 0; gameTime = 0;
  post.hitFlash.value = 0;                      // no red flash left over from the last run
  ship.root.visible = true;
  views.reset();
  hud.hide();
  hud.hideBanner();
  state = 'playing';
}

addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'Enter' && state === 'start') { state = 'intro'; intro.start(); hud.hide(); }
  else if (e.code === 'Enter' && state === 'intro') endIntro();   // skip the intro
  else if (e.code === 'KeyP' && state === 'playing') { state = 'paused'; hud.show('PAUSED', ['Press P to resume']); }
  else if (e.code === 'KeyP' && state === 'paused') { state = 'playing'; hud.hide(); }
  else if (e.code === 'KeyR' && state !== 'start') restart();
  else if (e.code === 'KeyC' && state === 'playing') views.toggle();
  else if (e.code === 'KeyG' && state === 'playing') {
    free.start(camera);
    state = 'god';
    hud.showBanner('GOD MODE — drag: look · W A S D: move · Q / E: down / up · Shift: fast · G: back to game');
  }
  else if (e.code === 'KeyG' && state === 'god') { free.startReturn(); state = 'godReturn'; }
});

// god mode: drag on the canvas to look around
let dragging = false, lastX = 0, lastY = 0;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => {
  if (state !== 'god') return;
  dragging = true; lastX = e.clientX; lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!dragging || state !== 'god') return;
  free.turn(e.clientX - lastX, e.clientY - lastY);
  lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener('pointerup', () => { dragging = false; });

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);   // real dt, capped at 0.1 s
  last = now;
  const gameDt = state === 'playing' ? dt : 0;

  // game updates use gameDt
  planet.rotation.y += 0.02 * gameDt;

  gameTime += gameDt;
  ship.update(gameTime);
  player.update(gameDt, keys);
  asteroids.update(gameDt);

  if (state === 'playing' && keys.has('Space')) laser.tryFire(muzzle.copy(player.position).setZ(player.position.z - 3), player.velocity);
  laser.update(gameDt, asteroids, (i, p) => {
    score++;
    asteroids.mesh.getColorAt(i, hitColor);
    explosions.spawn(p, hitColor, asteroids.radii[i]);
  });

  // ship vs asteroids: bounding spheres; a hit costs a life (no points), then 2 s of invulnerability
  if (state === 'playing' && invulnerable <= 0) {
    for (let i = 0; i < asteroids.count; i++) {
      if (!asteroids.alive[i] || !spheresOverlap(player.position, SHIP_RADIUS, asteroids.positions[i], asteroids.radii[i])) continue;
      lives -= 1;
      asteroids.destroy(i);
      asteroids.mesh.getColorAt(i, hitColor);
      explosions.spawn(asteroids.positions[i], hitColor, asteroids.radii[i]);
      invulnerable = 2.0;
      post.flash();
      break;
    }
  }
  explosions.update(gameDt);
  if (state === 'playing') asteroids.updateDanger(player.position, SHIP_RADIUS);

  // blink while invulnerable
  if (invulnerable > 0) {
    invulnerable = Math.max(0, invulnerable - gameDt);
    ship.root.visible = invulnerable > 0 ? Math.floor(invulnerable * 10) % 2 === 0 : true;
  }

  const toPlanet = player.position.distanceTo(planet.position);
  if (state === 'playing' && lives === 0) {
    state = 'gameover';
    hud.show('GAME OVER', [`Score: ${score}`, 'Press R to restart']);
  } else if (state === 'playing' && toPlanet < WIN_DISTANCE) {
    state = 'win';
    hud.show('YOU REACHED THE PLANET', [`Score: ${score}`, `Time: ${gameTime.toFixed(1)} s`, 'Press R to restart']);
  }

  // intro: the game clock is stopped (gameDt = 0), the fly-by runs on real dt
  if (state === 'intro' && intro.update(dt)) endIntro();
  // god mode: the game clock is stopped, the free camera runs on real dt
  if (state === 'god') free.update(dt, keys);
  else if (state === 'godReturn') {
    if (free.updateReturn(dt)) { hud.hideBanner(); state = 'playing'; }
  }
  else views.update(gameDt);

  sky.position.copy(camera.position);

  // reticle: the point 80 units ahead of the ship, projected to the screen (only while playing)
  camera.updateMatrixWorld();
  aim.copy(player.position).setZ(player.position.z - 80).project(camera);   // → normalized device coordinates
  hud.setReticle((aim.x + 1) / 2 * innerWidth, (1 - aim.y) / 2 * innerHeight, state === 'playing' && aim.z < 1);

  // FPS over ~0.5 s windows
  frames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = frames / fpsTime; frames = 0; fpsTime = 0; }
  hud.update({ lives, score, distance: toPlanet - WIN_DISTANCE, speed: player.speed, fps, backend });

  // dynamic environment map: 6 render passes into the cube from the ship's position.
  // The ship is hidden: it must not see its own inside, and its materials would read the cube while it is written.
  if (reflections) {
    const shipVisible = ship.root.visible;      // keep the blink state
    ship.root.visible = false;
    cubeCam.position.copy(player.position);
    cubeCam.update(renderer, scene);
    ship.root.visible = shipVisible;
  }

  post.update(dt);
  post.render();
});
