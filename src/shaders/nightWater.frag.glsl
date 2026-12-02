uniform float uTime;
uniform vec3 uBodyDir;
uniform vec3 uBodyTint;
uniform float uReflectionStrength;
uniform float uReflectionSpread;

varying vec3 vWorldPos;

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(0.0001, dist);

  // Multi-directional gentle night ocean swells (attenuated slightly at extreme range)
  float waveScale = 1.0 - smoothstep(140.0, 580.0, dist) * 0.62;
  vec2 p = vWorldPos.xz;
  float w1 = sin(p.x * 0.21 + p.y * 0.09 + uTime * 1.35) * 0.044;
  float w2 = cos(p.x * 0.13 - p.y * 0.28 - uTime * 1.05) * 0.036;
  float w3 = sin(p.x * 0.48 + p.y * 0.34 + uTime * 2.2) * 0.024;
  float nx = (w1 + w3) * waveScale;
  float nz = (w2 - w3 * 0.8) * waveScale;
  vec3 N = normalize(vec3(nx, 1.0, nz));

  vec3 R = reflect(-V, N);
  R.y = max(0.004, R.y);

  // Deep glassy midnight water + subtle horizon sky Fresnel
  float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.5);
  vec3 deepWater = vec3(0.002, 0.006, 0.016);
  vec3 skyReflect = mix(vec3(0.022, 0.046, 0.095), vec3(0.004, 0.010, 0.024), smoothstep(0.0, 0.42, R.y));
  vec3 col = mix(deepWater, skyReflect, clamp(0.14 + fresnel * 0.78, 0.0, 1.0));

  // Focused shimmering planet-light glitter column scaled to planet angular diameter
  vec3 bDir = normalize(uBodyDir);
  if (bDir.y > -0.06) {
    vec3 targetDir = normalize(vec3(bDir.x, max(0.045, bDir.y), bDir.z));
    float specAlign = max(dot(R, targetDir), 0.0);
    float specPower = mix(340.0, 52.0, clamp(uReflectionSpread, 0.0, 1.0));
    float softSheen = pow(specAlign, specPower * 0.32) * 0.10;
    float crispGlint = pow(specAlign, specPower) * 1.15;
    col += uBodyTint * (softSheen + crispGlint) * uReflectionStrength;
  }

  // Distance fog fade seamlessly into coastal horizon haze
  float farFade = smoothstep(360.0, 1180.0, dist);
  vec3 horizonMist = vec3(0.036, 0.070, 0.135) + uBodyTint * uReflectionStrength * 0.04;
  col = mix(col, horizonMist, farFade);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
