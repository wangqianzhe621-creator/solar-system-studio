uniform sampler2D uRingMap;
uniform vec3 uSunPosition;
uniform vec3 uSaturnCenter;
uniform float uSaturnRadius;

varying vec2 vUv;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

void main() {
  vec4 texel = texture2D(uRingMap, vUv);
  if (texel.a < 0.015) discard;

  vec3 L = normalize(uSunPosition - vWorldPosition);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;

  // Analytical ray-sphere shadow cast by Saturn onto its own rings
  vec3 oc = vWorldPosition - uSaturnCenter;
  float b = dot(oc, L);
  float shadow = 1.0;
  if (b < 0.0) {
    vec3 closest = oc - L * b;
    float distToAxis = length(closest);
    shadow = smoothstep(uSaturnRadius * 0.94, uSaturnRadius * 1.04, distToAxis);
  }

  float sunAngle = abs(dot(N, L));
  float forwardScatter = pow(max(dot(-L, V), 0.0), 3.0) * 0.25;
  float lighting = mix(0.11, 0.88 + sunAngle * 0.26 + forwardScatter, shadow);

  vec3 col = texel.rgb * lighting;
  gl_FragColor = vec4(col, texel.a * 0.95);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
