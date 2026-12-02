uniform sampler2D uMap;
uniform sampler2D uNormalMap;
uniform float uHasMap;
uniform float uHasNormalMap;
uniform float uNormalScale;
uniform vec3 uSunDir;
uniform vec3 uLimbColor;
uniform float uLimbStrength;
uniform vec3 uBodyDir;
uniform vec3 uBodyGlowColor;
uniform float uBodyGlowStrength;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

vec3 perturbNormal(vec3 worldPos, vec3 surfNorm, vec3 mapN, vec2 uv) {
  vec3 q0 = dFdx(worldPos);
  vec3 q1 = dFdy(worldPos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);

  vec3 N = normalize(surfNorm);
  vec3 q1perp = cross(q1, N);
  vec3 q0perp = cross(N, q0);

  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;

  float det = max(dot(T, T), dot(B, B));
  float scale = (det == 0.0) ? 0.0 : inversesqrt(det);
  return normalize(T * (mapN.x * scale) + B * (mapN.y * scale) + N * mapN.z);
}

void main() {
  if (cameraPosition.y < 0.0 && vWorldPos.y < -0.5) discard;
  vec3 gN = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 viewDir = -V;

  vec3 N = gN;
  if (uHasNormalMap > 0.5) {
    vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
    mapN.xy *= uNormalScale;
    N = perturbNormal(vWorldPos, gN, mapN, vUv);
  }

  vec3 albedo = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.72, 0.70, 0.68);

  // Realistic solar phase terminator with soft wrap & faint earthshine on dark hemisphere
  float ndotl = dot(N, L);
  float diff = smoothstep(-0.08, 0.92, ndotl) * 0.92 + max(ndotl, 0.0) * 0.38;
  float earthshine = 0.018;
  vec3 surfaceLit = albedo * (diff + earthshine);

  // Subtle planetary atmospheric Fresnel Rayleigh scattering on sunlit rim
  float fresnel = pow(1.0 - clamp(dot(gN, V), 0.0, 1.0), 3.4);
  float litRim = smoothstep(-0.18, 0.35, dot(gN, L));
  surfaceLit += uLimbColor * fresnel * litRim * uLimbStrength;

  // Earth horizon extinction & harvest-moon amber reddening at low elevation
  float elev = clamp(viewDir.y, -0.04, 1.0);
  float horizonExt = smoothstep(-0.02, 0.16, elev);
  vec3 extTint = mix(vec3(1.0, 0.66, 0.42), vec3(1.0), smoothstep(0.0, 0.22, elev));
  surfaceLit *= extTint * (0.36 + 0.64 * horizonExt);

  // Foreground Earth night-sky atmospheric veil so unlit planet hemisphere melts into sky (zero black cutout!)
  float horizonGrad = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 3.6);
  vec3 skyVeil = mix(vec3(0.0035, 0.007, 0.020), vec3(0.024, 0.052, 0.106), horizonGrad);
  float bodyDot = max(dot(viewDir, normalize(uBodyDir)), 0.0);
  float aura = pow(bodyDot, 4.0) * 0.28 + pow(bodyDot, 14.0) * 0.22;
  skyVeil += uBodyGlowColor * aura * uBodyGlowStrength * (0.45 + 0.55 * horizonGrad);

  // Screen/additive blend preserves bright planet highlights while lifting dark side cleanly to foreground sky veil
  vec3 col = surfaceLit + skyVeil * 0.96;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
