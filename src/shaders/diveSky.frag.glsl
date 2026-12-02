uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uNadirColor;
uniform vec3 uSunDir;
uniform float uSunVisibility;
uniform float uStarVisibility;
uniform float uLightningFlash;
uniform vec3 uLightningDir;

varying vec3 vWorldDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = dir.y;

  vec3 col = h >= 0.0
    ? mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.72))
    : mix(uHorizonColor, uNadirColor, pow(clamp(-h, 0.0, 1.0), 0.8));

  // Faint high-altitude stars visible near zenith at shallow depths
  if (uStarVisibility > 0.01 && h > 0.12) {
    vec3 starCell = floor(dir * 160.0);
    float rnd = hash3(starCell);
    float starMask = smoothstep(0.992, 0.9995, rnd) * smoothstep(0.12, 0.72, h);
    col += vec3(0.85, 0.92, 1.0) * starMask * uStarVisibility * 0.95;
  }

  // Distant hazy Sun disc above upper ammonia clouds
  if (uSunVisibility > 0.01) {
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float halo = pow(sunDot, 16.0) * 0.42;
    float disc = pow(sunDot, 220.0) * 1.15;
    col += vec3(1.0, 0.88, 0.65) * (halo + disc) * uSunVisibility;
  }

  // Mega-lightning atmospheric sky flash
  if (uLightningFlash > 0.005) {
    float lDot = max(dot(dir, normalize(uLightningDir)), 0.0);
    float flashSpread = 0.28 + 0.72 * pow(lDot, 2.5);
    col += vec3(0.66, 0.80, 1.0) * flashSpread * uLightningFlash * 1.35;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
