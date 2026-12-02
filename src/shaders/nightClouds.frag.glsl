uniform float uTime;
uniform vec3 uBodyDir;
uniform vec3 uBodyGlowColor;
uniform float uBodyGlowStrength;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmClouds(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    sum += amp * noise2(p);
    p = rot * p * 2.07 + vec2(3.7, -2.1);
    amp *= 0.5;
  }
  return sum;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  if (dir.y < 0.025) discard;

  // Perspective cloud plane projection above coastal observer
  vec2 proj = dir.xz / (max(0.055, dir.y) + 0.14);
  vec2 drift = vec2(uTime * 0.014, uTime * 0.005);
  float warp = fbmClouds(proj * 0.55 + drift * 0.5);
  float density = fbmClouds(proj * 0.85 + vec2(warp * 0.85, -warp * 0.55) + drift);

  // Broken stratocumulus wisps (~72% sky open for deep starry midnight sky around planets)
  float cloudMask = smoothstep(0.54, 0.86, density);
  float horizonMask = smoothstep(0.03, 0.18, dir.y) * smoothstep(0.95, 0.35, dir.y);
  float alpha = cloudMask * horizonMask * 0.72;
  if (alpha < 0.01) discard;

  // Dark midnight-slate cloud cores vs. delicate glowing silver-lined rims backlit by Jupiter / Saturn
  vec3 bDir = normalize(uBodyDir);
  float sunAlign = max(dot(dir, bDir), 0.0);
  float edgeBand = smoothstep(0.04, 0.38, cloudMask) * (1.0 - smoothstep(0.38, 0.88, cloudMask));
  float silverScatter = pow(sunAlign, 4.2) * 0.42 + pow(sunAlign, 18.0) * 0.78;

  vec3 darkCore = mix(vec3(0.004, 0.008, 0.018), vec3(0.014, 0.030, 0.064), 1.0 - smoothstep(0.03, 0.22, dir.y));
  vec3 silverRim = uBodyGlowColor * (0.18 + 0.95 * silverScatter) * uBodyGlowStrength * (0.35 + 1.15 * edgeBand);

  vec3 col = darkCore + silverRim;

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
