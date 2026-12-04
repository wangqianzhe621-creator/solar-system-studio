uniform sampler2D uJupiterMap;
uniform float uHasMap;
uniform float uTime;
uniform vec3 uSunDir;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

vec3 safeNorm(vec3 v) {
  return v / max(length(v), 0.0001);
}

void main() {
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 L = safeNorm(uSunDir);

  // Differential east-west jetstream advection across cloud latitudes
  float latBand = sin(vUv.y * 28.0);
  float eddy = sin(vUv.x * 24.0 + vUv.y * 16.0 + uTime * 0.06) * 0.0022;
  vec2 flowUv = vec2(fract(vUv.x + uTime * (0.0014 + latBand * 0.0009) + eddy), vUv.y);

  vec3 texCol = vec3(0.78, 0.56, 0.36);
  if (uHasMap > 0.5) {
    texCol = texture2D(uJupiterMap, flowUv).rgb;
  } else {
    float bands = sin(vUv.y * 36.0) * 0.5 + 0.5;
    texCol = mix(vec3(0.62, 0.36, 0.20), vec3(0.88, 0.76, 0.60), bands);
  }

  // Deep saturated Jupiter terracotta contrast without whiteout clipping
  texCol = pow(max(texCol, vec3(0.001)), vec3(1.22)) * 0.86;

  // Sharp gas-giant sunlit terminator with soft twilight scatter
  float ndotl = dot(N, L);
  float lit = smoothstep(-0.14, 0.28, ndotl) * 0.72 + max(ndotl, 0.0) * 0.45;
  float nightFill = 0.012;

  // Warm atmospheric Rayleigh/haze rim scattering along sunlit horizon
  float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 0.0001), 3.8);
  float litSide = smoothstep(-0.22, 0.35, ndotl);
  vec3 limbGlow = vec3(1.05, 0.52, 0.20) * fresnel * (0.14 + 0.78 * litSide);

  vec3 col = texCol * (lit + nightFill) + limbGlow;
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.5)), 1.0);
}
