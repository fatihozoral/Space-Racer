import * as THREE from 'three/webgpu';
import { CubicBezier, BezierPath } from './bezier.js';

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

// Intro fly-by: a C¹ BezierPath of 3 segments × 2 s around the ship's start, ending at the chase position.
const INTRO_ANCHORS = [                         // relative to the ship
  [30, 12, -45],                                // A0: ahead, right and above, facing the nose
  [22, 4, 12],                                  // A1: right side, a little behind
  [-18, 14, 22],                                // A2: behind, left and above
  null,                                         // A3: the chase camera's spot (OFFSET)
];
const INTRO_HANDLES = [
  [32, 9, -27],                                 // H0_out: sweep back along the right side
  [16, 6, 24],                                  // H1_out: swing behind the ship
  [-22, 11, 14],                                // H2_out: from the left, down towards the ship
  null,                                         // H2_in: just beside A3, so the camera slows down
];
const SEGMENT_SECONDS = 2;

export class IntroCamera {
  constructor(camera, player, chase) {
    this.camera = camera;
    this.player = player;
    this.chase = chase;
    this.u = 0;
    this.path = null;
    this.look = new THREE.Vector3();
  }

  start() {
    const p = this.player.position, off = this.chase.OFFSET;
    const anchors = INTRO_ANCHORS.map(a => a ? new THREE.Vector3(...a).add(p) : off.clone().add(p));
    const handles = INTRO_HANDLES.map(h => h ? new THREE.Vector3(...h).add(p)
                                             : off.clone().add(p).add(new THREE.Vector3(-1.5, 0.6, 0.4)));
    this.path = new BezierPath(anchors, handles);
    this.u = 0;
    console.log('intro C1 joint error: ' + this.path.checkC1());
    this.update(0);
  }

  // returns true when the intro is over
  update(dt) {
    this.u = Math.min(this.u + dt / SEGMENT_SECONDS, this.path.segmentCount);   // t += dt / duration
    this.path.point(this.u, this.camera.position);
    const p = this.player.position;
    if (this.u < 2) {
      this.look.copy(p);                        // first two segments: look at the ship
    } else {                                    // last segment: ease to the chase camera's look point
      const t = this.u - 2, s = t * t * (3 - 2 * t);
      this.look.copy(p).addScaledVector(this.chase.LOOK_AHEAD, s);
    }
    this.camera.lookAt(this.look);
    return this.u >= this.path.segmentCount;
  }
}

// Switches between the chase view and a cockpit view with a C¹ Bézier transition.
export class ViewSwitcher {
  constructor(camera, player, chase) {
    this.camera = camera;
    this.player = player;
    this.chase = chase;
    this.TRANSITION_T = 0.8;
    this.EYE = new THREE.Vector3(0, 0.95, -0.3);   // just above and behind the cockpit dome (relative to the ship)
    this.EYE_LOOK = this.EYE.clone().add(new THREE.Vector3(0, 0, -40));
    this.mode = 'chase';
    this.t = 0;
    const z = new THREE.Vector3();
    this.curve = new CubicBezier(z, z, z, z);    // relative to the ship
    this.lookFrom = new THREE.Vector3();         // relative look points for the transition
    this.lookTo = new THREE.Vector3();
    this.lookRel = new THREE.Vector3();          // current look point − ship
    this.camVel = new THREE.Vector3();           // current camera velocity (world)
    this._v = new THREE.Vector3();
  }

  toggle() {
    const toCockpit = this.mode === 'chase' || this.mode === 'toChase';
    const T = this.TRANSITION_T, ship = this.player.position, k = this.curve;
    const vRel = this._v.subVectors(this.camVel, this.player.velocity);
    // Defined relative to the ship, so the end point moves along with the ship.
    // P0 = camera position − ship position
    // P1 = P0 + vRel · T/3   (vRel = camera velocity − ship velocity: C¹ start)
    // P3 = target eye point (relative to the ship)
    // P2 = P3                (arrives with zero velocity relative to the ship)
    k.p0.subVectors(this.camera.position, ship);
    k.p1.copy(k.p0).addScaledVector(vRel, T / 3);
    k.p3.copy(toCockpit ? this.EYE : this.chase.OFFSET);
    k.p2.copy(k.p3);
    this.lookFrom.copy(this.lookRel);
    this.lookTo.copy(toCockpit ? this.EYE_LOOK : this.chase.LOOK_AHEAD);
    this.t = 0;
    this.mode = toCockpit ? 'toCockpit' : 'toChase';
  }

  update(dt) {
    if (dt === 0) return;                        // game stopped: nothing changes
    const ship = this.player.position, T = this.TRANSITION_T;
    if (this.mode === 'chase') {
      this.chase.update(dt);
      this.camVel.copy(this.chase.pos.velocity);
      this.lookRel.subVectors(this.chase.lookPoint, ship);
      return;
    }
    if (this.mode === 'cockpit') {
      this.camera.position.copy(ship).add(this.EYE);
      this.lookRel.copy(this.EYE_LOOK);
      this.camVel.copy(this.player.velocity);
      this.camera.lookAt(this._v.copy(ship).add(this.lookRel));
      return;
    }
    // transition
    this.t = Math.min(1, this.t + dt / T);
    const t = this.t, s = t * t * (3 - 2 * t);
    this.camera.position.copy(ship).add(this.curve.point(t, this._v));
    this.camVel.copy(this.curve.tangent(t, this._v)).divideScalar(T).add(this.player.velocity);
    this.lookRel.lerpVectors(this.lookFrom, this.lookTo, s);
    this.camera.lookAt(this._v.copy(ship).add(this.lookRel));
    if (t >= 1) {
      if (this.mode === 'toCockpit') this.mode = 'cockpit';
      else {
        this.chase.snap();
        this.chase.pos.velocity.copy(this.player.velocity);   // hand over moving with the ship, not from rest
        this.chase.look.velocity.copy(this.player.velocity);
        this.mode = 'chase';
      }
    }
  }

  reset() {
    this.mode = 'chase';
    this.chase.snap();
    this.camVel.set(0, 0, 0);
    this.lookRel.subVectors(this.chase.lookPoint, this.player.position);
  }
}
