uniform float uTime;
uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarFade;
uniform float uFlashlightOn;
uniform vec3 uFlashlightPos;
uniform vec3 uFlashlightDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uVentPos0;
uniform vec3 uVentPos1;
uniform vec3 uVentPos2;
uniform vec3 uAnomaly0;
uniform vec3 uAnomaly1;
uniform vec3 uAnomaly2;

varying vec3 vWorldPos;
varying vec3 vApproxNormal;

float hash21(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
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
    p *= 2.08;
    a *= 0.5;
  }
  return v;
}

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

float causticLayer(vec2 p, float t) {
  vec2 uv1 = p * 0.14 + vec2(t * 0.07, -t * 0.05);
  vec2 uv2 = p * 0.19 + vec2(-t * 0.06, t * 0.08);
  float c1 = 1.0 - abs(sin(uv1.x * 3.1 + sin(uv1.y * 2.7)) * cos(uv1.y * 3.3 - cos(uv1.x * 2.5)));
  float c2 = 1.0 - abs(sin(uv2.x * 2.9 - cos(uv2.y * 3.2)) * cos(uv2.y * 2.6 + sin(uv2.x * 3.0)));
  return pow(max(clamp(min(c1, c2), 0.0, 1.0), 0.0001), 5.0);
}

float ventWarmth(vec3 wp, vec3 vp) {
  float d = length(wp.xz - vp.xz);
  return exp(-d * d * 0.018);
}

float anomalyBeacon(vec3 wp, vec3 ap, float rSonar, float fade) {
  if (fade <= 0.001) return 0.0;
  float dA = length(wp.xz - ap.xz);
  float swept = smoothstep(rSonar + 6.0, rSonar - 14.0, length(ap - uSonarOrigin));
  float dr = dA - 4.2;
  float ring = exp(-(dr * dr) * 1.4) + exp(-dA * 0.35) * 0.55;
  return ring * swept * fade;
}

void main() {
  vec2 p = vWorldPos.xz;
  float rockNoise = fbm(p * 0.25);
  float eps = 0.15;
  float nx = fbm((p + vec2(eps, 0.0)) * 0.25);
  float nz = fbm((p + vec2(0.0, eps)) * 0.25);
  vec3 N = safeNorm(vApproxNormal + vec3((rockNoise - nx) * 2.4, 0.0, (rockNoise - nz) * 2.4));
  vec3 V = safeNorm(cameraPosition - vWorldPos);

  vec3 basalt = mix(vec3(0.025, 0.036, 0.052), vec3(0.078, 0.095, 0.118), rockNoise);
  float mineralDust = smoothstep(0.55, 0.85, fbm(p * 0.55 + vec2(8.1, -3.4)));
  basalt = mix(basalt, vec3(0.14, 0.095, 0.065), mineralDust * 0.45);

  // Overhead faint ice-crack skylight + dancing caustics in center canyon
  float canyonMask = 1.0 - smoothstep(18.0, 75.0, length(p));
  float caustic = causticLayer(p, uTime) * (0.28 + 0.72 * canyonMask);
  vec3 skylight = vec3(0.03, 0.11, 0.18) * max(N.y, 0.1) + vec3(0.14, 0.48, 0.68) * caustic * 0.55;

  // Warm orange-amber hydrothermal floor radiance around nearby smokers
  float vWarm = ventWarmth(vWorldPos, uVentPos0) + ventWarmth(vWorldPos, uVentPos1) + ventWarmth(vWorldPos, uVentPos2);
  float pulse = 0.86 + 0.14 * sin(uTime * 3.1 + p.x * 0.2);
  vec3 ventLight = vec3(1.55, 0.52, 0.14) * clamp(vWarm, 0.0, 1.5) * pulse * 0.48;

  // Dual volumetric flashlight surface bounce + wet rock specular
  vec3 spotCol = vec3(0.0);
  if (uFlashlightOn > 0.5) {
    vec3 toFrag = vWorldPos - uFlashlightPos;
    float dSpot = length(toFrag);
    vec3 dirToFrag = toFrag / max(dSpot, 0.001);
    float cosTheta = dot(dirToFrag, safeNorm(uFlashlightDir));
    float cone = smoothstep(0.76, 0.96, cosTheta);
    float atten = 1.0 / (1.0 + 0.0016 * dSpot * dSpot);
    float diff = max(dot(N, -dirToFrag), 0.0);
    vec3 H = safeNorm(-dirToFrag + V);
    float spec = pow(max(dot(N, H), 0.0001), 42.0) * 0.52;
    spotCol = vec3(0.88, 0.96, 1.06) * cone * atten * (basalt * diff * 4.8 + vec3(spec)) * 2.0;
  }

  vec3 col = basalt * (0.45 + skylight * 2.8) + ventLight + spotCol;

  float camDist = length(cameraPosition - vWorldPos);
  float fog = clamp(1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist), 0.0, 1.0);
  col = mix(col, uFogColor, fog);

  // 3D Active Sonar topographic contours + hidden anomaly signature rings
  if (uSonarFade > 0.001) {
    float sDist = length(vWorldPos - uSonarOrigin);
    float delta = abs(sDist - uSonarRadius);
    float waveFront = exp(-(delta * delta) / 20.0);
    float topoLine = 1.0 - smoothstep(0.04, 0.18, abs(fract(vWorldPos.y * 0.55) - 0.5));
    float wireX = 1.0 - smoothstep(0.025, 0.12, abs(fract(vWorldPos.x * 0.2) - 0.5));
    float wireZ = 1.0 - smoothstep(0.025, 0.12, abs(fract(vWorldPos.z * 0.2) - 0.5));
    float lines = max(topoLine, max(wireX, wireZ) * 0.55);
    float trailMask = exp(-max(0.0, uSonarRadius - sDist) * 0.065);
    float sonar = (waveFront * (0.35 + 1.6 * lines) + trailMask * lines * 0.34) * uSonarFade;
    col += vec3(0.16, 1.22, 1.65) * sonar;

    float anom = anomalyBeacon(vWorldPos, uAnomaly0, uSonarRadius, uSonarFade)
               + anomalyBeacon(vWorldPos, uAnomaly1, uSonarRadius, uSonarFade)
               + anomalyBeacon(vWorldPos, uAnomaly2, uSonarRadius, uSonarFade);
    col += vec3(1.65, 0.78, 0.20) * anom * 1.3;
  }

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(5.0)), 1.0);
}
