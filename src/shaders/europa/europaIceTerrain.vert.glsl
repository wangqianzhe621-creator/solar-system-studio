varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vCrackDepth;

float surfaceHeight(vec2 p, out float crackMask) {
  float craterClear = smoothstep(5.0, 16.0, length(p));
  float ridgeA = abs(sin(p.x * 0.085 + cos(p.y * 0.065) * 1.4));
  float ridgeB = abs(cos(p.y * 0.095 - sin(p.x * 0.075) * 1.2));
  float hills = (sin(p.x * 0.038) * cos(p.y * 0.034) + sin((p.x + p.y) * 0.025)) * 2.1;

  // Deep Tholin lineae rift valleys radiating through terrain
  float d1 = p.x * 0.82 + p.y * 0.57 + sin(p.y * 0.14) * 2.6 - 5.5;
  float d2 = p.x * 0.44 - p.y * 0.89 + cos(p.x * 0.12) * 3.1 + 8.0;
  float d3 = p.x * 0.94 - p.y * 0.34 + sin(p.y * 0.09) * 2.2 + 17.5;
  float c1 = exp(-(d1 * d1) * 0.16);
  float c2 = exp(-(d2 * d2) * 0.14);
  float c3 = exp(-(d3 * d3) * 0.18);
  crackMask = clamp(max(c1, max(c2, c3)), 0.0, 1.0);

  float icyRidges = (pow(max(1.0 - ridgeA, 0.0001), 2.2) + pow(max(1.0 - ridgeB, 0.0001), 2.4)) * 1.25;
  float chaos = (hills + icyRidges) * craterClear;
  return chaos - crackMask * 2.15;
}

void main() {
  vec3 pos = position;
  float crack = 0.0;
  float h = surfaceHeight(pos.xz, crack);
  pos.y += h;

  float eps = 0.35;
  float cUnused = 0.0;
  float hx = surfaceHeight(pos.xz + vec2(eps, 0.0), cUnused) - surfaceHeight(pos.xz - vec2(eps, 0.0), cUnused);
  float hz = surfaceHeight(pos.xz + vec2(0.0, eps), cUnused) - surfaceHeight(pos.xz - vec2(0.0, eps), cUnused);
  vec3 rawN = vec3(-hx / (2.0 * eps), 1.0, -hz / (2.0 * eps));
  vec3 nLocal = rawN / max(length(rawN), 0.0001);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * nLocal;
  vApproxNormal = wn / max(length(wn), 0.0001);
  vCrackDepth = crack;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
