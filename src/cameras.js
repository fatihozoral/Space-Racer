import * as THREE from 'three/webgpu';
import { CubicBezier } from './bezier.js';

// Chase camera: its position and the point it looks at each follow a cubic Bézier segment,
// rebuilt every SEGMENT_T seconds so that it starts with the current velocity (C¹, no jerk)
// and arrives where the target will be, with the target's velocity.
export class ChaseCamera {
  constructor(camera, player) {
    this.camera = camera;
    this.player = player;
    this.OFFSET = new THREE.Vector3(0, 3, 10);    // behind and above the ship
    this.LOOK_AHEAD = new THREE.Vector3(0, 0, -15);
    this.SEGMENT_T = 0.3;

    const z = new THREE.Vector3();
    this.pos = { curve: new CubicBezier(z, z, z, z), t: 1, velocity: new THREE.Vector3() };
    this.look = { curve: new CubicBezier(z, z, z, z), t: 1, velocity: new THREE.Vector3() };
    this.lookPoint = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._zero = new THREE.Vector3();
  }

  rebuild(cs, current, currentVelocity, target, targetVelocity) {
    const T = this.SEGMENT_T, k = cs.curve;
    // P0 = current
    // P1 = P0 + currentVelocity · T/3      (C¹: the curve starts with the camera's current velocity)
    // P3 = target + targetVelocity · T     (where the target will be T seconds from now)
    // P2 = P3 − targetVelocity · T/3       (arrives with the target's velocity)
    k.p0.copy(current);
    k.p1.copy(k.p0).addScaledVector(currentVelocity, T / 3);
    k.p3.copy(target).addScaledVector(targetVelocity, T);
    k.p2.copy(k.p3).addScaledVector(targetVelocity, -T / 3);
  }

  update(dt) {
    if (dt === 0) return;                       // game stopped: camera stays
    const T = this.SEGMENT_T, p = this.player.position, v = this.player.velocity;
    this.pos.t += dt / T;
    this.look.t += dt / T;
    if (this.pos.t >= 1) {
      // new segments from what is on screen now (position and velocity) to the moving targets
      this.rebuild(this.pos, this.camera.position, this.pos.velocity, this._target.copy(p).add(this.OFFSET), v);
      this.rebuild(this.look, this.lookPoint, this.look.velocity, this._target.copy(p).add(this.LOOK_AHEAD), v);
      this.pos.t = this.look.t = 0 + dt / T;    // the new segment starts at t = 0; this frame already moves along it
    }
    // position on the curve; velocity = dB/dt · (dt/ds) = B'(t) / T, kept for the next rebuild
    this.pos.curve.point(this.pos.t, this.camera.position);
    this.pos.curve.tangent(this.pos.t, this.pos.velocity).divideScalar(T);
    this.look.curve.point(this.look.t, this.lookPoint);
    this.look.curve.tangent(this.look.t, this.look.velocity).divideScalar(T);
    this.camera.lookAt(this.lookPoint);
  }

  // straight to the target, at rest (game start, restart); the next update builds real segments
  snap() {
    const p = this.player.position;
    this.camera.position.copy(p).add(this.OFFSET);
    this.lookPoint.copy(p).add(this.LOOK_AHEAD);
    this.pos.velocity.set(0, 0, 0);
    this.look.velocity.set(0, 0, 0);
    this.rebuild(this.pos, this.camera.position, this._zero, this.camera.position, this._zero);
    this.rebuild(this.look, this.lookPoint, this._zero, this.lookPoint, this._zero);
    this.pos.t = this.look.t = 1;               // ≥ 1: rebuild on the first update
    this.camera.lookAt(this.lookPoint);
  }
}
