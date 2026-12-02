uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform float uAspect;
uniform float uTanHalfFov;
uniform float uTime;
uniform float uSpin;
uniform float uDiskDensity;
uniform float uShowJets;
uniform float uViewMode;
uniform float uPlungeProgress;
uniform float uMaxSteps;
uniform sampler2D uMilkyWayMap;
uniform float uHasMilkyWay;

varying vec2 vUv;

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;

// Interleaved Gradient Noise (static screen-space pattern, zero temporal flicker)
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbmDisk(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * noise3(p);
    p = p * 2.07 + vec3(3.1, -1.7, 2.4);
    amp *= 0.5;
  }
  return sum;
}

// Boyer-Lindquist / Kerr outer horizon & ISCO in units of r_s = 2M = 1.0 (M = 0.5)
float kerrHorizonRs(float aStar) {
  return 0.5 * (1.0 + sqrt(max(0.0, 1.0 - aStar * aStar)));
}

float kerrIscoRs(float aStar) {
  float a2 = aStar * aStar;
  float cbrt1m = pow(max(1e-6, 1.0 - a2), 1.0 / 3.0);
  float z1 = 1.0 + cbrt1m * (pow(1.0 + aStar, 1.0 / 3.0) + pow(max(1e-6, 1.0 - aStar), 1.0 / 3.0));
  float z2 = sqrt(3.0 * a2 + z1 * z1);
  return 0.5 * (3.0 + z2 - sqrt(max(0.0, (3.0 - z1) * (3.0 + z1 + 2.0 * z2))));
}

float kerrRadius(vec3 pos, float a) {
  float a2 = a * a;
  float R2 = dot(pos, pos) - a2;
  float r2 = max(1e-6, 0.5 * (R2 + sqrt(R2 * R2 + 4.0 * a2 * pos.y * pos.y)));
  return sqrt(r2);
}

// Exact Cartesian Kerr-Schild null geodesic derivatives (backward affine integration, spin along +Y)
void kerrDeriv(vec3 pos, vec3 p, float pt, float a, out vec3 dPos, out vec3 dP) {
  float r = kerrRadius(pos, a);
  float r2 = r * r;
  float a2 = a * a;
  float S = max(1e-6, r2 + a2);
  float D = max(1e-6, r2 * r2 + a2 * pos.y * pos.y);

  float f = (r2 * r) / D;
  vec3 l = vec3(
    (r * pos.x - a * pos.z) / S,
    pos.y / r,
    (r * pos.z + a * pos.x) / S
  );

  float Lp = -pt + dot(l, p);
  dPos = -p + f * Lp * l;

  vec3 gradR = (r / D) * vec3(r2 * pos.x, S * pos.y, r2 * pos.z);
  vec3 gradF =
    (r2 * (3.0 * a2 * pos.y * pos.y - r2 * r2) * gradR -
      vec3(0.0, 2.0 * a2 * r2 * r * pos.y, 0.0)) /
    (D * D);

  float A = pos.x * p.x + pos.z * p.z;
  float B = pos.x * p.z - pos.z * p.x;
  vec3 gradLpExp = vec3(
    (r * p.x + a * p.z) / S,
    p.y / r,
    (r * p.z - a * p.x) / S
  );
  float dLpDr = (A * (a2 - r2) - 2.0 * a * r * B) / (S * S) - (pos.y * p.y) / r2;
  vec3 gradLp = gradLpExp + dLpDr * gradR;

  dP = -0.5 * Lp * Lp * gradF - f * Lp * gradLp;
}

// Smooth physical Planckian blackbody chromaticity (Tanner Helland / Planck fit, normalized luminance)
vec3 blackbodyKelvin(float kelvin) {
  float k = clamp(kelvin, 900.0, 32000.0) / 100.0;
  float r, g, b;

  if (k <= 66.0) {
    r = 1.0;
    g = clamp(0.39008158 * log(max(1.0, k)) - 0.63184144, 0.0, 1.0);
  } else {
    float km = k - 60.0;
    r = clamp(1.29293619 * pow(km, -0.13320476), 0.0, 1.0);
    g = clamp(1.12989086 * pow(km, -0.07551485), 0.0, 1.0);
  }

  if (k >= 66.0) {
    b = 1.0;
  } else if (k <= 19.0) {
    b = 0.0;
  } else {
    b = clamp(0.54320679 * log(max(1.0, k - 10.0)) - 1.19625409, 0.0, 1.0);
  }

  // Deep crimson boost at ultra-low redshifted temperatures (< 2500 K)
  float coolFade = smoothstep(900.0, 2500.0, kelvin);
  vec3 col = mix(vec3(1.0, 0.10, 0.015), vec3(r, g, b), coolFade);

  // Vivid sapphire-blue tint at high relativistic blueshift (> 10000 K)
  float hotBlue = smoothstep(10000.0, 26000.0, kelvin);
  col = mix(col, vec3(0.42, 0.76, 1.38), hotBlue * 0.68);
  return max(col, vec3(0.0));
}

// Authentic Event Horizon Telescope afmhot false-color colormap for 1.3mm VLBI
vec3 ehtAfmhot(float x) {
  float t = clamp(x, 0.0, 1.0);
  vec3 c0 = vec3(0.0, 0.0, 0.0);
  vec3 c1 = vec3(0.52, 0.04, 0.0);
  vec3 c2 = vec3(0.96, 0.42, 0.04);
  vec3 c3 = vec3(1.0, 0.86, 0.36);
  vec3 c4 = vec3(1.0, 0.99, 0.92);
  vec3 col = mix(c0, c1, smoothstep(0.0, 0.25, t));
  col = mix(col, c2, smoothstep(0.25, 0.55, t));
  col = mix(col, c3, smoothstep(0.55, 0.84, t));
  return mix(col, c4, smoothstep(0.84, 1.0, t));
}

// Dual-phase periodic advection eliminates infinite radial shear Moire over long runs
float sampleDiskTurbulence(float rHit, float phi) {
  float omegaVis = 1.65 / pow(max(rHit, 0.65), 1.35);
  const float PERIOD = 9.0;
  float tNorm = uTime / PERIOD;
  float ph0 = fract(tNorm);
  float ph1 = fract(tNorm + 0.5);
  float w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  float w1 = 1.0 - w0;

  float a0 = phi - (ph0 - 0.5) * PERIOD * omegaVis * 0.45 - rHit * 1.45;
  float a1 = phi - (ph1 - 0.5) * PERIOD * omegaVis * 0.45 - rHit * 1.45;

  float n0 = fbmDisk(vec3(cos(a0) * rHit * 1.15, rHit * 0.35, sin(a0) * rHit * 1.15));
  float n1 = fbmDisk(vec3(cos(a1) * rHit * 1.15, rHit * 0.35 + 4.2, sin(a1) * rHit * 1.15));
  float turb = n0 * w0 + n1 * w1;

  float rings = 0.55 + 0.45 * sin(rHit * 10.5 + turb * 4.4);
  return clamp(turb * 0.78 + rings * 0.36, 0.0, 1.0);
}

vec3 sampleBackgroundSky(vec3 dir, float minR, float rPhoton, float gSky) {
  vec3 d = normalize(dir);
  float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;

  // Dual-branch atan sampling removes WebGL derivative wrap mipmap seam completely
  float uA = atan(d.z, d.x) / TWO_PI + 0.5;
  float uB = atan(-d.z, -d.x) / TWO_PI + 1.0;

  vec3 col = vec3(0.0025, 0.004, 0.011);
  if (uHasMilkyWay > 0.5) {
    vec3 mwA = texture2D(uMilkyWayMap, vec2(uA, v)).rgb;
    vec3 mwB = texture2D(uMilkyWayMap, vec2(uB, v)).rgb;
    vec3 mw = d.x >= 0.0 ? mwA : mwB;
    float lum = dot(mw, vec3(0.299, 0.587, 0.114));
    col += mw * (0.22 + 0.48 * smoothstep(0.14, 0.85, lum));
  }

  // Lensing flux magnification near the Einstein ring
  float lensMag = 1.0 + 1.85 * exp(-pow((minR - rPhoton) / 0.45, 2.0));

  vec3 cell1 = floor(d * 185.0);
  vec3 f1 = fract(d * 185.0) - 0.5;
  float r1 = hash31(cell1);
  if (r1 > 0.968) {
    float sDist = length(f1);
    float mag = smoothstep(0.968, 0.9995, r1);
    float star = exp(-sDist * sDist * 48.0) * mag * 2.1 * lensMag;
    vec3 tint = mix(vec3(0.70, 0.84, 1.0), vec3(1.0, 0.86, 0.66), hash31(cell1 + 9.2));
    col += tint * star;
  }

  vec3 cell2 = floor(d * 390.0);
  vec3 f2 = fract(d * 390.0) - 0.5;
  float r2 = hash31(cell2 + 4.7);
  if (r2 > 0.974) {
    float sDist = length(f2);
    float star = exp(-sDist * sDist * 52.0) * smoothstep(0.974, 0.9999, r2) * 0.95 * lensMag;
    col += vec3(0.90, 0.94, 1.0) * star;
  }

  // EHT observes at 230 GHz radio band where optical stars & Milky Way optical dust vanish
  if (uViewMode >= 1.5) {
    col *= 0.04;
  } else if (uPlungeProgress > 0.01) {
    // Relativistic blueshift & collimation shift during horizon infall
    vec3 skyShift = mix(vec3(1.0), vec3(0.68, 0.92, 1.48), clamp((gSky - 1.0) * 0.65, 0.0, 1.0));
    col *= skyShift * mix(1.0, clamp(pow(gSky, 1.35), 0.45, 2.8), uPlungeProgress);
  }
  return col;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rayDir = normalize(
    uCamForward +
      (ndc.x * uAspect * uTanHalfFov) * uCamRight +
      (ndc.y * uTanHalfFov) * uCamUp
  );

  float aStar = clamp(uSpin, 0.0, 0.998);
  float a = 0.5 * aStar;
  float rHorizon = kerrHorizonRs(aStar);
  float rIsco = kerrIscoRs(aStar);
  float rPeak = (49.0 / 36.0) * rIsco;
  float rOuter = 8.4;

  // Singularity-free Kerr-Schild Eulerian observer initialization (valid inside ergosphere & horizon)
  vec3 pos = uCamPos;
  float r0 = kerrRadius(pos, a);
  float r02 = r0 * r0;
  float a2 = a * a;
  float S0 = max(1e-6, r02 + a2);
  float D0 = max(1e-6, r02 * r02 + a2 * pos.y * pos.y);
  float f0 = (r02 * r0) / D0;
  vec3 l0 = vec3(
    (r0 * pos.x - a * pos.z) / S0,
    pos.y / r0,
    (r0 * pos.z + a * pos.x) / S0
  );
  float s0 = sqrt(1.0 + f0);
  float dl0 = dot(rayDir, l0);
  float pt = -(1.0 + f0 * dl0) / s0;
  vec3 p = -rayDir - (s0 - 1.0) * dl0 * l0;

  bool startedInside = (r0 <= rHorizon * 1.015);
  float rCapture = rHorizon * mix(1.024, 1.008, smoothstep(0.82, 0.998, aStar));
  float gSky = clamp(1.0 / max(0.14, -pt), 0.4, 3.0);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  bool hitHorizon = false;
  float minR = r0;
  float staticOffset = 0.92 + 0.16 * ign(gl_FragCoord.xy);
  int maxStepsInt = int(uMaxSteps);

  vec3 k1Pos = rayDir;
  vec3 k1P, k2Pos, k2P, k3Pos, k3P, k4Pos, k4P;

  for (int i = 0; i < 340; i++) {
    if (i >= maxStepsInt || transmittance < 0.015) break;

    float r = kerrRadius(pos, a);
    minR = min(minR, r);

    kerrDeriv(pos, p, pt, a, k1Pos, k1P);

    if (!startedInside) {
      if (r < rCapture || (r < rHorizon * 1.045 && i > 20 && abs(dot(pos, k1Pos)) < 0.04 * r)) {
        hitHorizon = true;
        break;
      }
    } else {
      if (
        r < 0.18 ||
        (r < a + 0.02 && abs(pos.y) < 0.08) ||
        (i > 4 && r < rHorizon * 0.72 && dot(pos, k1Pos) < 0.0)
      ) {
        hitHorizon = true;
        break;
      }
    }

    if (r > 36.0 && dot(pos, k1Pos) > 0.0) {
      break;
    }

    float vLen = max(0.25, length(k1Pos));
    float stepGeom = clamp(0.16 * max(0.1, r - rHorizon * 0.65), 0.022, 0.88);
    float absY = abs(pos.y);
    if (absY < 1.25 && r < rOuter + 1.5) {
      stepGeom = min(stepGeom, max(0.032, absY * 0.42 + 0.026));
    }
    if (r < 2.65) {
      stepGeom = min(stepGeom, max(0.016, abs(r - rHorizon) * 0.15 + 0.014));
    }
    if (i == 0) {
      stepGeom *= staticOffset;
    }
    float h = stepGeom / vLen;

    kerrDeriv(pos + 0.5 * h * k1Pos, p + 0.5 * h * k1P, pt, a, k2Pos, k2P);
    kerrDeriv(pos + 0.5 * h * k2Pos, p + 0.5 * h * k2P, pt, a, k3Pos, k3P);
    kerrDeriv(pos + h * k3Pos, p + h * k3P, pt, a, k4Pos, k4P);

    vec3 nextPos = pos + (h / 6.0) * (k1Pos + 2.0 * k2Pos + 2.0 * k3Pos + k4Pos);
    vec3 nextP = p + (h / 6.0) * (k1P + 2.0 * k2P + 2.0 * k3P + k4P);

    // Analytic equatorial plane intersection (resolves razor-thin n=1, n=2 photon sub-rings)
    if (pos.y * nextPos.y <= 0.0 && (abs(pos.y) + abs(nextPos.y) > 1e-6)) {
      float tHit = clamp(abs(pos.y) / max(1e-6, abs(pos.y - nextPos.y)), 0.0, 1.0);
      vec3 hitPos = mix(pos, nextPos, tHit);
      vec3 hitP = mix(p, nextP, tHit);
      float rHit = kerrRadius(hitPos, a);

      if (rHit >= rIsco * 0.97 && rHit <= rOuter) {
        // Exact Kerr Keplerian combined frequency shift g = g_grav * g_doppler
        float sqrtM = sqrt(0.5);
        float omegaK = sqrtM / (pow(rHit, 1.5) + a * sqrtM);
        float gtt = -(1.0 - 1.0 / rHit);
        float gtphi = -a / rHit;
        float gpp = rHit * rHit + a2 + (a2) / rHit;
        float denomU = max(1e-4, -gtt - 2.0 * gtphi * omegaK - gpp * omegaK * omegaK);
        float ut = inversesqrt(denomU);
        float pPhi = hitPos.z * hitP.x - hitPos.x * hitP.z;
        float nuEmit = max(0.05, -ut * (pt + omegaK * pPhi));
        float gShift = clamp(1.0 / nuEmit, 0.14, 3.8);

        // Exact Novikov-Thorne radial emissivity profile (peaks at 49/36 * rIsco)
        float innerFactor = max(0.0, 1.0 - sqrt(rIsco / max(rHit, rIsco)));
        float peakNorm = max(1e-4, (1.0 - sqrt(rIsco / rPeak)) / pow(rPeak, 3.0));
        float fluxNT = clamp((innerFactor / pow(rHit, 3.0)) / peakNorm, 0.0, 1.25);
        float tEmitNorm = pow(fluxNT, 0.25);

        float innerFade = smoothstep(rIsco * 0.97, rIsco * 1.12, rHit);
        float outerFade = 1.0 - smoothstep(rOuter - 2.3, rOuter, rHit);
        float phi = atan(hitPos.x, hitPos.z);
        float turb = sampleDiskTurbulence(rHit, phi);

        vec3 diskCol;
        float diskAlpha;

        if (uViewMode < 0.5) {
          // Mode 0: General Relativistic Physical (Optically Thick Thin Disk, Planckian Color, g^4)
          float tEmitK = mix(1400.0, 8600.0, clamp(tEmitNorm * (0.74 + 0.34 * turb), 0.0, 1.0));
          float tObsK = gShift * tEmitK;
          diskCol = blackbodyKelvin(tObsK);
          float rawBeam = pow(gShift, 3.75);
          // Preserve vivid blue-white chromaticity in AgX highlight shoulder while keeping crimson receding limb readable
          float bolometric = mix(0.032, 1.0, rawBeam / (1.0 + 0.35 * rawBeam)) * (0.28 + 0.34 * min(rawBeam, 18.0));
          float radiance = fluxNT * (0.55 + 0.92 * turb) * bolometric * (0.65 + 0.45 * uDiskDensity);
          diskCol *= radiance * 0.92;
          diskAlpha = clamp(innerFade * outerFade * (0.90 + 0.10 * turb) * min(1.35, 0.55 + 0.45 * uDiskDensity), 0.0, 0.994);
        } else if (uViewMode < 1.5) {
          // Mode 1: Cinema Gargantua (Interstellar golden-amber + lush moderated Doppler)
          float tEmitK = mix(1900.0, 5600.0, clamp(tEmitNorm * (0.76 + 0.32 * turb), 0.0, 1.0));
          float tObsK = mix(1.0, gShift, 0.55) * tEmitK;
          diskCol = blackbodyKelvin(tObsK);
          float beaming = clamp(pow(gShift, 2.2), 0.22, 3.4);
          float radiance = fluxNT * (0.52 + 0.95 * turb) * beaming * (0.7 + 0.45 * uDiskDensity);
          diskCol *= radiance * 1.32;
          diskAlpha = clamp(innerFade * outerFade * (0.64 + 0.32 * turb) * min(1.4, 0.5 + 0.5 * uDiskDensity), 0.0, 0.92);
        } else {
          // Mode 2: EHT 1.3mm VLBI (Optically thin synchrotron torus in afmhot radio false-color)
          float beaming = clamp(pow(gShift, 3.0), 0.14, 3.8);
          float radioFlux = clamp((fluxNT * 0.85 + 0.22 * innerFade) * (0.45 + 0.75 * turb) * beaming * 0.42 * (0.7 + 0.4 * uDiskDensity), 0.0, 1.25);
          diskCol = ehtAfmhot(radioFlux) * (0.65 + 1.35 * radioFlux);
          diskAlpha = clamp(innerFade * outerFade * (0.28 + 0.28 * turb) * min(1.5, 0.5 + 0.5 * uDiskDensity), 0.0, 0.62);
        }

        accum += transmittance * diskCol * diskAlpha;
        transmittance *= (1.0 - diskAlpha);
      }
    }

    // Subtle volumetric torus glow for Cinema (corona) and EHT (optically thin RIAF millimeter plasma)
    if (uViewMode >= 0.5) {
      float rNext = kerrRadius(nextPos, a);
      float slab = uViewMode >= 1.5 ? 0.58 : 0.16;
      if (rNext > rIsco * 0.92 && rNext < rOuter * 0.85 && abs(nextPos.y) < slab) {
        float vMask = exp(-pow(nextPos.y / (slab * 0.46), 2.0));
        float rMask = smoothstep(rIsco * 0.92, rIsco * 1.28, rNext) * (1.0 - smoothstep(rOuter * 0.52, rOuter * 0.85, rNext));
        float phiVol = atan(nextPos.x, nextPos.z);
        float turbVol = sampleDiskTurbulence(rNext, phiVol);
        vec3 progradeVel = normalize(vec3(nextPos.z, 0.0, -nextPos.x) + vec3(1e-5, 0.0, 0.0));
        float gApprox = clamp(1.0 / max(0.25, -pt - 0.52 * dot(progradeVel, -normalize(k1Pos))), 0.25, 2.8);

        if (uViewMode >= 1.5) {
          float volLum = clamp(vMask * rMask * (0.45 + 0.75 * turbVol) * pow(gApprox, 2.8) * 0.85, 0.0, 1.2);
          float aVol = 1.0 - exp(-vMask * rMask * (0.35 + 0.65 * turbVol) * stepGeom * 1.35 * uDiskDensity);
          accum += transmittance * ehtAfmhot(volLum) * 1.35 * aVol;
          transmittance *= (1.0 - aVol * 0.45);
        } else {
          float aCorona = vMask * rMask * (0.25 + 0.55 * turbVol) * stepGeom * 0.45 * uDiskDensity;
          vec3 coronaCol = blackbodyKelvin(4200.0 * mix(1.0, gApprox, 0.45)) * pow(gApprox, 1.6);
          accum += transmittance * coronaCol * aCorona * 0.55;
          transmittance *= (1.0 - min(0.35, aCorona * 0.5));
        }
      }
    }

    // Parabolic Blandford-Znajek relativistic jets along +/- Y with Doppler beaming asymmetry
    if (uShowJets > 0.5) {
      float absNextY = abs(nextPos.y);
      if (absNextY > rHorizon * 0.95 && absNextY < 16.5) {
        float jetR = 0.20 + 0.34 * pow(absNextY, 0.55);
        float rXz = length(nextPos.xz);
        if (rXz < jetR) {
          float radialCore = pow(max(0.0, 1.0 - rXz / jetR), 2.1);
          float axialMask = smoothstep(rHorizon * 0.95, rHorizon + 1.4, absNextY) * (1.0 - smoothstep(8.5, 16.5, absNextY));
          float helixAngle = atan(nextPos.z, nextPos.x) + absNextY * 1.6 - uTime * 3.8;
          float jetNoise = noise3(vec3(cos(helixAngle) * 2.1, absNextY * 0.9 - uTime * 4.5, sin(helixAngle) * 2.1));

          vec3 jetVelDir = vec3(0.0, nextPos.y >= 0.0 ? 1.0 : -1.0, 0.0);
          float betaJet = clamp(0.62 + 0.22 * aStar, 0.52, 0.86);
          float gammaInvJet = sqrt(1.0 - betaJet * betaJet);
          vec3 photonTravelDir = -normalize(k1Pos);
          float deltaJet = gammaInvJet / max(0.18, 1.0 - betaJet * dot(jetVelDir, photonTravelDir));
          float jetBeam = clamp(pow(deltaJet, 2.35), 0.08, 4.2);

          float jetAlpha = radialCore * axialMask * (0.38 + 0.82 * jetNoise) * stepGeom * 0.65;
          vec3 jetCol = uViewMode >= 1.5
            ? ehtAfmhot(clamp(radialCore * jetBeam * 0.52, 0.0, 1.0)) * 1.4
            : mix(vec3(0.38, 0.32, 1.45), vec3(0.58, 0.95, 2.15), radialCore) * jetBeam;
          accum += transmittance * jetCol * jetAlpha;
        }
      }
    }

    pos = nextPos;
    p = nextP;
  }

  // Capture any ray (inside or outside) that remained trapped near the black hole within step budget
  if (!hitHorizon && kerrRadius(pos, a) < 4.0) {
    hitHorizon = true;
  }

  float rPhotonAvg = mix(1.5, 1.18, aStar * 0.72);
  vec3 bgCol = hitHorizon ? vec3(0.0) : sampleBackgroundSky(normalize(k1Pos), minR, rPhotonAvg, gSky);
  vec3 finalCol = accum + transmittance * bgCol;

  gl_FragColor = vec4(finalCol, 1.0);
}
