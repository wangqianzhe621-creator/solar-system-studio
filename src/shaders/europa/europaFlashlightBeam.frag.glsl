uniform float uTime;
uniform float uIntensity;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

float hash21(vec2 p) {
  p = fract(p * vec2(234.12, 567.89));
  p += dot(p, p + 19.3);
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
  if (uIntensity <= 0.005) discard;

  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);

  float axial = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
  float fresnel = pow(max(abs(dot(N, V)), 0.0001), 2.15);

  // Drifting particulate Tyndall dust clouds illuminated inside cone
  float dustA = noise2(vec2(vUv.x * 6.0 + uTime * 0.14, vUv.y * 5.0 - uTime * 0.22));
  float dustB = noise2(vec2(vUv.x * 11.0 - uTime * 0.1, vUv.y * 9.0 + uTime * 0.16));
  float dust = 0.58 + 0.52 * (dustA * 0.6 + dustB * 0.4);

  float camDist = length(cameraPosition - vWorldPos);
  float nearFade = smoothstep(1.1, 4.2, camDist);

  vec3 beamCol = mix(vec3(0.28, 0.72, 0.98), vec3(0.85, 0.96, 1.15), clamp(vUv.y, 0.0, 1.0));
  float alpha = clamp(axial * fresnel * dust * nearFade * uIntensity * 0.19, 0.0, 0.65);

  gl_FragColor = vec4(clamp(beamCol, vec3(0.0), vec3(3.0)), alpha);
}
