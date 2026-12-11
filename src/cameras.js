import * as THREE from 'three/webgpu';
import { CubicBezier, BezierPath } from './bezier.js';

// Chase camera: position and look point each follow a cubic Bézier that is rebuilt EVERY frame,
// relative to the ship. Rebuilding a curve while moving: P1 = P0 + v·T/3 keeps the current velocity (C¹).
// Relative to the ship because the target (OFFSET behind it) moves with the ship: the curve always
// aims at where the target is now, so a change of the ship's direction never leaves the camera
// following an old plan past the ship (no swinging).
export class ChaseCamera {
  constructor(camera, player) {
    this.camera = camera;
    this.player = player;
    this.OFFSET = new THREE.Vector3(0, 3, 10);    // behind and above the ship
    this.LOOK_AHEAD = new THREE.Vector3(0, 0, -15);
    this.SEGMENT_T = 0.2;

    const z = new THREE.Vector3();
    // rel = point − ship (kept between frames); velocity = WORLD velocity
    this.pos = { curve: new CubicBezier(z, z, z, z), rel: new THREE.Vector3(), velocity: new THREE.Vector3() };
    this.look = { curve: new CubicBezier(z, z, z, z), rel: new THREE.Vector3(), velocity: new THREE.Vector3() };
    this.lookPoint = new THREE.Vector3();
    this._vRel = new THREE.Vector3();
  }

  // one frame along a fresh curve, in the ship's frame
  step(cs, target, dt) {
    const T = this.SEGMENT_T, k = cs.curve, v = this.player.velocity;
    const vRel = this._vRel.subVectors(cs.velocity, v);   // vRel = camera world velocity − ship velocity
    // P0 = rel
    // P1 = rel + vRel · T/3     (C¹: continue with the current velocity)
    // P2 = P3 = target          (reach the target, at rest relative to the ship)
    k.p0.copy(cs.rel);
    k.p1.copy(cs.rel).addScaledVector(vRel, T / 3);
    k.p2.copy(target);
    k.p3.copy(target);
    const s = dt / T;
    k.point(s, cs.rel);                                    // rel = B(s)
    k.tangent(s, cs.velocity).divideScalar(T).add(v);      // world velocity = B'(s) / T + ship velocity
  }

  update(dt) {
    if (dt === 0) return;                       // game stopped: camera stays
    const p = this.player.position;
    this.step(this.pos, this.OFFSET, dt);
    this.step(this.look, this.LOOK_AHEAD, dt);
    this.camera.position.copy(p).add(this.pos.rel);
    this.lookPoint.copy(p).add(this.look.rel);
    this.camera.lookAt(this.lookPoint);
  }

  // straight to the target, at rest (world velocity 0)
  snap() {
    const p = this.player.position;
    this.pos.rel.copy(this.OFFSET);
    this.look.rel.copy(this.LOOK_AHEAD);
    this.pos.velocity.set(0, 0, 0);
    this.look.velocity.set(0, 0, 0);
    this.camera.position.copy(p).add(this.pos.rel);
    this.lookPoint.copy(p).add(this.look.rel);
    this.camera.lookAt(this.lookPoint);
  }

  // snap, but already moving with the ship (world velocity = ship velocity)
  snapMoving() {
    this.snap();
    this.pos.velocity.copy(this.player.velocity);
    this.look.velocity.copy(this.player.velocity);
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
        this.chase.snapMoving();                // hand over moving with the ship, not from rest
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

// God mode: a free-flying camera (yaw / pitch, like Week 9), then a Bézier glide back to the game camera.
export class FreeCamera {
  constructor() {
    this.RETURN_T = 1.5;
    this.camera = null;
    this.yaw = 0; this.pitch = 0;
    this.velocity = new THREE.Vector3();         // current speed (world), for the return curve
    this.savedPos = new THREE.Vector3();         // the game camera, to return to
    this.savedQuat = new THREE.Quaternion();
    this.startQuat = new THREE.Quaternion();
    const z = new THREE.Vector3();
    this.curve = new CubicBezier(z, z, z, z);
    this.t = 0;
    this._fwd = new THREE.Vector3(); this._right = new THREE.Vector3();
    this._move = new THREE.Vector3(); this._look = new THREE.Vector3();
  }

  start(camera) {                               // keep the current view: derive yaw and pitch from it
    this.camera = camera;
    this.savedPos.copy(camera.position);
    this.savedQuat.copy(camera.quaternion);
    const dir = this._fwd;
    camera.getWorldDirection(dir);
    this.yaw = Math.atan2(dir.x, dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    this.velocity.set(0, 0, 0);
  }

  turn(dx, dy) {                                // mouse drag in pixels
    this.yaw -= dx * 0.003;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.003, -1.5, 1.5);   // not past straight up/down
  }

  update(dt, keys) {                            // real dt
    const { yaw, pitch } = this, cam = this.camera;
    const fwd = this._fwd.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const right = this._right.set(-Math.cos(yaw), 0, Math.sin(yaw));   // horizontal, to the right of fwd
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 80 : 10;
    const move = this._move.set(0, 0, 0);
    if (keys.has('KeyW')) move.add(fwd);
    if (keys.has('KeyS')) move.sub(fwd);
    if (keys.has('KeyD')) move.add(right);
    if (keys.has('KeyA')) move.sub(right);
    if (keys.has('KeyE')) move.y += 1;
    if (keys.has('KeyQ')) move.y -= 1;
    // ease towards the target speed: starts and stops smoothly (this is also the v used by startReturn)
    this.velocity.lerp(move.multiplyScalar(speed), 1 - Math.exp(-8 * dt));
    cam.position.addScaledVector(this.velocity, dt);
    cam.lookAt(this._look.copy(cam.position).add(fwd));
  }

  startReturn() {
    const T = this.RETURN_T, k = this.curve;
    // P0 = the camera's current position
    // P1 = P0 + v · T/3   (v = the free camera's current velocity)
    // P3 = the saved game camera position
    // P2 = P3             (arrives at rest)
    k.p0.copy(this.camera.position);
    k.p1.copy(k.p0).addScaledVector(this.velocity, T / 3);
    k.p3.copy(this.savedPos);
    k.p2.copy(k.p3);
    this.startQuat.copy(this.camera.quaternion);
    this.t = 0;
  }

  // returns true when the camera is back exactly where the game left it
  updateReturn(dt) {
    this.t = Math.min(1, this.t + dt / this.RETURN_T);
    const t = this.t, s = t * t * (3 - 2 * t);
    this.curve.point(t, this.camera.position);
    this.camera.quaternion.slerpQuaternions(this.startQuat, this.savedQuat, s);
    return t >= 1;
  }
}
