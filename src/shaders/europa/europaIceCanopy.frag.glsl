uniform float uTime;
uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarFade;
uniform float uFlashlightOn;
uniform vec3 uFlashlightPos;
uniform vec3 uFlashlightDir;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vCrackLight;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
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
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

float computeSonar(vec3 wp) {
  if (uSonarFade <= 0.001) return 0.0;
  float d = length(wp - uSonarOrigin);
  float delta = abs(d - uSonarRadius);
  float front = exp(-(delta * delta) / 22.0);
  float contour = 1.0 - smoothstep(0.05, 0.22, abs(fract(wp.y * 0.45) - 0.5));
  float gridX = 1.0 - smoothstep(0.03, 0.14, abs(fract(wp.x * 0.18) - 0.5));
  float gridZ = 1.0 - smoothstep(0.03, 0.14, abs(fract(wp.z * 0.18) - 0.5));
  float grid = max(contour, max(gridX, gridZ) * 0.65);
  return (front * (0.35 + 1.55 * grid) + exp(-max(0.0, uSonarRadius - d) * 0.065) * grid * 0.28) * uSonarFade;
}

void main() {
  vec2 p = vWorldPos.xz;
  float n1 = fbm(p * 0.18);
  float eps = 0.16;
  float nx = fbm((p + vec2(eps, 0.0)) * 0.18);
  float nz = fbm((p + vec2(0.0, eps)) * 0.18);

  vec3 N = safeNorm(vApproxNormal + vec3((n1 - nx) * 2.2, 0.0, (n1 - nz) * 2.2));
  vec3 V = safeNorm(cameraPosition - vWorldPos);

  vec3 iceCol = mix(vec3(0.05, 0.14, 0.24), vec3(0.18, 0.52, 0.72), n1);

  // Translucent cyan skylight filtering through thin overhead cracks
  float crackSafe = clamp(vCrackLight, 0.0, 1.0);
  float crackCore = pow(max(crackSafe, 0.0001), 2.2) * (0.7 + 0.3 * sin(uTime * 0.6 + p.x * 0.1));
  vec3 crackGlow = vec3(0.24, 0.88, 1.28) * crackCore * 1.35;

  // Flashlight specular & diffuse illumination when looking up at the ceiling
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
    float spec = pow(max(dot(N, H), 0.0001), 36.0) * 0.55;
    spotCol = vec3(0.75, 0.94, 1.08) * cone * atten * (diff * 1.45 + spec) * 2.0;
  }

  vec3 col = iceCol * (0.38 + 0.62 * max(dot(N, vec3(0.0, -1.0, 0.0)), 0.0)) + crackGlow + spotCol;

  float camDist = length(cameraPosition - vWorldPos);
  float fog = clamp(1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist), 0.0, 1.0);
  col = mix(col, uFogColor + vec3(0.04, 0.14, 0.22) * crackCore * 0.5, fog);

  // Sonar contour illumination pierces deep-ocean fog
  float sonar = computeSonar(vWorldPos);
  col += vec3(0.18, 1.25, 1.65) * sonar * (0.45 + 0.55 * (1.0 - fog * 0.45));

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(5.0)), 1.0);
}
