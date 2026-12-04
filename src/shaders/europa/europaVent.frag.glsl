uniform float uTime;
uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarFade;
uniform float uFlashlightOn;
uniform vec3 uFlashlightPos;
uniform vec3 uFlashlightDir;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vHeightFrac;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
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

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);

  float crackTex = noise2(vec2(vUv.x * 14.0, vHeightFrac * 18.0));
  float veinSignal = smoothstep(0.62, 0.88, crackTex) * smoothstep(0.1, 0.95, vHeightFrac);
  float throatGlow = smoothstep(0.72, 1.0, vHeightFrac);
  float pulse = 0.78 + 0.22 * sin(uTime * 3.4 + vWorldPos.x * 0.4 + vWorldPos.y * 0.5);

  vec3 rockCol = mix(vec3(0.03, 0.035, 0.045), vec3(0.13, 0.09, 0.065), crackTex);

  // Molten mineral fissures & superheated chimney throat
  vec3 magmaCol = mix(vec3(1.65, 0.38, 0.06), vec3(2.45, 1.35, 0.28), throatGlow);
  vec3 emissive = magmaCol * (veinSignal * 0.9 + throatGlow * 1.35) * pulse;

  // Flashlight surface reaction
  vec3 spotCol = vec3(0.0);
  if (uFlashlightOn > 0.5) {
    vec3 toFrag = vWorldPos - uFlashlightPos;
    float dSpot = length(toFrag);
    vec3 dirToFrag = toFrag / max(dSpot, 0.001);
    float cosTheta = dot(dirToFrag, safeNorm(uFlashlightDir));
    float cone = smoothstep(0.76, 0.96, cosTheta);
    float atten = 1.0 / (1.0 + 0.0016 * dSpot * dSpot);
    float diff = max(dot(N, -dirToFrag), 0.0);
    spotCol = vec3(0.86, 0.95, 1.05) * cone * atten * (rockCol * 4.5 * diff + 0.14) * 2.0;
  }

  vec3 col = rockCol * 0.55 + spotCol + emissive;

  float camDist = length(cameraPosition - vWorldPos);
  float fog = clamp(1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist), 0.0, 1.0);
  col = mix(col, uFogColor, fog) + emissive * (1.0 - fog * 0.45) * 0.36;

  // Sonar contour highlights vents across distant abyss
  if (uSonarFade > 0.001) {
    float sDist = length(vWorldPos - uSonarOrigin);
    float delta = abs(sDist - uSonarRadius);
    float waveFront = exp(-(delta * delta) / 18.0);
    float ring = 1.0 - smoothstep(0.05, 0.22, abs(fract(vWorldPos.y * 0.65) - 0.5));
    float sonar = (waveFront * (0.45 + 1.4 * ring) + exp(-max(0.0, uSonarRadius - sDist) * 0.06) * ring * 0.4) * uSonarFade;
    col += vec3(0.24, 1.32, 1.72) * sonar;
  }

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(5.0)), 1.0);
}
