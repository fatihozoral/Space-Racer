import { vec2, atan, asin, fract, select, abs, dFdx, dFdy, texture } from 'three/tsl';

// Spherical (equirectangular) mapping: unit direction d → (longitude, latitude) in 0…1.
// u = atan2(d.z, d.x) / 2π + ½,  v = asin(d.y) / π + ½  (clamp guards against rounding past ±1)
export const sphUV = d => vec2(
  atan(d.z, d.x).div(2 * Math.PI).add(0.5),
  asin(d.y.clamp(-1, 1)).div(Math.PI).add(0.5));

// Where atan2 wraps, u jumps 1 → 0 between neighbouring pixels, so dFdx(u) is huge there and the
// GPU picks the smallest mip level: a 1-pixel seam. Fix: take the derivatives from a copy of u
// shifted by ½ (its jump is on the other side) wherever that copy changes less.
export function wrapped(tex, st) {
  const st2 = vec2(fract(st.x.add(0.5)), st.y);
  const pick = d => select(abs(d(st).x).lessThan(abs(d(st2).x)), d(st), d(st2));
  return texture(tex, st).grad(pick(dFdx), pick(dFdy));
}
