varying vec3 vWorldPos;
varying vec3 vApproxNormal;

float oceanFloorHeight(vec2 p) {
  float radial = length(p);
  float basin = smoothstep(14.0, 130.0, radial) * 14.0;
  float waves = sin(p.x * 0.048) * cos(p.y * 0.052) * 3.4 + sin((p.x - p.y) * 0.026) * 2.6;
  float rA = max(1.0 - abs(sin(p.x * 0.082 + sin(p.y * 0.055) * 1.4)), 0.0);
  float rB = max(1.0 - abs(cos(p.y * 0.074 - cos(p.x * 0.068) * 1.2)), 0.0);
  float ridgeA = pow(max(rA, 0.0001), 2.2) * 3.1;
  float ridgeB = pow(max(rB, 0.0001), 2.0) * 2.4;
  return -24.0 + basin + waves + ridgeA + ridgeB;
}

void main() {
  vec3 pos = position;
  float h = oceanFloorHeight(pos.xz);
  pos.y += h;

  float eps = 0.45;
  float hx = oceanFloorHeight(pos.xz + vec2(eps, 0.0)) - oceanFloorHeight(pos.xz - vec2(eps, 0.0));
  float hz = oceanFloorHeight(pos.xz + vec2(0.0, eps)) - oceanFloorHeight(pos.xz - vec2(0.0, eps));
  vec3 rawN = vec3(-hx / (2.0 * eps), 1.0, -hz / (2.0 * eps));
  vec3 nLocal = rawN / max(length(rawN), 0.0001);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * nLocal;
  vApproxNormal = wn / max(length(wn), 0.0001);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
