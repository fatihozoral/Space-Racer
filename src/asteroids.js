import * as THREE from 'three/webgpu';
import { rng, makeAsteroidTextures } from './textures.js';

const SEED = 1405;

// 3D value noise; evaluated on a direction, so the bumps are continuous all around the sphere.
function noise3(seed) {
  const R = rng(seed), H = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) H[i] = R();
  const hash = (x, y, z) => H[((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 4095];
  const smooth = t => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const fx = smooth(x - X), fy = smooth(y - Y), fz = smooth(z - Z);
    const z0 = lerp(lerp(hash(X, Y, Z), hash(X + 1, Y, Z), fx), lerp(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), fx), fy);
    const z1 = lerp(lerp(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), fx), lerp(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), fx), fy);
    return lerp(z0, z1, fz);
  };
}

// grey, brown, reddish, bluish grey (sRGB)
const TONES = [[0.62, 0.60, 0.58], [0.60, 0.48, 0.36], [0.66, 0.44, 0.36], [0.50, 0.55, 0.62]];

export class AsteroidField {
  constructor(scene, count = 110) {
    this.count = count;

    // shared geometry: a unit sphere, each vertex pushed in or out along its direction by up to ±25 %
    const geo = new THREE.SphereGeometry(1, 48, 24);
    const pos = geo.attributes.position, v = new THREE.Vector3(), noise = noise3(SEED + 1);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      let f = 0, amp = 0.5, sum = 0, freq = 1.5;
      for (let o = 0; o < 4; o++) { f += amp * noise(v.x * freq + 7, v.y * freq, v.z * freq); sum += amp; amp *= 0.5; freq *= 2.1; }
      const r = 1 + 0.25 * Math.max(-1, Math.min(1, (f / sum - 0.5) * 3));
      pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
    }
    geo.computeVertexNormals();

    const tex = makeAsteroidTextures();
    tex.map.repeat.set(2, 1);
    tex.normal.repeat.set(2, 1);
    this.normalMap = tex.normal;
    this.material = new THREE.MeshStandardNodeMaterial({
      map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.95, metalness: 0 });

    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.positions = [], this.scales = [], this.quaternions = [], this.spinAxes = [], this.velocities = [];
    for (let i = 0; i < count; i++) {
      this.positions.push(new THREE.Vector3()); this.scales.push(new THREE.Vector3());
      this.quaternions.push(new THREE.Quaternion()); this.spinAxes.push(new THREE.Vector3());
      this.velocities.push(new THREE.Vector3());
    }
    this.spinSpeeds = new Float32Array(count);
    this.radii = new Float32Array(count);
    this.alive = new Array(count);
    this.baseColors = [];                       // start colours, for the danger tint
    for (let i = 0; i < count; i++) this.baseColors.push(new THREE.Color());
    this.dangerColor = new THREE.Color().setRGB(1.0, 0.25, 0.2, THREE.SRGBColorSpace);
    this._c = new THREE.Color();

    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._zero = new THREE.Vector3();
    this.reset();
  }

  // every asteroid back to its start (same seed → same field)
  reset() {
    const R = rng(SEED), color = new THREE.Color();
    const unit = out => {                       // random unit vector, uniform on the sphere
      const y = R() * 2 - 1, a = R() * 2 * Math.PI, s = Math.sqrt(1 - y * y);
      return out.set(s * Math.cos(a), y, s * Math.sin(a));
    };
    for (let i = 0; i < this.count; i++) {
      // x, y uniform in −80…80; z evenly spaced along the route, ±15 jitter (no clusters, no big gaps)
      this.positions[i].set((R() * 2 - 1) * 80, (R() * 2 - 1) * 80,
                            -300 - i * (4900 / this.count) + (R() * 2 - 1) * 15);

      const base = 3 + R() * 11;
      this.scales[i].set(base * (0.7 + 0.6 * R()), base * (0.7 + 0.6 * R()), base * (0.7 + 0.6 * R()));

      // uniform random rotation (Shoemake)
      const u1 = R(), u2 = R() * 2 * Math.PI, u3 = R() * 2 * Math.PI;
      const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
      this.quaternions[i].set(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3));

      unit(this.spinAxes[i]);
      this.spinSpeeds[i] = 0.2 + R();
      if (R() < 0.4) unit(this.velocities[i]).multiplyScalar(2 + 6 * R());
      else this.velocities[i].set(0, 0, 0);

      const sc = this.scales[i];
      this.radii[i] = Math.max(sc.x, sc.y, sc.z) * 1.25;   // the bumps reach 1.25 × the unit sphere
      this.alive[i] = true;

      // per-instance colour (instanceColor): a mix of two tones, brightness 0.6–1.0
      const t1 = TONES[Math.floor(R() * TONES.length)], t2 = TONES[Math.floor(R() * TONES.length)];
      const t = R(), k = 0.6 + 0.4 * R();
      color.setRGB((t1[0] + (t2[0] - t1[0]) * t) * k, (t1[1] + (t2[1] - t1[1]) * t) * k,
                   (t1[2] + (t2[2] - t1[2]) * t) * k, THREE.SRGBColorSpace);
      this.baseColors[i].copy(color);
      this.mesh.setColorAt(i, color);
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.update(0);
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) {                     // dead: scale 0, nothing drawn
        this._m.compose(this.positions[i], this.quaternions[i], this._zero);
      } else {
        this.positions[i].addScaledVector(this.velocities[i], dt);
        this._q.setFromAxisAngle(this.spinAxes[i], this.spinSpeeds[i] * dt);
        this.quaternions[i].premultiply(this._q);
        this._m.compose(this.positions[i], this.quaternions[i], this.scales[i]);
      }
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // red tint for asteroids in the ship's path: 0–250 ahead and overlapping in x-y
  updateDanger(shipPos, shipRadius) {
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const p = this.positions[i], ahead = shipPos.z - p.z;
      const inPath = ahead > 0 && ahead <= 250 &&
        Math.hypot(p.x - shipPos.x, p.y - shipPos.y) < this.radii[i] + shipRadius;
      this.mesh.setColorAt(i, inPath ? this._c.lerpColors(this.baseColors[i], this.dangerColor, 0.6) : this.baseColors[i]);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  destroy(i) {
    this.alive[i] = false;
  }
}
