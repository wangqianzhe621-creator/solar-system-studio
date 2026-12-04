uniform float uSonarFade;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

void main() {
  if (uSonarFade <= 0.002) discard;

  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  float rim = pow(max(1.0 - abs(dot(N, V)), 0.0001), 2.4);

  // Holographic latitude scan rings across expanding sonar wave
  float scan = 1.0 - smoothstep(0.06, 0.25, abs(fract(vWorldPos.y * 0.42) - 0.5));
  vec3 col = vec3(0.22, 1.32, 1.78);
  float alpha = clamp((rim * 0.52 + scan * 0.14) * uSonarFade, 0.0, 0.85);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.5)), alpha);
}
