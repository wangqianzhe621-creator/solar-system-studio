uniform sampler2D uRingMap;
uniform vec3 uSunPosition;
uniform vec3 uSaturnCenter;
uniform float uSaturnRadius;
uniform vec3 uBodyDir;
uniform vec3 uBodyGlowColor;
uniform float uBodyGlowStrength;

varying vec2 vUv;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

void main() {
  if (cameraPosition.y < 0.0 && vWorldPosition.y < -0.5) discard;
  vec4 texel = texture2D(uRingMap, vUv);
  if (texel.a < 0.015) discard;

  vec3 L = normalize(uSunPosition - vWorldPosition);
  vec3 V = normalize(cameraPosition - vWorldPosition);
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;

  // Analytical Saturn sphere shadow across its own rings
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
  float lighting = mix(0.09, 0.92 + sunAngle * 0.28 + forwardScatter, shadow);

  // Earth atmospheric foreground horizon extinction & subtle marine mist integration
  vec3 viewDir = -V;
  float elev = clamp(viewDir.y, -0.05, 1.0);
  float horizonExt = smoothstep(-0.02, 0.16, elev);
  vec3 extTint = mix(vec3(1.0, 0.68, 0.44), vec3(1.0), smoothstep(0.0, 0.20, elev));

  vec3 col = texel.rgb * lighting * extTint * (0.45 + 0.55 * horizonExt);

  float horizonGrad = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 3.6);
  vec3 skyVeil = mix(vec3(0.0035, 0.007, 0.020), vec3(0.024, 0.052, 0.106), horizonGrad);
  float bodyDot = max(dot(viewDir, normalize(uBodyDir)), 0.0);
  skyVeil += uBodyGlowColor * (pow(bodyDot, 4.0) * 0.28 + pow(bodyDot, 14.0) * 0.22) * uBodyGlowStrength * (0.45 + 0.55 * horizonGrad);

  col = mix(col, max(col, skyVeil), 0.28);

  gl_FragColor = vec4(col, texel.a * 0.96);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
