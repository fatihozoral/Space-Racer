import * as THREE from 'three/webgpu';
import { color, uniform, uv, vec2, texture } from 'three/tsl';
import { makeHullTextures, makeWingTexture, makeEngineTextures, makeFlameAlpha } from './textures.js';

// The ship looks along −z. Hull length 5, wing span ≈ 5.
export function makeShip() {
  const root = new THREE.Group();
  root.name = 'ship';

  // ── hull: a lathe profile around y, tail at y = −2.5, pointed nose at y = +2.5 ──
  const points = [new THREE.Vector2(0, -2.5)];  // closes the tail
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = i / N;                            // 0 tail → 1 nose
    let r = 0.7;
    if (t < 0.15) r = 0.6 + 0.1 * t / 0.15;     // slight taper at the tail
    else if (t > 0.4) r = 0.7 * Math.sqrt(1 - ((t - 0.4) / 0.6) ** 2);   // rounded, pointed nose
    points.push(new THREE.Vector2(r, -2.5 + 5 * t));
  }
  const hullTex = makeHullTextures();
  const hull = new THREE.Mesh(
    new THREE.LatheGeometry(points, 48),
    new THREE.MeshStandardNodeMaterial({
      map: hullTex.map, emissiveMap: hullTex.emissive, emissive: 0xffffff, emissiveIntensity: 3,
      metalness: 0.7, roughness: 0.2, envMapIntensity: 2 })   // blurred but visible reflections
  );
  hull.name = 'hull';
  hull.rotation.x = -Math.PI / 2;               // lathe +y (nose) → −z; lathe +z → up
  root.add(hull);
  // children of the hull use its frame: x = right, y = forward (nose), z = up

  // ── cockpit: a half sphere on top, near the nose, stretched along the hull ──
  const cockpit = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 32, 16, 0, 2 * Math.PI, 0, Math.PI / 2),
    new THREE.MeshStandardNodeMaterial({ color: 0xbcd4ec, metalness: 1, roughness: 0.05, envMapIntensity: 2 })   // sharp mirror-like glass
    // on a metal the reflection = environment × colour (F0): a dark colour would kill the reflection
  );
  cockpit.name = 'cockpit';
  cockpit.position.set(0, 0.9, 0.45);
  cockpit.rotation.x = Math.PI / 2;             // dome's +y → hull's up (+z)
  cockpit.scale.z = 1.8;                        // dome's z lies along the hull after the rotation
  hull.add(cockpit);

  // ── wings → engines → flames ──
  const wingMat = new THREE.MeshStandardNodeMaterial({ map: makeWingTexture(), metalness: 0.5, roughness: 0.5 });
  const engineTex = makeEngineTextures();
  const engineMat = new THREE.MeshStandardNodeMaterial({
    map: engineTex.map, emissiveMap: engineTex.emissive, emissive: 0xffffff, emissiveIntensity: 3,
    metalness: 1, roughness: 0.08, envMapIntensity: 2 });   // chrome
  // on a metal the reflection = environment × colour, so the engine map is light
  const engineGeo = new THREE.CylinderGeometry(0.26, 0.32, 1.3, 32);   // axis y, front at +y
  // cone with its base at the origin and its tip at +z, so scale.z stretches it from the engine
  const flameGeo = new THREE.ConeGeometry(0.22, 1.6, 24, 1, true).translate(0, 0.8, 0).rotateX(Math.PI / 2);
  const flameAlpha = makeFlameAlpha();

  const wingGeo = side => {
    const g = new THREE.BoxGeometry(1.8, 1.1, 0.08).translate(side * 0.9, 0, 0);   // pivot at the wing root
    if (side < 0) {                             // mirror u so the hazard stripes stay on the outer edge
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    return g;
  };

  const wings = [], engines = [], flames = [];
  for (const [side, s] of [[-1, 'L'], [1, 'R']]) {
    const wing = new THREE.Mesh(wingGeo(side), wingMat);
    wing.name = 'wing' + s;
    wing.position.set(side * 0.5, -0.6, -0.42);
    wing.rotation.z = -side * 0.3;              // swept back
    hull.add(wing);

    const engine = new THREE.Mesh(engineGeo, engineMat);
    engine.name = 'engine' + s;
    engine.position.set(side * 1.8, 0, 0);      // at the wing tip
    engine.rotation.z = side * 0.3;             // undo the sweep: axis along the ship
    wing.add(engine);

    const flame = new THREE.Mesh(flameGeo, new THREE.MeshBasicNodeMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.material.colorNode = color(0xffa040).mul(2.5);   // HDR orange-yellow, blooms
    // CylinderGeometry gives uv.y = 1 − row; row 0 is the top (+y), which in a cone is the tip,
    // so uv.y = 0 at the base and 1 at the tip (translate / rotateX do not change uvs)
    const along = uv().y;                       // 0 at the base, 1 at the tip
    const flicker = uniform(1);
    // flameAlpha: white at v = 0 (base), black at v = 1 (tip): the same direction as along
    flame.material.opacityNode = texture(flameAlpha, vec2(0.5, along)).r.mul(flicker);
    flame.userData.flicker = flicker;
    flame.name = 'flame' + s;
    flame.position.set(0, -0.65, 0);            // engine's rear end
    flame.rotation.x = Math.PI / 2;             // flame's +z → engine's −y (backwards)
    engine.add(flame);

    wings.push(wing); engines.push(engine); flames.push(flame);
  }

  function update(time) {
    flames.forEach((f, i) => {
      const t = time + i * 0.7;                 // the two flames slightly out of phase
      f.scale.z = 1 + 0.25 * Math.sin(31 * t) + 0.12 * Math.sin(17 * t + 1);
      f.userData.flicker.value = 0.85 + 0.15 * Math.sin(23 * t + 2);
    });
  }

  // reflections: a cube map texture on the lit materials, or null for none
  function setEnvMap(texture) {
    for (const m of [hull.material, wingMat, engineMat, cockpit.material]) {
      m.envMap = texture;
      m.needsUpdate = true;
    }
  }

  return { root, hull, wings, engines, flames, update, setEnvMap };
}
