import * as THREE from 'three/webgpu';

// Seeded random numbers (mulberry32): the same sequence, and so the same pictures, on every load.
export function rng(seed) {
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

const canvas = (w, h) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
};

// Hull: u = around the lathe (0 top, 0.25 right, 0.5 bottom, 0.75 left), v = tail → nose (canvas top = nose).
export function makeHullTextures() {
  const W = 1024, H = 512;
  const [mc, m] = canvas(W, H), [ec, e] = canvas(W, H);
  m.fillStyle = '#c3c7cc'; m.fillRect(0, 0, W, H);
  e.fillStyle = '#000'; e.fillRect(0, 0, W, H);

  // panel lines: rings around the hull every 64 px, staggered seams along it
  m.strokeStyle = '#4a4f57'; m.lineWidth = 2;
  for (let r = 0; r * 64 < H; r++) {
    m.beginPath(); m.moveTo(0, r * 64); m.lineTo(W, r * 64); m.stroke();
    for (let x = (r % 2) * 64; x < W; x += 128) {
      m.beginPath(); m.moveTo(x, r * 64); m.lineTo(x, r * 64 + 64); m.stroke();
    }
  }
  // rivets beside each ring line
  m.fillStyle = '#7b8088';
  for (let y = 0; y < H; y += 64)
    for (let x = 8; x < W; x += 16) { m.fillRect(x, y - 6, 2, 2); m.fillRect(x, y + 5, 2, 2); }

  // one u texel is shorter on the hull than one v texel: squeeze shapes along v to keep them in proportion
  const kv = (2 * Math.PI * 0.7 / W) / (5 / H);
  for (const side of [1, -1]) {                 // 1: right side (u = 0.25), −1: left side (u = 0.75)
    const cx = side > 0 ? 256 : 768;
    const up = -side;                           // direction in canvas x towards the top of the ship
    m.fillStyle = '#d9481e'; m.fillRect(cx - 18, 0, 36, H);   // stripe along the length
    for (let y = 200; y <= 360; y += 22) {      // a row of windows above the stripe
      m.fillStyle = '#1b2430'; m.fillRect(cx + up * 46 - 6, y, 12, 7);
      e.fillStyle = '#5ff'; e.fillRect(cx + up * 46 - 6, y, 12, 7);
    }
    // "MEHTAP 405" below the stripe, reading from tail to nose on the right, nose to tail on the left
    m.save(); m.translate(cx - up * 44, 290); m.rotate(-side * Math.PI / 2); m.scale(kv, 1);
    m.fillStyle = '#20242a'; m.font = 'bold 40px sans-serif';
    m.textAlign = 'center'; m.textBaseline = 'middle'; m.fillText('MEHTAP 405', 0, 0);
    m.restore();
    // navigation light on the stripe: green on the right (starboard), red on the left (port)
    const [dim, lit] = side > 0 ? ['#2e6b3a', '#3f6'] : ['#7a2a2a', '#f33'];
    for (const [g, col] of [[m, dim], [e, lit]]) {
      g.fillStyle = col; g.beginPath(); g.ellipse(cx, 430, 8, 8 * kv, 0, 0, 2 * Math.PI); g.fill();
    }
  }
  return { map: toTexture(mc), emissive: toTexture(ec) };
}

// Wing top: u = root → tip (canvas right = outer edge), v = back → front (canvas top = front).
export function makeWingTexture() {
  const [c, g] = canvas(512, 256);
  g.fillStyle = '#8a8f96'; g.fillRect(0, 0, 512, 256);
  // yellow-black hazard stripes on the outer edge
  g.save(); g.beginPath(); g.rect(448, 0, 64, 256); g.clip();
  g.fillStyle = '#f2c21b'; g.fillRect(448, 0, 64, 256);
  g.fillStyle = '#16171a';
  for (let k = 0; k < 256 + 64; k += 32) {
    g.beginPath(); g.moveTo(448, k); g.lineTo(448, k + 16); g.lineTo(512, k - 48); g.lineTo(512, k - 64); g.fill();
  }
  g.restore();
  // chevron pointing forward
  g.strokeStyle = '#eef0f2'; g.lineWidth = 18; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(196, 170); g.lineTo(256, 90); g.lineTo(316, 170); g.stroke();
  return toTexture(c);
}

// Engine side: u = around, v = back → front (canvas bottom = rear end).
export function makeEngineTextures() {
  const [mc, m] = canvas(512, 256), [ec, e] = canvas(512, 256);
  for (let y = 0; y < 256; y += 32) {           // dark metal rings
    m.fillStyle = (y / 32) % 2 ? '#2a2c30' : '#44484f'; m.fillRect(0, y, 512, 32);
    m.fillStyle = '#5c616a'; m.fillRect(0, y, 512, 2);
  }
  e.fillStyle = '#000'; e.fillRect(0, 0, 512, 256);
  e.fillStyle = '#ff8a2a'; e.fillRect(0, 232, 512, 24);   // glowing rim at the rear
  return { map: toTexture(mc), emissive: toTexture(ec) };
}

// Flame alpha: v = base → tip (canvas bottom = base). White at the base, black at the tip.
export function makeFlameAlpha() {
  const [c, g] = canvas(256, 256);
  const grd = g.createLinearGradient(0, 256, 0, 0);
  grd.addColorStop(0, '#fff'); grd.addColorStop(0.3, '#ccc'); grd.addColorStop(0.65, '#555'); grd.addColorStop(1, '#000');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = toTexture(c);
  // data, not a colour: the GPU must read the stored values as they are, without sRGB decoding
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// 2D value noise on a lattice that wraps every px × py cells: tileable in both directions.
function tileNoise(seed) {
  const R = rng(seed), H = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) H[i] = R();
  const hash = (x, y) => H[((x * 73856093) ^ (y * 19349663)) & 4095];
  const smooth = t => t * t * (3 - 2 * t);
  return (x, y, px, py) => {
    const X = Math.floor(x), Y = Math.floor(y), fx = smooth(x - X), fy = smooth(y - Y);
    const x0 = ((X % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((Y % py) + py) % py, y1 = (y0 + 1) % py;
    const a = hash(x0, y0) + (hash(x1, y0) - hash(x0, y0)) * fx;
    const b = hash(x0, y1) + (hash(x1, y1) - hash(x0, y1)) * fx;
    return a + (b - a) * fy;
  };
}

// Asteroid surface, tileable: height field (fBm + craters) → colour map and normal map.
export function makeAsteroidTextures() {
  const W = 1024, H = 512;
  const h = new Float32Array(W * H), cav = new Float32Array(W * H);   // height, crater cavity (for darkening)
  const noise = tileNoise(31);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      // fBm: 6 octaves; 8 × 4 cells at the first, so cells are square in texels
      let f = 0, amp = 0.5, sum = 0, cx = 8, cy = 4;
      for (let o = 0; o < 6; o++) {
        f += amp * noise(i / W * cx, j / H * cy, cx, cy); sum += amp; amp *= 0.5; cx *= 2; cy *= 2;
      }
      h[j * W + i] = 0.5 * f / sum;
    }

  // ~70 craters: a bowl (1 − d²) and a slightly raised rim around d = 1; distances wrap around the edges
  const R = rng(32);
  for (let k = 0; k < 70; k++) {
    const x0 = R() * W, y0 = R() * H, r = 6 + 74 * Math.pow(R(), 2.5);   // mostly small
    const depth = 0.12 + 0.25 * r / 80, rim = 0.3 * depth, reach = Math.ceil(1.4 * r);
    for (let y = Math.floor(y0 - reach); y <= y0 + reach; y++)
      for (let x = Math.floor(x0 - reach); x <= x0 + reach; x++) {
        const d = Math.hypot(x + 0.5 - x0, y + 0.5 - y0) / r;
        if (d > 1.4) continue;
        const o = (((y % H) + H) % H) * W + (((x % W) + W) % W);
        if (d < 1) { h[o] -= depth * (1 - d * d); cav[o] += 1 - d * d; }
        h[o] += rim * Math.exp(-(((d - 1) / 0.15) ** 2));
      }
  }

  const [mc, m] = canvas(W, H), [nc, n] = canvas(W, H);
  const mi = m.createImageData(W, H), ni = n.createImageData(W, H);
  const at = (i, j) => h[(((j % H) + H) % H) * W + (((i % W) + W) % W)];   // wrapped lookup
  const s = 0.03;                               // bump strength
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const o = j * W + i, k = o * 4;
      // colour: grey-brown rock, brighter where higher, darker inside craters
      const t = clamp01(h[o] * 2 + 0.2), dark = 1 - 0.35 * Math.min(1, cav[o]);
      mi.data[k] = (0.36 + 0.28 * t) * dark * 255;
      mi.data[k + 1] = (0.33 + 0.25 * t) * dark * 255;
      mi.data[k + 2] = (0.30 + 0.21 * t) * dark * 255;
      mi.data[k + 3] = 255;
      // normal: central differences per unit u and per unit v (canvas rows go down = −v)
      const du = (at(i + 1, j) - at(i - 1, j)) / 2 * W;
      const dv = -(at(i, j + 1) - at(i, j - 1)) / 2 * H;
      let nx = -s * du, ny = -s * dv, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      ni.data[k] = (nx + 1) / 2 * 255; ni.data[k + 1] = (ny + 1) / 2 * 255; ni.data[k + 2] = (nz + 1) / 2 * 255;
      ni.data[k + 3] = 255;
    }
  m.putImageData(mi, 0, 0); n.putImageData(ni, 0, 0);

  const map = toTexture(mc), normal = toTexture(nc);
  // a normal map stores vectors, not colours: sRGB decoding would bend every normal
  normal.colorSpace = THREE.NoColorSpace;
  map.wrapS = map.wrapT = normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  return { map, normal };
}
