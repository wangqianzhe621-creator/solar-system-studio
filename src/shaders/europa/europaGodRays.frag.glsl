uniform float uTime;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);

  float edgeFade = pow(max(abs(dot(N, V)), 0.0001), 1.65);
  float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.72, vUv.y);

  // Shimmering glacial caustic light curtains streaming down
  float curtainA = sin(vUv.x * 18.849 + uTime * 0.45 + vUv.y * 2.5) * 0.5 + 0.5;
  float curtainB = cos(vUv.x * 31.415 - uTime * 0.32 + vUv.y * 4.0) * 0.5 + 0.5;
  float shimmer = 0.5 + 0.5 * pow(max(curtainA * 0.6 + curtainB * 0.4, 0.0001), 1.4);

  float camDist = length(cameraPosition - vWorldPos);
  float nearFade = smoothstep(2.5, 9.0, camDist);

  vec3 col = mix(vec3(0.08, 0.45, 0.72), vec3(0.32, 0.92, 1.25), clamp(vUv.y, 0.0, 1.0));
  float alpha = clamp(edgeFade * vertFade * shimmer * nearFade * uOpacity, 0.0, 0.85);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.0)), alpha);
}
