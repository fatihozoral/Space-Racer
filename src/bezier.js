import * as THREE from 'three/webgpu';

// temporaries for the intermediate points (no new objects per call)
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const d = new THREE.Vector3(), e = new THREE.Vector3();

// Cubic Bézier by de Casteljau: repeated linear interpolation at t.
//   level 1: a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3)
//   level 2: d = lerp(a, b),   e = lerp(b, c)
//   level 3: out = lerp(d, e)  = B(t)
export function bezierPoint(p0, p1, p2, p3, t, out) {
  a.lerpVectors(p0, p1, t); b.lerpVectors(p1, p2, t); c.lerpVectors(p2, p3, t);
  d.lerpVectors(a, b, t); e.lerpVectors(b, c, t);
  return out.lerpVectors(d, e, t);
}

// Derivative: B'(t) = 3[(1−t)²(p1−p0) + 2(1−t)t(p2−p1) + t²(p3−p2)]
export function bezierTangent(p0, p1, p2, p3, t, out) {
  const s = 1 - t;
  a.subVectors(p1, p0).multiplyScalar(3 * s * s);
  b.subVectors(p2, p1).multiplyScalar(6 * s * t);
  c.subVectors(p3, p2).multiplyScalar(3 * t * t);
  return out.copy(a).add(b).add(c);
}

export class CubicBezier {
  constructor(p0, p1, p2, p3) {
    this.p0 = p0.clone(); this.p1 = p1.clone(); this.p2 = p2.clone(); this.p3 = p3.clone();
  }
  point(t, out) { return bezierPoint(this.p0, this.p1, this.p2, this.p3, t, out); }
  tangent(t, out) { return bezierTangent(this.p0, this.p1, this.p2, this.p3, t, out); }
}
