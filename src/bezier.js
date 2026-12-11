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

// Piecewise cubic Bézier, n segments, each lasting one unit of u.
// Segment k = (A_k, H_k_out, H_k_in, A_{k+1}). Only the out-handles and the LAST in-handle are given;
// every other in-handle is the mirror of the next out-handle: H_k_in = 2·A_{k+1} − H_{k+1}_out.
// Then at each joint the incoming derivative 3(A − H_in) equals the outgoing 3(H_out − A):
// C¹ by construction, because all segments have the same duration.
export class BezierPath {
  constructor(anchors, handles) {               // handles = [H_0_out, …, H_{n−1}_out, H_{n−1}_in]
    const n = anchors.length - 1;
    this.segmentCount = n;
    this.segments = [];
    for (let k = 0; k < n; k++) {
      const hIn = k < n - 1
        ? anchors[k + 1].clone().multiplyScalar(2).sub(handles[k + 1])   // mirrored
        : handles[n];                                                     // the given last in-handle
      this.segments.push(new CubicBezier(anchors[k], handles[k], hIn, anchors[k + 1]));
    }
  }

  // u ∈ [0, segmentCount]: integer part = segment, fractional part = t on it
  _locate(u) {
    const n = this.segmentCount, c = Math.min(Math.max(u, 0), n);
    const k = Math.min(Math.floor(c), n - 1);
    return [this.segments[k], c - k];
  }
  point(u, out) { const [s, t] = this._locate(u); return s.point(t, out); }
  tangent(u, out) { const [s, t] = this._locate(u); return s.tangent(t, out); }

  // largest |B_k'(1) − B_{k+1}'(0)| over all joints (≈ 0 when C¹)
  checkC1() {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    let worst = 0;
    for (let k = 0; k < this.segmentCount - 1; k++) {
      this.segments[k].tangent(1, a);
      this.segments[k + 1].tangent(0, b);
      worst = Math.max(worst, a.distanceTo(b));
    }
    return worst;
  }
}
