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
uniform float uAberration;
uniform float uMaxSteps;
uniform sampler2D uMilkyWayMap;
uniform float uHasMilkyWay;

varying vec2 vUv;

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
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

vec3 sampleBackgroundSky(vec3 dir) {
  vec3 d = normalize(dir);
  float u = atan(d.z, d.x) / TWO_PI + 0.5;
  float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;

  vec3 col = vec3(0.003, 0.005, 0.013);
  if (uHasMilkyWay > 0.5) {
    vec3 mw = texture2D(uMilkyWayMap, vec2(u, v)).rgb;
    float lum = dot(mw, vec3(0.299, 0.587, 0.114));
    col += mw * (0.24 + 0.45 * smoothstep(0.15, 0.85, lum));
  }

  // Crisp multi-scale stars bent naturally into Einstein rings around the black hole
  vec3 cell1 = floor(d * 180.0);
  vec3 f1 = fract(d * 180.0) - 0.5;
  float r1 = hash31(cell1);
  if (r1 > 0.968) {
    float sDist = length(f1);
    float mag = smoothstep(0.968, 0.9995, r1);
    float star = exp(-sDist * sDist * 45.0) * mag * 2.0;
    vec3 tint = mix(vec3(0.70, 0.84, 1.0), vec3(1.0, 0.86, 0.66), hash31(cell1 + 9.2));
    col += tint * star;
  }

  vec3 cell2 = floor(d * 380.0);
  vec3 f2 = fract(d * 380.0) - 0.5;
  float r2 = hash31(cell2 + 4.7);
  if (r2 > 0.974) {
    float sDist = length(f2);
    float star = exp(-sDist * sDist * 50.0) * smoothstep(0.974, 0.9999, r2) * 0.95;
    col += vec3(0.90, 0.94, 1.0) * star;
  }

  if (uAberration > 0.01) {
    col *= mix(vec3(1.0), vec3(0.72, 0.95, 1.45), uAberration * 0.75);
  }
  return col;
}

vec3 blackbodyRamp(float t) {
  vec3 deepRed = vec3(0.42, 0.06, 0.015);
  vec3 fieryOrange = vec3(1.05, 0.34, 0.05);
  vec3 goldWhite = vec3(1.42, 0.95, 0.42);
  vec3 hotBlueWhite = vec3(1.35, 1.58, 2.05);

  vec3 c = mix(deepRed, fieryOrange, smoothstep(0.0, 0.36, t));
  c = mix(c, goldWhite, smoothstep(0.36, 0.74, t));
  return mix(c, hotBlueWhite, smoothstep(0.74, 1.0, t));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 rayDir = normalize(
    uCamForward +
      (ndc.x * uAspect * uTanHalfFov) * uCamRight +
      (ndc.y * uTanHalfFov) * uCamUp
  );

  if (uAberration > 0.001) {
    vec3 awayFromBh = normalize(uCamPos);
    rayDir = normalize(mix(rayDir, awayFromBh, -uAberration * 0.42));
  }

  vec3 pos = uCamPos;
  vec3 dir = rayDir;

  float rHorizon = mix(1.0, 0.86, uSpin * 0.35);
  float rInner = mix(2.25, 1.48, uSpin);
  float rOuter = 7.2;

  // Constant of motion h^2 = |pos x dir|^2 for Schwarzschild null geodesics
  vec3 angMom = cross(pos, dir);
  float h2 = dot(angMom, angMom);

  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  bool hitHorizon = false;
  float minR = length(pos);

  float jitter = 0.85 + 0.30 * hash12(gl_FragCoord.xy + fract(uTime) * 31.7);
  int maxStepsInt = int(uMaxSteps);

  for (int i = 0; i < 160; i++) {
    if (i >= maxStepsInt || transmittance < 0.015) break;

    float r = length(pos);
    minR = min(minR, r);

    if (r < rHorizon) {
      hitHorizon = true;
      break;
    }
    if (r > 32.0 && dot(pos, dir) > 0.0) {
      break;
    }

    float baseDt = clamp(r * 0.135 - 0.055, 0.030, 0.68);
    float diskSlab = 0.18 + max(0.0, r - rInner) * 0.028;
    float eqProximity = abs(pos.y);
    float dt = baseDt;
    if (eqProximity < diskSlab * 3.5 && r < rOuter + 1.5) {
      dt = min(dt, max(0.028, eqProximity * 0.36 + 0.024));
    }
    if (r < 2.6) {
      dt = min(dt, max(0.024, (r - rHorizon) * 0.16 + 0.018));
    }
    if (i == 0) {
      dt *= jitter;
    }

    float r2 = r * r;
    float r5 = r2 * r2 * r;
    vec3 accGR = -1.5 * h2 * pos / max(r5, 1e-4);
    vec3 kerrDrag = cross(vec3(0.0, 1.0, 0.0), dir) * (uSpin * 0.28 / max(r2 * r, 1e-3));

    vec3 nextDir = normalize(dir + (accGR + kerrDrag) * dt);
    vec3 midDir = normalize(dir + nextDir);
    vec3 nextPos = pos + midDir * dt;

    // Sample volumetric turbulent accretion disk
    float rMid = length(nextPos);
    float midSlab = 0.13 + max(0.0, rMid - rInner) * 0.024;
    if (rMid > rInner * 0.94 && rMid < rOuter && abs(nextPos.y) < midSlab) {
      float vertProfile = exp(-pow(nextPos.y / (midSlab * 0.48), 2.0));
      float radFade = smoothstep(rInner * 0.94, rInner + 0.42, rMid) * (1.0 - smoothstep(rOuter - 1.8, rOuter, rMid));

      float omega = 1.9 / pow(max(rMid, 0.8), 1.35);
      float spiralAngle = atan(nextPos.z, nextPos.x) - uTime * omega * (0.45 + uSpin * 0.55) - rMid * 1.45;
      vec3 sampleCoord = vec3(cos(spiralAngle) * rMid * 1.05, nextPos.y * 4.2, sin(spiralAngle) * rMid * 1.05);
      float turb = fbmDisk(sampleCoord);
      float rings = 0.55 + 0.45 * sin(rMid * 11.0 + turb * 4.2);
      float plasma = clamp(turb * 0.82 + rings * 0.34, 0.0, 1.0);

      float tempNorm = clamp(1.0 - (rMid - rInner) / max(0.5, rOuter - rInner), 0.0, 1.0);
      vec3 diskCol = blackbodyRamp(pow(tempNorm, 0.78)) * (0.50 + 0.95 * plasma);

      // Relativistic Doppler Beaming (approaching side blue-white bright, receding side dim crimson-orange)
      vec3 velDir = normalize(vec3(-nextPos.z, 0.0, nextPos.x) + vec3(1e-5, 0.0, 0.0));
      float beta = clamp(0.60 * sqrt(1.5 / max(rMid, 1.05)) + uSpin * 0.08, 0.12, 0.75);
      float gammaInv = sqrt(max(0.05, 1.0 - beta * beta));
      float cosAlpha = dot(velDir, -midDir);
      float doppler = gammaInv / max(0.28, 1.0 - beta * cosAlpha);

      float beaming = clamp(pow(doppler, 2.05), 0.18, 2.75);
      diskCol *= mix(
        vec3(1.22, 0.36, 0.14),
        vec3(0.74, 0.96, 1.38),
        smoothstep(0.62, 1.48, doppler)
      );

      float density = vertProfile * radFade * (0.35 + 0.90 * plasma) * uDiskDensity;
      float alpha = 1.0 - exp(-density * dt * 2.45);

      accum += transmittance * diskCol * beaming * alpha * 0.82;
      transmittance *= (1.0 - alpha * 0.88);
    }

    // Optional relativistic polar synchrotron plasma jets along +/- Y
    if (uShowJets > 0.5) {
      float absY = abs(nextPos.y);
      if (absY > 0.9 && absY < 14.5) {
        float coneR = 0.24 + absY * 0.16;
        float rXz = length(nextPos.xz);
        if (rXz < coneR) {
          float radialCore = pow(max(0.0, 1.0 - rXz / coneR), 1.9);
          float axialMask = smoothstep(0.9, 2.4, absY) * (1.0 - smoothstep(7.5, 14.5, absY));
          float helixAngle = atan(nextPos.z, nextPos.x) + absY * 1.7 - uTime * 4.2;
          float jetNoise = noise3(vec3(cos(helixAngle) * 2.2, absY * 0.85 - uTime * 4.8, sin(helixAngle) * 2.2));
          float jetAlpha = radialCore * axialMask * (0.45 + 0.85 * jetNoise) * dt * 0.88;
          vec3 jetCol = mix(vec3(0.45, 0.30, 1.55), vec3(0.55, 0.96, 2.15), radialCore);
          accum += transmittance * jetCol * jetAlpha * 1.15;
        }
      }
    }

    pos = nextPos;
    dir = nextDir;
  }

  // Razor-sharp Photon Ring ONLY on rays that skimmed outside the event horizon (keeps shadow pitch-black!)
  if (!hitHorizon) {
    float photonRim = exp(-pow((minR - rHorizon * 1.08) / 0.085, 2.0));
    accum += transmittance * vec3(1.85, 1.38, 0.82) * photonRim * (0.65 + 0.35 * uDiskDensity);
  }

  vec3 bgCol = hitHorizon ? vec3(0.0) : sampleBackgroundSky(dir);
  vec3 finalCol = accum + transmittance * bgCol;

  gl_FragColor = vec4(finalCol, 1.0);
}
