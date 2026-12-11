import * as THREE from 'three/webgpu';

export class Player {
  constructor(ship) {
    this.ship = ship;
    this.position = ship.root.position;         // the same object: moving the player moves the ship
    this.velocity = new THREE.Vector3();
    this.speed = 60;
    this.MIN_SPEED = 35;
    this.MAX_SPEED = 90;
    this.STEER_SPEED = 30;
    this.BOUNDS = 70;
    this.lateralX = 0;                          // sideways speeds, eased towards the target
    this.lateralY = 0;
  }

  update(dt, keys) {
    // forward speed: W faster, S slower; never stops
    if (keys.has('KeyW')) this.speed += 25 * dt;
    if (keys.has('KeyS')) this.speed -= 25 * dt;
    this.speed = THREE.MathUtils.clamp(this.speed, this.MIN_SPEED, this.MAX_SPEED);

    // steering: arrows move the ship sideways (x) and up/down (y)
    const steerX = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const steerY = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);

    // ease the sideways speed: an instant 0 ↔ 30 jump makes the chase camera overshoot
    const e = 1 - Math.exp(-4 * dt);
    this.lateralX += (steerX * this.STEER_SPEED - this.lateralX) * e;
    this.lateralY += (steerY * this.STEER_SPEED - this.lateralY) * e;
    this.velocity.set(this.lateralX, this.lateralY, -this.speed);
    this.position.addScaledVector(this.velocity, dt);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -this.BOUNDS, this.BOUNDS);
    this.position.y = THREE.MathUtils.clamp(this.position.y, -this.BOUNDS, this.BOUNDS);

    // looks only, driven by the sideways SPEED (already smooth), not by the keys
    const k = 1 - Math.exp(-4 * dt);            // frame-rate independent easing
    const rot = this.ship.root.rotation;
    rot.z += (-this.lateralX / this.STEER_SPEED * 0.35 - rot.z) * k;   // bank: right → right wing down
    rot.y = -this.lateralX / this.STEER_SPEED * 0.2;                   // nose turns a little into the turn
    rot.x = this.lateralY / this.STEER_SPEED * 0.2;                    // up → nose up
  }

  reset() {
    this.position.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.lateralX = this.lateralY = 0;
    this.speed = 60;
    this.ship.root.rotation.set(0, 0, 0);
  }
}
