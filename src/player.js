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
    this.BOUNDS = 120;
  }

  update(dt, keys) {
    // forward speed: W faster, S slower; never stops
    if (keys.has('KeyW')) this.speed += 25 * dt;
    if (keys.has('KeyS')) this.speed -= 25 * dt;
    this.speed = THREE.MathUtils.clamp(this.speed, this.MIN_SPEED, this.MAX_SPEED);

    // steering: arrows move the ship sideways (x) and up/down (y)
    const steerX = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const steerY = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);

    this.velocity.set(steerX * this.STEER_SPEED, steerY * this.STEER_SPEED, -this.speed);
    this.position.addScaledVector(this.velocity, dt);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -this.BOUNDS, this.BOUNDS);
    this.position.y = THREE.MathUtils.clamp(this.position.y, -this.BOUNDS, this.BOUNDS);

    // banking (looks only): ease towards the target, k = 1 − e^(−6·dt) is frame-rate independent
    const k = 1 - Math.exp(-6 * dt);
    const rot = this.ship.root.rotation;
    rot.z += (-steerX * 0.5 - rot.z) * k;       // right → right wing down
    rot.x += (steerY * 0.25 - rot.x) * k;       // up → nose up
  }

  reset() {
    this.position.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.speed = 60;
    this.ship.root.rotation.set(0, 0, 0);
  }
}
