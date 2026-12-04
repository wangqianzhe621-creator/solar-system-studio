uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uJupiterDir;
uniform vec3 uCryobotPos;
uniform float uMeltIntensity;

varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vTroughMask;
varying float vPlateTilt;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.07;
    a *= 0.5;
  }
  return v;
}

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

float fracturedIceDetail(vec2 p, out float seamMask) {
  // Sharp angular crack striations & frost granulation (not curved pink veins)
  float f1 = fbm(p * 0.45);
  float f2 = fbm(p * 1.9 + vec2(f1 * 0.65));
  float s1 = max(1.0 - abs(sin(p.x * 0.52 + p.y * 0.18 + (f1 - 0.5) * 1.6)), 0.0);
  float s2 = max(1.0 - abs(sin(p.x * 0.15 - p.y * 0.68 + (f2 - 0.5) * 1.2)), 0.0);
  seamMask = clamp(pow(max(s1, 0.0001), 16.0) * 0.65 + pow(max(s2, 0.0001), 18.0) * 0.55, 0.0, 1.0);
  return f1 * 0.25 + f2 * 0.18 - seamMask * 0.14;
}

void main() {
  vec2 p = vWorldPos.xz;
  float seamMask = 0.0;
  float h0 = fracturedIceDetail(p, seamMask);

  float eps = 0.07;
  float uSeam = 0.0;
  float hx = fracturedIceDetail(p + vec2(eps, 0.0), uSeam);
  float hz = fracturedIceDetail(p + vec2(0.0, eps), uSeam);
  vec3 microN = safeNorm(vec3((h0 - hx) * 2.4, 1.0, (h0 - hz) * 2.4));
  vec3 N = safeNorm(vApproxNormal + vec3(microN.x, 0.0, microN.z) * 0.62);

  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 sunL = safeNorm(uSunDir);
  vec3 jupL = safeNorm(uJupiterDir);

  float grain = fbm(p * 1.35 + vec2(9.1, -4.3));
  float frost = fbm(p * 6.5);

  // Cold high-albedo water-ice palette (glacial blue-grey shadows, crisp snow-white ridges)
  vec3 glacierIce = mix(vec3(0.48, 0.57, 0.66), vec3(0.84, 0.89, 0.94), clamp(grain * 0.65 + frost * 0.35 + vPlateTilt * 0.15, 0.0, 1.0));

  // Muted dark ochre-umber Tholin salt concentrated inside tectonic trough floors & thin seam fractures
  float mineralDust = clamp(vTroughMask * 0.92 + seamMask * 0.35, 0.0, 1.0);
  vec3 tholin = mix(vec3(0.14, 0.095, 0.075), vec3(0.32, 0.19, 0.12), grain);
  vec3 albedo = mix(glacierIce, tholin, mineralDust);

  // Wet-slush borehole rim strictly within ~1.4m of the Cryobot thermal drill tip
  float distBot = length(vWorldPos.xz - uCryobotPos.xz);
  float boreSlush = 1.0 - smoothstep(0.65, 1.85, distBot);
  albedo = mix(albedo, vec3(0.05, 0.08, 0.12), boreSlush * 0.78);

  // Harsh vacuum grazing solar lighting with deep cold shadows
  float sunNdotL = dot(N, sunL);
  float sunDiff = max(sunNdotL, 0.0);
  float terminatorShadow = smoothstep(-0.04, 0.14, sunNdotL);
  vec3 solarLight = vec3(1.02, 1.01, 0.98) * sunDiff * (0.35 + 0.65 * terminatorShadow) * 1.08;

  // Very subtle warm Jupitershine strictly visible on shadowed ice faces toward Jupiter
  float jupDiff = max(dot(N, jupL), 0.0);
  vec3 jupiterBounce = vec3(0.72, 0.44, 0.24) * jupDiff * 0.11;

  // Cold crystalline ice specular glint (smooth micro-facet highlight, zero grid squares)
  vec3 HSun = safeNorm(sunL + V);
  float gloss = mix(72.0, 16.0, mineralDust);
  float spec = pow(max(dot(N, HSun), 0.0001), gloss) * mix(0.45, 0.04, mineralDust);
  float microGlint = pow(max(dot(N, HSun), 0.0001), 220.0) * sunDiff * (1.0 - mineralDust) * 0.45;

  // Localized subtle orange thermal bounce inside Cryobot melt bore (never blooms over plain)
  float meltGlow = exp(-(distBot * distBot) * 1.15) * (0.28 + 0.65 * uMeltIntensity);
  vec3 thermalCol = vec3(1.25, 0.36, 0.07) * meltGlow;

  vec3 vacuumAmbient = vec3(0.012, 0.020, 0.036);
  vec3 col = albedo * (vacuumAmbient + solarLight + jupiterBounce) +
             vec3(0.95, 0.98, 1.05) * (spec + microGlint) +
             thermalCol;

  // Distant horizon blends cleanly into black vacuum sky
  float horizonDist = length(vWorldPos.xz);
  float farFade = 1.0 - smoothstep(195.0, 255.0, horizonDist);
  col = mix(vec3(0.004, 0.006, 0.012), col, farFade);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.5)), 1.0);
}
