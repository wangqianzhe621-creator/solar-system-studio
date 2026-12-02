uniform vec3 uSunPosition;
uniform sampler2D uDayMap;
uniform sampler2D uNightMap;
uniform sampler2D uNormalMap;
uniform sampler2D uSpecularMap;
uniform float uHasNormalMap;
uniform float uNormalScale;
uniform float uFreezeFactor;

varying vec2 vUv;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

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
  vec3 gN = normalize(vWorldNormal);
  vec3 L = normalize(uSunPosition - vWorldPosition);
  vec3 V = normalize(cameraPosition - vWorldPosition);

  vec3 N = gN;
  if (uHasNormalMap > 0.5) {
    vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
    mapN.xy *= uNormalScale;
    N = perturbNormal(vWorldPosition, gN, mapN, vUv);
  }

  vec3 dayAlbedo = texture2D(uDayMap, vUv).rgb;
  vec3 nightLights = texture2D(uNightMap, vUv).rgb;
  float specMask = texture2D(uSpecularMap, vUv).r;

  float geomDot = dot(gN, L);
  float ndotl = max(dot(N, L), 0.0);
  float dayTerm = smoothstep(-0.08, 0.22, geomDot);

  // Diffuse sunlit hemisphere + subtle earthshine ambient
  vec3 dayLit = dayAlbedo * (0.032 + ndotl * 1.15);

  // Subtle Rayleigh blue scatter near the sunlit horizon limb
  float viewRim = pow(1.0 - max(dot(gN, V), 0.0), 3.4);
  vec3 limbScatter = vec3(0.18, 0.52, 0.96) * viewRim * smoothstep(-0.18, 0.48, geomDot) * 0.42;

  // Warm twilight band right across the solar terminator
  float twilight = exp(-pow((geomDot - 0.02) / 0.11, 2.0)) * (1.0 - viewRim * 0.4);
  vec3 twilightTint = vec3(0.42, 0.17, 0.06) * twilight * 0.28;

  // Ocean specular glint
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 44.0) * specMask * smoothstep(-0.02, 0.28, geomDot);
  vec3 specColor = vec3(1.0, 0.96, 0.88) * spec * 0.62;

  // City lights softly emerging on the night hemisphere (dimmed when frozen)
  float nightMask = smoothstep(0.10, -0.20, geomDot);
  float cityFade = 1.0 - smoothstep(0.15, 0.85, uFreezeFactor);
  vec3 nightEmission = nightLights * vec3(1.15, 0.95, 0.72) * nightMask * 1.35 * cityFade;

  vec3 color = mix(dayAlbedo * 0.035, dayLit, dayTerm) + limbScatter + twilightTint + specColor + nightEmission;

  if (uFreezeFactor > 0.001) {
    float lum = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 frozenCol = mix(vec3(0.12, 0.24, 0.44), vec3(0.55, 0.82, 1.05), clamp(lum * 1.35, 0.0, 1.0));
    color = mix(color, frozenCol * 0.78, clamp(uFreezeFactor, 0.0, 1.0));
  }

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
