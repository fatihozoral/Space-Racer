# CS405 Project 2 — Space Racer (MEHTAP 405)

GitHub repository: https://github.com/fatihozoral/cs405-project2

## How to run

In the `project2` folder:

```
python3 -m http.server 8405
```

Then open http://localhost:8405 in Chrome or Edge.

Like the Week 9 code, the game runs from a static local server (no npm). Three.js r187 is bundled in `vendor/`. The browser must support WebGPU.

## Controls

| Game | |
|---|---|
| Arrows | steer |
| W / S | speed up / slow down |
| Space | fire |
| C | camera view (chase ↔ cockpit) |
| P | pause |
| R | restart |
| Enter | start / skip the intro |

| God mode | |
|---|---|
| G | on / off |
| Mouse drag | look |
| W A S D | move |
| Q / E | down / up |
| Shift | fast |

| Demo keys | |
|---|---|
| N | normal map on / off |
| B | bloom on / off |
| M | reflections on / off |

## Technique table

| Item | In the code (file · function/class) | Where it shows in the game |
|---|---|---|
| G1 Ship & controls | `player.js` · `Player.update` (speed 35–90, lateral easing, bounds); controls on the start overlay in `main.js` | Arrows steer, W/S change speed, the ship never stops; the start screen lists the keys |
| G2 Target planet | `main.js` · planet mesh, `WIN_DISTANCE` check in the loop | Visible from the start, grows; win at 1.5 × radius. Run length 60 s (max speed) to 154 s (min speed) |
| G3 Asteroids | `asteroids.js` · `AsteroidField` (`reset`, `update`) | 110 rocks: per-axis scale, random rotation, per-instance colour, tumbling, 40 % drifting |
| G4 Laser | `laser.js` · `Laser.tryFire` / `update`; `collision.js` · `segmentSphere`; `effects.js` · `Explosions.spawn` | Space fires cyan bolts (0.18 s cooldown); hit → flash + debris, +1 point |
| G5 Collisions & lives | `main.js` loop (`spheresOverlap`, `invulnerable`, blink); `collision.js` | A hit costs a life, the asteroid explodes, the ship blinks for 2 s, red screen-edge flash |
| G6 Score | `main.js` (`score`); `hud.js` · `Hud.update`; win and game-over overlays | SCORE on the HUD; shown on the WIN and GAME OVER screens |
| G7 HUD | `hud.js` · `Hud` | LIVES ♥, SCORE, DISTANCE, SPEED, always top-left |
| G8 Game states | `main.js` · `state`, keydown handler, `restart()` | start → intro → playing ↔ paused (P), god (G), game over, win; R restarts without reloading |
| T1 UV textures & colour spaces | `textures.js` · `toTexture` (sRGB), `makeAsteroidTextures` (normal map = `NoColorSpace`), `makeFlameAlpha` (`NoColorSpace`); `ship.js` lathe / box / cylinder UVs | Ship panels, "MEHTAP 405", wing hazard stripes; asteroid rock |
| T2 Planet spherical mapping | `tsl.js` · `sphUV`, `wrapped` (seam fix with `.grad`); `main.js` planet `colorNode` on `positionGeometry` | The planet texture turns with the planet, no seam line |
| T3 Sky | `textures.js` · `makeSkyTexture`; `main.js` sky sphere | Stars and nebula all around |
| T4 Normal map | `textures.js` · `makeAsteroidTextures` (height field → normal map); `asteroids.js` material | Craters on the asteroids; N toggles it |
| T5 Mipmaps | `textures.js` · `toTexture` (`LinearMipmapLinearFilter`, anisotropy 8); `wrapped` picks the level from `dFdx` / `dFdy` | Distant asteroids and the planet without shimmering |
| T6 Non-colour texture | `ship.js` · emissive maps (hull, engines); flame `opacityNode` from `makeFlameAlpha` | Cyan windows, nav lights, engine rims; flames fade towards the tip |
| S1 Scene graph | `ship.js` · `makeShip`: ship → hull → wing → engine → flame (4 levels); `update` animates the flames | Flickering flames; banking |
| S2 Bézier cameras | `bezier.js` · `bezierPoint`, `bezierTangent`, `CubicBezier`, `BezierPath`; `cameras.js` · `IntroCamera`, `ChaseCamera`, `ViewSwitcher` | (a) 6 s C¹ fly-in after Enter (joint error logged to the console); (b) chase camera; (c) C → cockpit, animated transition |
| S3 Light & PBR | `main.js` · `SUN_DIR`, `DirectionalLight`; `MeshStandardNodeMaterial` throughout | Lit ship and rocks; the planet shows a day/night boundary |
| S4 God mode | `cameras.js` · `FreeCamera`; `main.js` `'god'` / `'godReturn'` states, pointer drag | G freezes the game; drag, WASD, Q/E, Shift; G flies back along a Bézier curve |
| 3.3 Instancing | `asteroids.js` (`InstancedMesh` + `instanceColor`); `effects.js` (debris `InstancedMesh`) | One draw call for the whole field; red danger tint per instance |
| 3.3 Multi-pass post-processing | `post.js` · `PostFX` (scene pass → bloom → final pass with hit flash) | Glow on lasers, engines and the sun; red edge flash on a hit; B toggles bloom |
| 3.3 Environment mapping | `main.js` · `CubeRenderTarget` + `CubeCamera` (6 passes, ship hidden); `ship.js` · `setEnvMap` | Sky and sun reflected in the cockpit, the hull and the chrome engines; M toggles it |
| 3.3 Particle effects | `effects.js` · `Explosions` (12-slot pool, 24 tumbling pieces each) | Debris on every destroyed asteroid |
| TSL effects | `tsl.js` (`sphUV`, `wrapped`); `main.js` sun in the sky; `ship.js` flame `opacityNode`; `post.js` | Planet, sun in the sky, flame fade, post effects |
| Scale & depth | `main.js` · camera near 0.5 / far 20000; sky radius 15000, `depthWrite: false`, `renderOrder -1`, sky position copies the camera each frame | Planet at 6000 inside the frustum; the sky always surrounds the scene |

## Assets, sources and licences

- Three.js r187 and the BloomNode add-on: MIT licence.
- All textures (sky, planet, ship, asteroids, normal map, flame) are generated in code. No external images, models or fonts are used.

## Reused code

| Source | What was reused |
|---|---|
| Week 9 race game | Import map, renderer setup, `sphUV` and `wrapped`, `rng` and `noise3`, free camera, bloom pipeline, `CubeCamera` usage |
| Lab 7 | `updateCube` |
| Week 6 `w6a.js` | de Casteljau evaluation and the derivative |
| Week 7 `w7b.js` | Normal map generation method (`bakeNormalMap`) |

## AI use

Tool: Claude (Claude Code). Used for planning, explanations, debugging and measurement simulations.
