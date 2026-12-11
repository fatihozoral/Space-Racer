// First contact of the segment p0 → p1 with the sphere (centre c, radius r):
// returns t ∈ [0, 1] (the point is p0 + t·(p1 − p0)), or −1 if it misses.
// d = p1 − p0, m = p0 − c. |p0 + t·d − c|² = r²  ⇔  (d·d)t² + 2(m·d)t + (m·m − r²) = 0;
// the smaller root is where the segment enters. Discriminant < 0: no contact.
// If p0 is already inside the sphere, t = 0. Plain numbers only: no new Vector3 per call.
export function segmentSphere(p0, p1, c, r) {
  const mx = p0.x - c.x, my = p0.y - c.y, mz = p0.z - c.z;
  const cc = mx * mx + my * my + mz * mz - r * r;
  if (cc <= 0) return 0;                        // starts inside
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const a = dx * dx + dy * dy + dz * dz;
  if (a === 0) return -1;                       // no movement, and outside
  const b = mx * dx + my * dy + mz * dz;        // m·d (the equation's 2(m·d) halved)
  const disc = b * b - a * cc;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : -1;
}

// Two spheres overlap when the distance between centres is below r1 + r2; compared squared (no sqrt).
export function spheresOverlap(c1, r1, c2, r2) {
  const dx = c1.x - c2.x, dy = c1.y - c2.y, dz = c1.z - c2.z, r = r1 + r2;
  return dx * dx + dy * dy + dz * dz < r * r;
}
