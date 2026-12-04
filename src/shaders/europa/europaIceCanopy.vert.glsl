varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vCrackLight;

float canopyHeight(vec2 p, out float crackGlow) {
  float ridgeA = abs(sin(p.x * 0.072 + cos(p.y * 0.064) * 1.3));
  float ridgeB = abs(cos(p.y * 0.088 - sin(p.x * 0.058) * 1.1));
  float stalactite = pow(max(abs(sin(p.x * 0.19) * cos(p.y * 0.21)), 0.0001), 2.0) * 6.5;
  float dome = smoothstep(55.0, 155.0, length(p)) * 12.0;

  // Ice ceiling fissures letting faint icy blue sky light bleed down
  float s1 = p.x * 0.78 + p.y * 0.62 + sin(p.y * 0.08) * 6.0;
  float s2 = p.x * 0.45 - p.y * 0.89 + cos(p.x * 0.07) * 7.5 - 12.0;
  float slit1 = exp(-(s1 * s1) * 0.045);
  float slit2 = exp(-(s2 * s2) * 0.038);
  crackGlow = clamp(max(slit1, slit2), 0.0, 1.0);

  float keels = -(pow(max(1.0 - ridgeA, 0.0001), 1.8) + pow(max(1.0 - ridgeB, 0.0001), 1.9)) * 4.4 - stalactite;
  return 34.0 + keels - dome + crackGlow * 3.8;
}

void main() {
  vec3 pos = position;
  float crack = 0.0;
  float h = canopyHeight(pos.xz, crack);
  pos.y += h;

  float eps = 0.45;
  float unusedC = 0.0;
  float hx = canopyHeight(pos.xz + vec2(eps, 0.0), unusedC) - canopyHeight(pos.xz - vec2(eps, 0.0), unusedC);
  float hz = canopyHeight(pos.xz + vec2(0.0, eps), unusedC) - canopyHeight(pos.xz - vec2(0.0, eps), unusedC);
  // Under-surface faces downward (-Y)
  vec3 rawN = vec3(hx / (2.0 * eps), -1.0, hz / (2.0 * eps));
  vec3 nLocal = rawN / max(length(rawN), 0.0001);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * nLocal;
  vApproxNormal = wn / max(length(wn), 0.0001);
  vCrackLight = crack;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
