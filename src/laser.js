import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { segmentSphere } from './collision.js';

const MAX_BOLTS = 40;

export class Laser {
  constructor(scene) {
    this.COOLDOWN = 0.18;
    this.BOLT_SPEED = 600;
    this.LIFE = 2;
    this.cooldown = 0;

    const geo = new THREE.CylinderGeometry(0.12, 0.12, 4, 8).rotateX(Math.PI / 2);   // axis along z
    const mat = new THREE.MeshBasicNodeMaterial({
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    mat.colorNode = vec3(0.4, 3, 3);              // HDR cyan, above the bloom threshold
    this.bolts = [];
    for (let i = 0; i < MAX_BOLTS; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.bolts.push({ mesh, velocity: new THREE.Vector3(), age: 0, active: false });
    }
    this._prev = new THREE.Vector3();
    this._hit = new THREE.Vector3();
  }

  tryFire(origin, shipVelocity) {
    if (this.cooldown > 0) return false;
    const b = this.bolts.find(b => !b.active);
    if (!b) return false;
    b.active = true; b.age = 0;
    b.mesh.visible = true;
    b.mesh.position.copy(origin);
    b.velocity.set(0, 0, -this.BOLT_SPEED).add(shipVelocity);
    this.cooldown = this.COOLDOWN;
    return true;
  }

  reset() {
    for (const b of this.bolts) { b.active = false; b.mesh.visible = false; }
    this.cooldown = 0;
  }

  update(dt, asteroids, onHit) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (const b of this.bolts) {
      if (!b.active) continue;
      const pos = b.mesh.position, prev = this._prev.copy(pos);
      pos.addScaledVector(b.velocity, dt);
      b.age += dt;

      // swept test: the segment travelled this frame against every live asteroid; keep the nearest hit
      let best = -1, bestT = Infinity;
      for (let i = 0; i < asteroids.count; i++) {
        if (!asteroids.alive[i]) continue;
        const t = segmentSphere(prev, pos, asteroids.positions[i], asteroids.radii[i]);
        if (t >= 0 && t < bestT) { bestT = t; best = i; }
      }
      if (best >= 0) {
        this._hit.subVectors(pos, prev).multiplyScalar(bestT).add(prev);
        asteroids.destroy(best);
        b.active = false; b.mesh.visible = false;
        onHit(best, this._hit);
      } else if (b.age >= this.LIFE) {
        b.active = false; b.mesh.visible = false;
      }
    }
  }
}
