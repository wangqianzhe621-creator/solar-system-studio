import * as THREE from 'three';

interface SphereLUT {
  cosT: Float32Array;
  sinT: Float32Array;
  sinP: Float32Array;
  cosP: Float32Array;
}

interface SphereCrater {
  x: number;
  y: number;
  z: number;
  r: number;
  rOuter: number;
  depth: number;
  hasRays: boolean;
  rayFreq: number;
  rayPhase: number;
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const PERM = new Uint8Array(512);
const VALS = new Float32Array(256);

(function initNoiseTables() {
  let seed = 20260517;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    p[i] = i;
    VALS[i] = nextRand();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
  }
})();

function createSeededRandom(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function noise3D(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);

  const X = xi & 255;
  const Y = yi & 255;
  const Z = zi & 255;
  const A = PERM[X] + Y;
  const AA = PERM[A] + Z;
  const AB = PERM[A + 1] + Z;
  const B = PERM[X + 1] + Y;
  const BA = PERM[B] + Z;
  const BB = PERM[B + 1] + Z;

  const x00 = VALS[PERM[AA]] + u * (VALS[PERM[BA]] - VALS[PERM[AA]]);
  const x10 = VALS[PERM[AB]] + u * (VALS[PERM[BB]] - VALS[PERM[AB]]);
  const x01 = VALS[PERM[AA + 1]] + u * (VALS[PERM[BA + 1]] - VALS[PERM[AA + 1]]);
  const x11 = VALS[PERM[AB + 1]] + u * (VALS[PERM[BB + 1]] - VALS[PERM[AB + 1]]);

  const y0 = x00 + v * (x10 - x00);
  const y1 = x01 + v * (x11 - x01);
  return y0 + w * (y1 - y0);
}

export function fbm3D(x: number, y: number, z: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3D(x * freq, y * freq, z * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / norm;
}

export function ridged3D(x: number, y: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(noise3D(x * freq, y * freq, z * freq) * 2.0 - 1.0);
    sum += amp * n * n;
    norm += amp;
    freq *= 2.12;
    amp *= 0.5;
  }
  return sum / norm;
}

const sphereLUTCache = new Map<string, SphereLUT>();

function getSphereLUT(w: number, h: number): SphereLUT {
  const key = `${w}x${h}`;
  const cached = sphereLUTCache.get(key);
  if (cached) return cached;

  const cosT = new Float32Array(w);
  const sinT = new Float32Array(w);
  const sinP = new Float32Array(h);
  const cosP = new Float32Array(h);
  for (let x = 0; x < w; x++) {
    const theta = (x / w) * Math.PI * 2;
    cosT[x] = Math.cos(theta);
    sinT[x] = Math.sin(theta);
  }
  for (let y = 0; y < h; y++) {
    const phi = ((y + 0.5) / h) * Math.PI;
    sinP[y] = Math.sin(phi);
    cosP[y] = Math.cos(phi);
  }
  const lut: SphereLUT = { cosT, sinT, sinP, cosP };
  sphereLUTCache.set(key, lut);
  return lut;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor = true,
  anisotropy = 4,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  return tex;
}

function generateSphereCraters(count: number, seed: number, maxRadius = 0.22): SphereCrater[] {
  const rand = createSeededRandom(seed);
  const craters: SphereCrater[] = [];
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = 0.018 + Math.pow(rand(), 2.8) * maxRadius;
    const hasRays = r > 0.045 && rand() > 0.72;
    craters.push({
      x: s * Math.cos(theta),
      y: u,
      z: s * Math.sin(theta),
      r,
      rOuter: r * (hasRays ? 2.1 : 1.38),
      depth: 0.45 + rand() * 0.55,
      hasRays,
      rayFreq: 5 + Math.floor(rand() * 7),
      rayPhase: rand() * Math.PI * 2,
    });
  }
  return craters;
}

export function createGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string,
): THREE.CanvasTexture {
  const c = createCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0.0, innerColor);
  g.addColorStop(0.28, midColor);
  g.addColorStop(0.62, outerColor);
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStarSpriteTexture(): THREE.CanvasTexture {
  const c = createCanvas(64, 64);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.25, 'rgba(255, 255, 255, 0.85)');
  g.addColorStop(0.65, 'rgba(255, 255, 255, 0.18)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralSunTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const base = fbm3D(sx * 4.5, sy * 4.5, sz * 4.5, 4);
      const gran = ridged3D(sx * 12.0, sy * 12.0, sz * 12.0, 3);
      const v = Math.min(1, Math.max(0, base * 0.65 + gran * 0.35));
      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte(205 + v * 50);
      img.data[idx + 1] = clampByte(95 + v * 130);
      img.data[idx + 2] = clampByte(18 + v * 75);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, true, anisotropy);
}

export function createProceduralCraterTexture(
  isMoon: boolean,
  anisotropy = 4,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  const craters = generateSphereCraters(
    isMoon ? 165 : 185,
    isMoon ? 401 : 907,
    isMoon ? 0.24 : 0.21,
  );
  const ox = isMoon ? 1.7 : 7.3;
  const oy = isMoon ? 2.4 : -3.1;
  const oz = isMoon ? -1.9 : 5.2;

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const rowCraters: SphereCrater[] = [];
    for (let i = 0; i < craters.length; i++) {
      if (Math.abs(cp - craters[i].y) <= craters[i].rOuter) rowCraters.push(craters[i]);
    }

    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      const maria = fbm3D(sx * 2.1 + ox, sy * 2.1 + oy, sz * 2.1 + oz, 4);
      const micro = fbm3D(sx * 16.0 - ox, sy * 16.0 + oz, sz * 16.0 + oy, 3);

      let shade = isMoon
        ? maria < 0.46
          ? 0.62 + (maria / 0.46) * 0.16
          : 0.82 + (maria - 0.46) * 0.36
        : 0.72 + (maria - 0.5) * 0.34;
      shade += (micro - 0.5) * 0.22;

      let ejectaBoost = 0;
      for (let i = 0; i < rowCraters.length; i++) {
        const c = rowCraters[i];
        const dx = sx - c.x;
        const dy = sy - c.y;
        const dz = sz - c.z;
        if (Math.abs(dx) > c.rOuter || Math.abs(dz) > c.rOuter) continue;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= c.rOuter) continue;

        const nd = d / c.r;
        if (nd < 0.82) {
          const bowl = 1.0 - (nd / 0.82) * (nd / 0.82);
          shade -= bowl * 0.16 * c.depth;
        } else if (nd < 1.24) {
          const t = (nd - 0.82) / 0.42;
          const rim = Math.sin(t * Math.PI);
          shade += rim * 0.14 * c.depth;
        }
        if (c.hasRays && nd >= 0.95 && nd < 2.1) {
          const rayFade = 1.0 - (nd - 0.95) / 1.15;
          const ang = Math.atan2(dz, dx) * c.rayFreq + c.rayPhase;
          const ray = Math.pow(Math.max(0, Math.sin(ang) * 0.5 + 0.5), 3.0);
          ejectaBoost += rayFade * ray * 0.22;
        }
      }

      shade += ejectaBoost;
      const baseR = isMoon ? 196 : 162;
      const baseG = isMoon ? 198 : 154;
      const baseB = isMoon ? 204 : 144;

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(baseR * shade);
      imgMap.data[idx + 1] = clampByte(baseG * shade);
      imgMap.data[idx + 2] = clampByte(baseB * shade);
      imgMap.data[idx + 3] = 255;
    }
  }

  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralVenusTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const lat = Math.abs(cp);
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      const warp = fbm3D(sx * 2.6 + 3.1, sy * 4.5, sz * 2.6 - 1.4, 4);
      const chevron =
        Math.sin(sy * 12.0 + warp * 5.2 + Math.cos(sx * 3.0) * (1 - lat) * 1.4) * 0.5 + 0.5;
      const fine = fbm3D(sx * 8.5 + warp * 2.0, sy * 14.0, sz * 8.5 - warp * 2.0, 3);
      const blend = chevron * 0.58 + fine * 0.42;
      const polar = Math.pow(lat, 2.6) * 0.35;

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(186 + blend * 62 + polar * 32);
      imgMap.data[idx + 1] = clampByte(132 + blend * 68 + polar * 38);
      imgMap.data[idx + 2] = clampByte(62 + blend * 52 + polar * 48);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

function sampleEarthSample(sx: number, sy: number, sz: number) {
  const seaLevel = 0.515;
  const lat = Math.abs(sy);
  const wx = fbm3D(sx * 2.2 + 4.1, sy * 2.2 - 1.3, sz * 2.2 + 2.7, 3) - 0.5;
  const wz = fbm3D(sx * 2.2 - 2.6, sy * 2.2 + 3.4, sz * 2.2 - 1.8, 3) - 0.5;
  const cont = fbm3D((sx + wx * 0.55) * 2.65, sy * 2.65, (sz + wz * 0.55) * 2.65, 5);
  const detail = fbm3D(sx * 14.0 + 1.2, sy * 14.0, sz * 14.0 - 2.1, 3);
  const mtn = ridged3D(sx * 6.5 - 3.2, sy * 6.5 + 1.5, sz * 6.5 + 2.4, 4);
  const moisture = fbm3D(sx * 3.8 + 8.1, sy * 3.8 - 4.2, sz * 3.8 + 1.9, 3);
  const elev = cont + (detail - 0.5) * 0.08;
  const iceThreshold = 0.855 + (detail - 0.5) * 0.09 + (elev > seaLevel ? -0.05 : 0.03);
  return { seaLevel, lat, detail, mtn, moisture, elev, iceThreshold };
}

export function createProceduralEarthDayTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const { seaLevel, lat, detail, mtn, moisture, elev, iceThreshold } = sampleEarthSample(
        sx,
        sy,
        sz,
      );

      let r: number;
      let g: number;
      let b: number;

      if (lat > iceThreshold) {
        r = 232 + detail * 20;
        g = 241 + detail * 12;
        b = 249 + detail * 6;
      } else if (elev > seaLevel) {
        const landH = (elev - seaLevel) / (1.0 - seaLevel);
        const ridgeBoost = mtn * Math.min(1, landH * 2.4);
        const finalH = Math.min(1, landH * 0.7 + ridgeBoost * 0.55);
        const desertBelt = Math.exp(-Math.pow((lat - 0.34) / 0.16, 2));
        const aridity = desertBelt * 0.72 + (1.0 - moisture) * 0.55;

        if (finalH > 0.64) {
          const snow = Math.min(1, (finalH - 0.64) / 0.18);
          r = 122 * (1 - snow) + 236 * snow;
          g = 114 * (1 - snow) + 240 * snow;
          b = 104 * (1 - snow) + 245 * snow;
        } else if (finalH > 0.42) {
          const t = (finalH - 0.42) / 0.22;
          r = 88 + t * 44 + (detail - 0.5) * 22;
          g = 102 + t * 18 + (detail - 0.5) * 18;
          b = 64 + t * 40 + (detail - 0.5) * 14;
        } else if (aridity > 0.74) {
          const sand = Math.min(1, (aridity - 0.74) / 0.28);
          r = 128 * (1 - sand) + 196 * sand + (detail - 0.5) * 20;
          g = 132 * (1 - sand) + 168 * sand + (detail - 0.5) * 16;
          b = 76 * (1 - sand) + 114 * sand + (detail - 0.5) * 12;
        } else {
          const lush = Math.max(0, Math.min(1, moisture * 1.15 - lat * 0.35));
          r = 44 + (1 - lush) * 58 + (detail - 0.5) * 20;
          g = 88 + lush * 42 + (1 - lush) * 28 + (detail - 0.5) * 22;
          b = 42 + (1 - lush) * 24 + (detail - 0.5) * 14;
        }
      } else {
        const depth = Math.max(0, Math.min(1, elev / seaLevel));
        const shelf = Math.pow(depth, 5.5);
        r = 8 + depth * 18 + shelf * 28;
        g = 32 + depth * 52 + shelf * 78;
        b = 88 + depth * 72 + shelf * 46;
      }

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(r);
      imgMap.data[idx + 1] = clampByte(g);
      imgMap.data[idx + 2] = clampByte(b);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralEarthNightTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const { seaLevel, lat, elev, iceThreshold } = sampleEarthSample(sx, sy, sz);

      let glow = 0;
      if (lat <= iceThreshold && elev > seaLevel && elev < seaLevel + 0.14) {
        const coastFactor = 1.0 - Math.abs(elev - (seaLevel + 0.03)) / 0.11;
        const urban = fbm3D(sx * 18.0 + 3.4, sy * 18.0 - 1.2, sz * 18.0 + 4.9, 3);
        const micro = noise3D(sx * 64.0, sy * 64.0, sz * 64.0);
        if (urban > 0.56 && micro > 0.52) {
          glow = Math.min(
            1,
            ((urban - 0.56) / 0.25) * ((micro - 0.52) / 0.35) * Math.max(0.25, coastFactor),
          );
        }
      }

      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte(glow * 255);
      img.data[idx + 1] = clampByte(glow * 204);
      img.data[idx + 2] = clampByte(glow * 120);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, true, anisotropy);
}

export function createProceduralEarthCloudsTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const swirl = fbm3D(sx * 3.0 + 5.2, sy * 3.6, sz * 3.0 - 2.3, 3) - 0.5;
      const n = fbm3D(
        sx * 5.2 + swirl * 2.1,
        sy * 6.4 - swirl * 1.2,
        sz * 5.2 - swirl * 2.1,
        5,
      );
      const wispy = fbm3D(sx * 15.0, sy * 15.0, sz * 15.0, 2);
      const cloud = n * 0.8 + wispy * 0.2;
      const v = cloud > 0.52 ? Math.min(242, Math.pow((cloud - 0.52) / 0.34, 1.15) * 245) : 0;

      const idx = (y * w + x) * 4;
      const byte = clampByte(v);
      img.data[idx] = byte;
      img.data[idx + 1] = byte;
      img.data[idx + 2] = byte;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, false, anisotropy);
}

export function createProceduralEarthNormalTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const { seaLevel, elev, mtn } = sampleEarthSample(sx, sy, sz);
      if (elev > seaLevel) {
        const landH = (elev - seaLevel) / (1.0 - seaLevel);
        heights[y * w + x] = Math.min(1, landH * 0.7 + mtn * 0.4);
      } else {
        heights[y * w + x] = 0;
      }
    }
  }

  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const strength = 2.6;

  for (let y = 0; y < h; y++) {
    const yPrev = Math.max(0, y - 1);
    const yNext = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xPrev = (x - 1 + w) % w;
      const xNext = (x + 1) % w;
      const dx = (heights[y * w + xNext] - heights[y * w + xPrev]) * strength;
      const dy = (heights[yNext * w + x] - heights[yPrev * w + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      img.data[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, false, anisotropy);
}

export function createProceduralEarthSpecularTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const { seaLevel, lat, elev, iceThreshold } = sampleEarthSample(sx, sy, sz);
      const val = lat > iceThreshold ? 50 : elev > seaLevel ? 12 : 240;
      const idx = (y * w + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, false, anisotropy);
}

export function createProceduralMarsTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  const craters = generateSphereCraters(95, 773, 0.16);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const lat = Math.abs(cp);
    const v = y / h;
    const rowCraters: SphereCrater[] = [];
    for (let i = 0; i < craters.length; i++) {
      if (Math.abs(cp - craters[i].y) <= craters[i].rOuter) rowCraters.push(craters[i]);
    }

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      const macro = fbm3D(sx * 2.8 + 1.4, sy * 2.8 - 2.1, sz * 2.8 + 3.6, 5);
      const rocky = ridged3D(sx * 9.0 - 1.2, sy * 9.0 + 2.8, sz * 9.0, 3);
      const dust = fbm3D(sx * 16.0, sy * 16.0, sz * 16.0, 2);

      const duCanyon = ((u - 0.36 + 1.5) % 1.0) - 0.5;
      const canyonWave = Math.sin(duCanyon * 22.0) * 0.015 + (dust - 0.5) * 0.018;
      const dvCanyon = v - 0.53 + canyonWave;
      let canyonMask = 0;
      if (Math.abs(duCanyon) < 0.14 && Math.abs(dvCanyon) < 0.032) {
        const along = 1.0 - Math.pow(duCanyon / 0.14, 2);
        const across = 1.0 - Math.abs(dvCanyon) / 0.032;
        canyonMask = Math.max(0, along * across);
      }

      let craterShade = 0;
      for (let i = 0; i < rowCraters.length; i++) {
        const c = rowCraters[i];
        const dx = sx - c.x;
        const dy = sy - c.y;
        const dz = sz - c.z;
        if (Math.abs(dx) > c.rOuter || Math.abs(dz) > c.rOuter) continue;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= c.rOuter) continue;
        const nd = d / c.r;
        if (nd < 0.84) {
          const bowl = 1.0 - (nd / 0.84) * (nd / 0.84);
          craterShade -= bowl * 0.12 * c.depth;
        } else if (nd < 1.2) {
          const rim = Math.sin(((nd - 0.84) / 0.36) * Math.PI);
          craterShade += rim * 0.1 * c.depth;
        }
      }

      const idx = (y * w + x) * 4;
      if (lat > 0.905 + (dust - 0.5) * 0.055) {
        imgMap.data[idx] = 236;
        imgMap.data[idx + 1] = 228;
        imgMap.data[idx + 2] = 220;
      } else {
        const darkBasalt =
          macro < 0.45 ? 0.68 + (macro / 0.45) * 0.25 : 0.96 + (macro - 0.45) * 0.3;
        const shade = Math.max(
          0.45,
          darkBasalt - canyonMask * 0.34 + craterShade + (dust - 0.5) * 0.12,
        );
        imgMap.data[idx] = clampByte((192 + rocky * 38) * shade);
        imgMap.data[idx + 1] = clampByte((86 + rocky * 28) * shade);
        imgMap.data[idx + 2] = clampByte((48 + rocky * 16) * shade);
      }
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralJupiterTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  const bandPalette = [
    [152, 138, 126],
    [218, 202, 178],
    [176, 122, 86],
    [232, 222, 202],
    [168, 102, 68],
    [236, 226, 208],
    [182, 108, 72],
    [226, 214, 192],
    [192, 146, 108],
    [214, 198, 174],
    [146, 134, 124],
  ];

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      const eddy = fbm3D(sx * 3.8 + 1.5, sy * 11.5, sz * 3.8 - 2.2, 4) - 0.5;
      const fine = fbm3D(sx * 11.0 + eddy * 3.2, sy * 26.0, sz * 11.0 - eddy * 3.2, 3) - 0.5;
      const bandCoord = Math.max(0, Math.min(0.999, v + eddy * 0.068 + fine * 0.022));

      const scaled = bandCoord * (bandPalette.length - 1);
      const idx0 = Math.floor(scaled);
      const idx1 = Math.min(bandPalette.length - 1, idx0 + 1);
      const frac = scaled - idx0;
      const smoothF = frac * frac * (3 - 2 * frac);

      let r = bandPalette[idx0][0] * (1 - smoothF) + bandPalette[idx1][0] * smoothF + fine * 34;
      let g = bandPalette[idx0][1] * (1 - smoothF) + bandPalette[idx1][1] * smoothF + fine * 28;
      let b = bandPalette[idx0][2] * (1 - smoothF) + bandPalette[idx1][2] * smoothF + fine * 22;

      const eqDist = Math.abs(v - 0.46);
      if (eqDist < 0.06 && eddy > 0.12) {
        const fest = (1 - eqDist / 0.06) * (eddy - 0.12) * 2.2;
        r = r * (1 - fest) + 128 * fest;
        g = g * (1 - fest) + 144 * fest;
        b = b * (1 - fest) + 168 * fest;
      }

      const du = ((u - 0.42 + 1.5) % 1.0) - 0.5;
      const dv = v - 0.635;
      const nx = du / 0.068;
      const ny = dv / 0.038;
      const dist = Math.sqrt(nx * nx + ny * ny);
      if (dist < 1.38) {
        if (dist < 1.0) {
          const swirlAng = Math.atan2(ny, nx) + (1.0 - dist) * 4.8;
          const spiral = Math.sin(swirlAng * 2.0 + dist * 9.0) * 0.5 + 0.5;
          const core = Math.pow(1.0 - dist, 0.72);
          r = r * (1 - core) + (186 + spiral * 38) * core;
          g = g * (1 - core) + (66 + spiral * 44 + (1 - core) * 30) * core;
          b = b * (1 - core) + (42 + spiral * 26 + (1 - core) * 24) * core;
        } else {
          const collar = Math.sin(((dist - 1.0) / 0.38) * Math.PI) * 0.45;
          r = r * (1 - collar) + 238 * collar;
          g = g * (1 - collar) + 226 * collar;
          b = b * (1 - collar) + 206 * collar;
        }
      }

      const du2 = ((u - 0.56 + 1.5) % 1.0) - 0.5;
      const dv2 = v - 0.71;
      const d2 = Math.sqrt((du2 / 0.025) ** 2 + (dv2 / 0.017) ** 2);
      if (d2 < 1.0) {
        const wStorm = Math.pow(1.0 - d2, 0.75);
        r = r * (1 - wStorm) + 240 * wStorm;
        g = g * (1 - wStorm) + 232 * wStorm;
        b = b * (1 - wStorm) + 216 * wStorm;
      }

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(r);
      imgMap.data[idx + 1] = clampByte(g);
      imgMap.data[idx + 2] = clampByte(b);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralSaturnTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const v = y / h;
    const lat = Math.abs(cp);
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const turb = (fbm3D(sx * 4.0, sy * 16.0, sz * 4.0, 3) - 0.5) * 0.024;
      const b1 = Math.sin((v + turb) * Math.PI * 16.0) * 0.5 + 0.5;
      const b2 = Math.cos((v + turb * 1.5) * Math.PI * 34.0) * 0.5 + 0.5;
      const mix = b1 * 0.7 + b2 * 0.3;

      let r = 198 + mix * 40;
      let g = 172 + mix * 42;
      let b = 122 + mix * 40;

      if (lat > 0.78) {
        const p = Math.pow((lat - 0.78) / 0.22, 1.5);
        r = r * (1 - p) + 128 * p;
        g = g * (1 - p) + 144 * p;
        b = b * (1 - p) + 150 * p;
      }

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(r);
      imgMap.data[idx + 1] = clampByte(g);
      imgMap.data[idx + 2] = clampByte(b);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralSaturnRingTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 16;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < w; x++) {
    const t = x / w;
    let alpha = 0;
    let color: [number, number, number] = [220, 200, 162];
    const microRing = Math.sin(t * 420) * 0.07 + Math.cos(t * 190) * 0.05;

    if (t > 0.06 && t < 0.23) {
      alpha = Math.max(0.05, 0.24 + microRing * 0.6);
      color = [176, 160, 134];
    } else if (t >= 0.23 && t < 0.61) {
      const density = 0.78 + Math.sin(t * 130) * 0.1 + microRing;
      alpha = Math.min(0.96, Math.max(0.45, density));
      const tone = 0.92 + Math.sin(t * 210) * 0.08;
      color = [238 * tone, 218 * tone, 178 * tone];
    } else if (t >= 0.61 && t < 0.665) {
      alpha = 0.04;
    } else if (t >= 0.665 && t < 0.89) {
      if (t > 0.825 && t < 0.84) {
        alpha = 0.08;
      } else {
        alpha = Math.min(0.76, Math.max(0.32, 0.58 + microRing * 0.8));
        color = [214, 198, 168];
      }
    } else if (t >= 0.935 && t < 0.955) {
      alpha = 0.34;
      color = [228, 214, 188];
    }
    ctx.fillStyle = `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
    ctx.fillRect(x, 0, 1, h);
  }
  return finalizeTexture(c, true, anisotropy);
}

export function createProceduralIceGiantTexture(
  isNeptune: boolean,
  anisotropy = 4,
): THREE.CanvasTexture {
  const w = isNeptune ? 1024 : 512;
  const h = isNeptune ? 512 : 256;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const cMap = createCanvas(w, h);
  const ctxMap = cMap.getContext('2d')!;
  const imgMap = ctxMap.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    const v = y / h;
    const lat = Math.abs(cp);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      let r: number;
      let g: number;
      let b: number;

      if (!isNeptune) {
        const n = (fbm3D(sx * 3.0, sy * 8.0, sz * 3.0, 3) - 0.5) * 0.04;
        const band = Math.sin((v + n) * Math.PI * 7.0) * 0.5 + 0.5;
        const polarHood = Math.pow(lat, 2.2) * 0.25;
        r = 122 + band * 30 + polarHood * 55;
        g = 208 + band * 24 + polarHood * 30;
        b = 222 + band * 18 + polarHood * 22;
      } else {
        const turb = (fbm3D(sx * 4.5 + 2.1, sy * 14.0, sz * 4.5 - 1.3, 4) - 0.5) * 0.045;
        const band = Math.sin((v + turb) * Math.PI * 11.0) * 0.5 + 0.5;
        const streak = fbm3D(sx * 9.0, sy * 28.0, sz * 9.0, 3);

        r = 24 + band * 34 + streak * 18;
        g = 62 + band * 58 + streak * 26;
        b = 162 + band * 68 + streak * 24;

        if (streak > 0.67 && Math.abs(v - 0.5) < 0.36) {
          const cirrus = Math.min(1, (streak - 0.67) / 0.14);
          r = r * (1 - cirrus) + 215 * cirrus;
          g = g * (1 - cirrus) + 235 * cirrus;
          b = b * (1 - cirrus) + 255 * cirrus;
        }

        const du = ((u - 0.62 + 1.5) % 1.0) - 0.5;
        const dv = v - 0.58;
        const dSpot = Math.sqrt((du / 0.062) ** 2 + (dv / 0.036) ** 2);
        if (dSpot < 1.0) {
          const s = Math.pow(1.0 - dSpot, 0.8);
          r *= 1 - s * 0.56;
          g *= 1 - s * 0.52;
          b *= 1 - s * 0.3;
        }
        const dComp = Math.sqrt(((du - 0.035) / 0.045) ** 2 + ((dv + 0.028) / 0.014) ** 2);
        if (dComp < 1.0) {
          const cw = Math.pow(1.0 - dComp, 0.7) * 0.85;
          r = r * (1 - cw) + 232 * cw;
          g = g * (1 - cw) + 244 * cw;
          b = b * (1 - cw) + 255 * cw;
        }
      }

      const idx = (y * w + x) * 4;
      imgMap.data[idx] = clampByte(r);
      imgMap.data[idx + 1] = clampByte(g);
      imgMap.data[idx + 2] = clampByte(b);
      imgMap.data[idx + 3] = 255;
    }
  }
  ctxMap.putImageData(imgMap, 0, 0);
  return finalizeTexture(cMap, true, anisotropy);
}

export function createProceduralMilkyWayTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];
      const band = Math.exp(-Math.pow(sy * 2.6 + sx * 0.55, 2.0));
      const cloud = fbm3D(sx * 3.4, sy * 3.4, sz * 3.4, 4);
      const dust = fbm3D(sx * 8.0 + 2.1, sy * 8.0, sz * 8.0 - 1.3, 3);
      const glow = band * Math.max(0, cloud - 0.25) * (1.0 - dust * 0.45);
      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte(3 + glow * 42);
      img.data[idx + 1] = clampByte(6 + glow * 58);
      img.data[idx + 2] = clampByte(14 + glow * 105);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, true, anisotropy);
}

/**
 * Generates an icy white/pale-cyan Europa globe texture crisscrossed by reddish-brown Tholin lineae.
 */
export function createProceduralEuropaTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const { cosT, sinT, sinP, cosP } = getSphereLUT(w, h);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);

  const linePlanes = [
    [0.62, 0.35, -0.7, 0.14],
    [-0.51, 0.42, 0.75, -0.18],
    [0.24, -0.68, 0.69, 0.08],
    [0.83, -0.15, 0.54, -0.22],
    [-0.36, -0.58, -0.73, 0.19],
    [0.12, 0.89, -0.44, -0.09],
    [-0.79, 0.19, -0.58, 0.25],
    [0.45, -0.34, -0.82, -0.14],
  ];

  for (let y = 0; y < h; y++) {
    const sp = sinP[y];
    const cp = cosP[y];
    for (let x = 0; x < w; x++) {
      const sx = sp * cosT[x];
      const sy = cp;
      const sz = sp * sinT[x];

      const chaos = fbm3D(sx * 3.4 + 1.3, sy * 3.4 - 0.8, sz * 3.4 + 2.1, 4);
      const ridgeA = 1.0 - Math.abs(fbm3D(sx * 5.2 + 4.1, sy * 5.2 + 1.2, sz * 5.2 - 2.6, 3) * 2.0 - 1.0);
      const ridgeB = 1.0 - Math.abs(fbm3D(sx * 9.5 - 3.2, sy * 9.5 + 2.7, sz * 9.5 + 1.9, 3) * 2.0 - 1.0);

      let lineCrack = Math.pow(Math.max(0, ridgeA), 5.0) * 0.75 + Math.pow(Math.max(0, ridgeB), 6.0) * 0.6;
      const warp = (chaos - 0.5) * 0.18;

      for (let i = 0; i < linePlanes.length; i++) {
        const p = linePlanes[i];
        const dist = Math.abs(sx * p[0] + sy * p[1] + sz * p[2] + p[3] + warp);
        const wCrack = Math.exp(-(dist * dist) / (0.00045 + (i % 3) * 0.00025));
        lineCrack = Math.max(lineCrack, wCrack * 0.95);
      }

      lineCrack = Math.min(1.0, lineCrack);
      const chaosMask = Math.max(0, Math.min(1, (chaos - 0.48) * 2.2));
      const tholin = Math.min(1.0, lineCrack * 0.88 + chaosMask * 0.34);

      const iceR = 212 + chaos * 36;
      const iceG = 230 + chaos * 22;
      const iceB = 242 + chaos * 13;

      const tholinR = 112 + (1.0 - lineCrack) * 28;
      const tholinG = 58 + (1.0 - lineCrack) * 22;
      const tholinB = 42 + (1.0 - lineCrack) * 18;

      const idx = (y * w + x) * 4;
      img.data[idx] = clampByte(iceR * (1 - tholin) + tholinR * tholin);
      img.data[idx + 1] = clampByte(iceG * (1 - tholin) + tholinG * tholin);
      img.data[idx + 2] = clampByte(iceB * (1 - tholin) + tholinB * tholin);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, true, anisotropy);
}
