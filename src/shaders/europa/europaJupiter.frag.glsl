uniform sampler2D uJupiterMap;
uniform float uHasMap;
uniform float uTime;
uniform vec3 uSunDir;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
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
  vec3 N = safeNorm(vWorldNormal);
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 L = safeNorm(uSunDir);

  // Subtle east-west cloud-belt advection + high-frequency zonal micro-streaks for telescopic sharpness
  float latBand = sin(vUv.y * 28.0);
  float eddy = sin(vUv.x * 24.0 + vUv.y * 16.0 + uTime * 0.04) * 0.0014;
  vec2 flowUv = vec2(fract(vUv.x + uTime * (0.0009 + latBand * 0.0005) + eddy), vUv.y);

  vec3 texCol = vec3(0.78, 0.56, 0.36);
  if (uHasMap > 0.5) {
    texCol = texture2D(uJupiterMap, flowUv).rgb;
  } else {
    float bands = sin(vUv.y * 36.0) * 0.5 + 0.5;
    texCol = mix(vec3(0.62, 0.36, 0.20), vec3(0.88, 0.76, 0.60), bands);
  }

  // Micro-turbulence sharpening inside cloud belts
  float microBand = noise2(vec2(flowUv.x * 95.0, flowUv.y * 260.0));
  texCol *= 0.92 + microBand * 0.16;
  texCol = pow(max(texCol, vec3(0.001)), vec3(1.16)) * 0.94;

  // Sharp realistic vacuum solar terminator (night hemisphere completely dark into space)
  float ndotl = dot(N, L);
  float lit = smoothstep(-0.08, 0.24, ndotl) * 0.78 + max(ndotl, 0.0) * 0.42;
  float nightFill = 0.0015;

  // Razor-thin sunlit atmospheric Rayleigh edge (strictly lit side only, zero outer glow bubble)
  float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 0.0001), 7.5);
  float litSide = smoothstep(-0.02, 0.32, ndotl);
  vec3 limbGlow = vec3(0.75, 0.68, 0.58) * fresnel * litSide * 0.32;

  vec3 col = texCol * (lit + nightFill) + limbGlow;
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(2.8)), 1.0);
}
