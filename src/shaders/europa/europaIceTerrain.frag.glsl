uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uJupiterDir;
uniform vec3 uCryobotPos;
uniform float uMeltIntensity;

varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vCrackDepth;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float iceDetailHeight(vec2 p, out float microCrack) {
  float n1 = fbm(p * 0.24);
  float n2 = fbm(p * 0.85 + vec2(n1 * 1.4));
  float lineA = max(1.0 - abs(sin(p.x * 0.42 + p.y * 0.31 + n1 * 4.5)), 0.0);
  float lineB = max(1.0 - abs(sin(p.x * 0.28 - p.y * 0.53 + n2 * 4.2)), 0.0);
  microCrack = clamp(pow(max(lineA, 0.0001), 9.0) * 0.8 + pow(max(lineB, 0.0001), 11.0) * 0.7, 0.0, 1.0);
  return (n1 * 0.55 + n2 * 0.45) * 0.4 - microCrack * 0.22;
}

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

void main() {
  vec2 p = vWorldPos.xz;
  float microCrack = 0.0;
  float h0 = iceDetailHeight(p, microCrack);

  float eps = 0.09;
  float unusedCrack = 0.0;
  float hx = iceDetailHeight(p + vec2(eps, 0.0), unusedCrack);
  float hz = iceDetailHeight(p + vec2(0.0, eps), unusedCrack);
  vec3 microN = safeNorm(vec3((h0 - hx) * 1.85, 1.0, (h0 - hz) * 1.85));
  vec3 N = safeNorm(vApproxNormal + vec3(microN.x, 0.0, microN.z) * 0.72);

  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 sunL = safeNorm(uSunDir);
  vec3 jupL = safeNorm(uJupiterDir);

  float chaosNoise = fbm(p * 0.14 + vec2(4.2, -2.7));
  float tholinMask = clamp(vCrackDepth * 0.92 + microCrack * (0.55 + 0.45 * chaosNoise), 0.0, 1.0);

  vec3 cleanIce = mix(vec3(0.46, 0.64, 0.76), vec3(0.74, 0.84, 0.92), chaosNoise);
  vec3 tholinSalt = mix(vec3(0.28, 0.09, 0.055), vec3(0.52, 0.19, 0.10), fbm(p * 0.65));
  vec3 albedo = mix(cleanIce, tholinSalt, tholinMask);

  // Cold sharp solar key light + icy subsurface wrap
  float sunDiff = max(dot(N, sunL), 0.0);
  float wrapSss = clamp((dot(N, sunL) + 0.35) / 1.35, 0.0, 1.0);
  vec3 solarLight = vec3(0.88, 0.93, 1.02) * (sunDiff * 0.82 + pow(max(wrapSss, 0.0001), 2.0) * 0.18 * (1.0 - tholinMask));

  // Warm orange-amber Jupitershine reflected across the frozen plain
  float jupDiff = max(dot(N, jupL), 0.0);
  vec3 jupiterBounce = vec3(1.05, 0.48, 0.18) * (jupDiff * 0.34 + 0.06);

  // Specular ice sheen (matte on dusty Tholin salts)
  vec3 HSun = safeNorm(sunL + V);
  vec3 HJup = safeNorm(jupL + V);
  float gloss = mix(64.0, 14.0, tholinMask);
  float specSun = pow(max(dot(N, HSun), 0.0001), gloss) * mix(0.42, 0.06, tholinMask);
  float specJup = pow(max(dot(N, HJup), 0.0001), gloss * 0.7) * mix(0.28, 0.04, tholinMask);

  // Subtle rim Fresnel cyan scatter
  float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 3.2);
  vec3 rimGlow = vec3(0.20, 0.48, 0.72) * fresnel * 0.22 * (1.0 - tholinMask);

  // Cryobot molten orange thermal pool radiating gently under snow/ice crust
  float distBot = length(vWorldPos.xz - uCryobotPos.xz);
  float meltHalo = exp(-distBot * distBot * (0.48 - 0.22 * uMeltIntensity));
  float sssRadius = exp(-distBot * 0.55);
  vec3 thermalGlow =
    vec3(1.35, 0.44, 0.10) * meltHalo * (0.35 + 0.85 * uMeltIntensity) +
    vec3(0.75, 0.22, 0.05) * sssRadius * (0.12 + 0.28 * uMeltIntensity);

  vec3 ambient = vec3(0.032, 0.058, 0.10);
  vec3 col = albedo * (ambient + solarLight + jupiterBounce) +
             vec3(0.9, 0.95, 1.02) * specSun +
             vec3(1.05, 0.55, 0.22) * specJup +
             rimGlow +
             thermalGlow;

  // Subtle horizon fade into black vacuum
  float horizonDist = length(vWorldPos.xz);
  float farFade = 1.0 - smoothstep(62.0, 88.0, horizonDist);
  col = mix(vec3(0.010, 0.015, 0.028), col, farFade);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(4.5)), 1.0);
}
