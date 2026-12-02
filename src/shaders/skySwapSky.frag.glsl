uniform sampler2D uMilkyWayMap;
uniform float uHasMilkyWay;
uniform vec3 uBodyDir;
uniform vec3 uBodyGlowColor;
uniform float uBodyGlowStrength;
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.13, 0.19, 0.27));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -0.1, 1.0);

  // Deep midnight sky -> soft coastal atmospheric horizon glow
  vec3 zenith = vec3(0.006, 0.011, 0.028);
  vec3 horizon = vec3(0.042, 0.084, 0.155);
  float horizonGrad = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.4);
  vec3 col = mix(zenith, horizon, horizonGrad);

  // Soft Milky Way band above the coastal haze
  if (uHasMilkyWay > 0.5 && dir.y > 0.0) {
    vec3 milky = texture2D(uMilkyWayMap, vUv).rgb;
    float milkyFade = smoothstep(0.02, 0.32, dir.y);
    col += milky * milkyFade * 0.16;
  }

  // Subtle twinkling night stars
  if (dir.y > 0.02) {
    vec3 cell = floor(dir * 260.0);
    float rnd = hash3(cell);
    if (rnd > 0.9935) {
      float starFade = smoothstep(0.02, 0.25, dir.y);
      float twinkle = 0.72 + 0.28 * sin(uTime * (2.5 + rnd * 5.0) + rnd * 120.0);
      float mag = smoothstep(0.9935, 0.9998, rnd);
      col += vec3(0.84, 0.91, 1.0) * mag * twinkle * starFade * 0.85;
    }
  }

  // Soft planet-shine scattering in the night haze around the celestial body
  vec3 bDir = normalize(uBodyDir);
  float bodyDot = max(dot(dir, bDir), 0.0);
  float aura = pow(bodyDot, 4.5) * 0.34 + pow(bodyDot, 16.0) * 0.26;
  col += uBodyGlowColor * aura * uBodyGlowStrength * (0.45 + 0.55 * horizonGrad);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
