import * as THREE from 'three/webgpu';

// Seeded random numbers (mulberry32): the same sequence, and so the same pictures, on every load.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 3D value noise: random values at integer points, smoothly interpolated between them.
// Evaluated on a direction vector, it has no seam on the sphere.
function noise3(seed) {
  const R = rng(seed), H = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) H[i] = R();
  const hash = (x, y, z) => H[((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 4095];
  const smooth = t => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const fx = smooth(x - X), fy = smooth(y - Y), fz = smooth(z - Z);
    const z0 = lerp(lerp(hash(X, Y, Z), hash(X + 1, Y, Z), fx), lerp(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), fx), fy);
    const z1 = lerp(lerp(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), fx), lerp(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), fx), fy);
    return lerp(z0, z1, fz);
  };
}

// Fractal noise: octaves, each half as strong and about twice as fine. Result ≈ 0…1, mostly near 0.5.
function fbm(noise, x, y, z, octaves) {
  let f = 0, amp = 0.5, sum = 0;
  for (let o = 0; o < octaves; o++) {
    f += amp * noise(x, y, z); sum += amp; amp *= 0.5;
    x = x * 2.03 + 17.1; y = y * 2.03 + 31.7; z = z * 2.03 + 5.3;   // offset: decorrelate octaves
  }
  return f / sum;
}

const clamp01 = t => Math.min(1, Math.max(0, t));

// Fills a w × h equirectangular canvas: for every texel its unit direction (x, y, z) → colour(…, out),
// out = [r, g, b] in 0…1 (sRGB). Same convention as sphUV: u = atan2(z, x)/2π + ½, top row = +90°.
function equirect(w, h, colour) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h), D = img.data, rgb = [0, 0, 0];
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - (j + 0.5) / h) * Math.PI;
    const y = Math.sin(lat), cl = Math.cos(lat);
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      colour(cl * Math.cos(lon), y, cl * Math.sin(lon), rgb);
      const k = (j * w + i) * 4;
      D[k] = rgb[0] * 255; D[k + 1] = rgb[1] * 255; D[k + 2] = rgb[2] * 255; D[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}

export function makeSkyTexture() {
  const W = 4096, H = 2048;
  const density = noise3(11), hue = noise3(12);
  // the nebula is smooth: compute it at half resolution, then scale it up
  const nebula = equirect(W / 2, H / 2, (x, y, z, out) => {
    const n = fbm(density, x * 1.6 + 3, y * 1.6, z * 1.6, 5);
    const m = clamp01((fbm(hue, x * 2.4, y * 2.4 + 7, z * 2.4, 4) - 0.35) * 2.5);   // 0 blue … 1 purple
    const t = clamp01((n - 0.45) * 2.6), a = t * t * 0.22;   // low density, only where the noise is thick
    out[0] = 0.012 + a * (0.15 + 0.40 * m);
    out[1] = 0.016 + a * (0.30 - 0.10 * m);
    out[2] = 0.040 + a * (0.90 - 0.10 * m);
  });
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(nebula, 0, 0, W, H);

  const R = rng(405);
  const tints = [[255, 205, 170], [175, 200, 255], [255, 235, 180]];
  g.globalCompositeOperation = 'lighter';   // stars add their light
  for (let s = 0; s < 6000; s++) {
    // uniform on the sphere: y uniform in −1…1 (equal-area), longitude uniform
    const y = R() * 2 - 1, px = R() * W, py = (0.5 - Math.asin(y) / Math.PI) * H;
    // an equirect row covers a circle of radius cos(lat): stretch horizontally so the star stays round
    const stretch = Math.min(1 / Math.sqrt(1 - y * y), 64);
    const b = 0.25 + 0.75 * Math.pow(R(), 3);   // mostly faint
    const r = 0.6 + 1.6 * Math.pow(R(), 4);     // radius in texels, mostly small
    const [cr, cg, cb] = R() < 0.1 ? tints[Math.floor(R() * tints.length)] : [255, 255, 255];
    const reach = 2 * r * stretch;
    for (const ox of [0, -W, W]) {              // also draw across the left/right edge
      const x = px + ox;
      if (x < -reach || x > W + reach) continue;
      g.save(); g.translate(x, py); g.scale(stretch, 1);
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, 2 * r);
      grd.addColorStop(0, `rgba(${cr},${cg},${cb},${b})`);
      grd.addColorStop(0.35, `rgba(${cr},${cg},${cb},${b * 0.5})`);
      grd.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, 2 * r, 0, 2 * Math.PI); g.fill();
      g.restore();
    }
  }
  return toTexture(c);
}

export function makePlanetTexture() {
  const land = noise3(21), rock = noise3(22), ice = noise3(23);
  const c = equirect(2048, 1024, (x, y, z, out) => {
    const e = fbm(land, x * 1.7 + 11, y * 1.7, z * 1.7, 6) - 0.5;   // elevation, sea level = 0
    const d = fbm(rock, x * 9, y * 9 + 5, z * 9, 4);                 // fine rocky detail
    let r, g, b;
    if (e > 0) {                                // land: rust-red lowlands → orange → pale highlands
      const h = clamp01(e * 6), k = 0.75 + 0.5 * d;
      r = (0.55 + 0.30 * h) * k; g = (0.20 + 0.22 * h) * k; b = (0.09 + 0.12 * h) * k;
    } else {                                    // sea: lighter turquoise at the coast, darker deep
      const t = clamp01(-e * 8);
      r = 0.06 - 0.04 * t; g = 0.36 - 0.20 * t; b = 0.38 - 0.18 * t;
    }
    // polar ice above |latitude| ≈ 60°, its edge broken up by noise
    const edge = 0.87 + 0.3 * (fbm(ice, x * 5, y * 5, z * 5, 4) - 0.5);
    const s = clamp01((Math.abs(y) - edge) * 30);
    out[0] = r + (0.88 - r) * s; out[1] = g + (0.92 - g) * s; out[2] = b + (0.95 - b) * s;
  });
  return toTexture(c);
}
