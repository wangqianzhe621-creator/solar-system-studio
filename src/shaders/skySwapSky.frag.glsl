uniform sampler2D uMilkyWayMap;
uniform float uHasMilkyWay;
uniform vec3 uBodyDir;
uniform vec3 uBodyGlowColor;
uniform float uBodyGlowStrength;
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldDir;

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec3 starColorFromTemp(float t) {
  vec3 hotBlue = vec3(0.68, 0.82, 1.00);
  vec3 pureWhite = vec3(0.96, 0.97, 1.00);
  vec3 warmGold = vec3(1.00, 0.90, 0.72);
  vec3 coolAmber = vec3(1.00, 0.72, 0.48);
  vec3 c = mix(hotBlue, pureWhite, smoothstep(0.0, 0.45, t));
  c = mix(c, warmGold, smoothstep(0.45, 0.82, t));
  return mix(c, coolAmber, smoothstep(0.82, 1.0, t));
}

vec3 evalStarLayer(vec3 dir, float scale, float threshold, float maxBright, float allowSpikes) {
  vec3 p = dir * scale;
  vec3 cell = floor(p);
  vec3 f = fract(p);
  vec3 rnd = hash33(cell);
  if (rnd.x < threshold) return vec3(0.0);

  vec3 starPos = 0.22 + 0.56 * hash33(cell + 17.31);
  vec3 delta = f - starPos;
  float dist = length(delta) * 2.1;

  float mag = smoothstep(threshold, 0.9999, rnd.x);
  float twinkle = 0.82 + 0.18 * sin(uTime * (1.8 + rnd.z * 3.8) + rnd.y * 90.0);
  float core = exp(-dist * dist * (20.0 + 18.0 * (1.0 - mag)));

  float spike = 0.0;
  if (allowSpikes > 0.5 && mag > 0.76) {
    float sx = exp(-abs(delta.x) * 48.0) * exp(-abs(delta.y) * 9.0) * exp(-abs(delta.z) * 9.0);
    float sy = exp(-abs(delta.y) * 48.0) * exp(-abs(delta.x) * 9.0) * exp(-abs(delta.z) * 9.0);
    spike = (sx + sy) * 0.45;
  }

  vec3 sCol = starColorFromTemp(rnd.y);
  return sCol * (core + spike) * pow(mag, 1.35) * maxBright * twinkle;
}

void main() {
  vec3 dir = normalize(vWorldDir);

  // Deep midnight sky -> soft dark marine horizon glow
  vec3 zenith = vec3(0.0035, 0.007, 0.020);
  vec3 horizon = vec3(0.024, 0.052, 0.106);
  float horizonGrad = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.6);
  vec3 col = mix(zenith, horizon, horizonGrad);

  // High-contrast Milky Way galactic core & dust lanes above marine haze
  if (uHasMilkyWay > 0.5 && dir.y > -0.02) {
    vec3 milky = texture2D(uMilkyWayMap, vUv).rgb;
    float lum = dot(milky, vec3(0.299, 0.587, 0.114));
    float milkyContrast = pow(smoothstep(0.06, 0.85, lum), 1.45);
    float milkyFade = smoothstep(0.02, 0.34, dir.y);
    vec3 milkyTint = mix(vec3(0.26, 0.36, 0.62), vec3(0.92, 0.78, 0.64), smoothstep(0.2, 0.75, lum));
    col += milky * milkyTint * milkyContrast * milkyFade * 0.36;
  }

  // Sub-pixel crisp multi-layer starfield
  if (dir.y > 0.01) {
    float horizExt = smoothstep(0.01, 0.24, dir.y);
    vec3 stars = vec3(0.0);
    stars += evalStarLayer(dir, 110.0, 0.88, 1.85, 1.0);
    stars += evalStarLayer(dir, 235.0, 0.78, 0.95, 0.0);
    stars += evalStarLayer(dir, 460.0, 0.68, 0.42, 0.0);
    col += stars * horizExt;
  }

  // Soft planet-shine scattering in Earth's night haze
  vec3 bDir = normalize(uBodyDir);
  float bodyDot = max(dot(dir, bDir), 0.0);
  float aura = pow(bodyDot, 4.0) * 0.28 + pow(bodyDot, 14.0) * 0.22;
  col += uBodyGlowColor * aura * uBodyGlowStrength * (0.45 + 0.55 * horizonGrad);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
