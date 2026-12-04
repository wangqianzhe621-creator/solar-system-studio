varying vec3 vWorldPos;
varying vec3 vApproxNormal;
varying float vTroughMask;
varying float vPlateTilt;

float triWave(float x) {
  return abs(fract(x * 0.15915494) * 2.0 - 1.0);
}

float surfaceHeight(vec2 p, out float troughMask, out float plateTilt) {
  float radial = length(p);
  float apron = smoothstep(11.0, 26.0, radial);

  // Angular faceted glacial plates & fractured blocks (no sine mounds)
  float fA = triWave(p.x * 0.11 + p.y * 0.07);
  float fB = triWave(p.x * 0.08 - p.y * 0.13 + 1.4);
  float fC = triWave(p.x * 0.23 - p.y * 0.19 + fA * 1.1);
  float plates = (min(fA, fB) * 1.85 + fC * 0.65 - 0.75) * apron;
  plateTilt = clamp(abs(fA - fB), 0.0, 1.0);

  // Classic Europan double-ridge tectonic faults (raised ice lips + deep central V-trough)
  float l1 = p.x * 0.79 + p.y * 0.61 + sin(p.y * 0.035) * 3.8 - 18.0;
  float l2 = p.x * 0.41 - p.y * 0.91 + cos(p.x * 0.028) * 4.5 + 24.0;
  float l3 = p.x * 0.93 - p.y * 0.36 + sin(p.y * 0.025) * 3.2 + 58.0;

  float t1 = exp(-(l1 * l1) * 0.055);
  float t2 = exp(-(l2 * l2) * 0.045);
  float t3 = exp(-(l3 * l3) * 0.038);

  float r1 = abs(l1) - 5.2;
  float r2 = abs(l2) - 6.0;
  float r3 = abs(l3) - 6.8;
  float lip1 = exp(-(r1 * r1) * 0.18) * 1.55;
  float lip2 = exp(-(r2 * r2) * 0.16) * 1.75;
  float lip3 = exp(-(r3 * r3) * 0.14) * 2.1;

  troughMask = clamp(max(t1, max(t2, t3)), 0.0, 1.0);
  float ridgesAndTroughs = (lip1 + lip2 + lip3) * apron - troughMask * 3.25 * smoothstep(6.0, 14.0, radial);

  // Far horizon jagged icy pressure-ridge peaks framing space skyline
  float farMask = smoothstep(88.0, 210.0, radial);
  float mA = triWave(p.x * 0.045 + p.y * 0.028);
  float mB = triWave(p.x * 0.032 - p.y * 0.052 + 0.9);
  float peaks = pow(max(1.0 - min(mA, mB), 0.0001), 1.4) * 24.0 * farMask;

  return plates + ridgesAndTroughs + peaks;
}

void main() {
  vec3 pos = position;
  float trough = 0.0;
  float tilt = 0.0;
  float h = surfaceHeight(pos.xz, trough, tilt);
  pos.y += h;

  float eps = 0.45;
  float u1 = 0.0;
  float u2 = 0.0;
  float hx = surfaceHeight(pos.xz + vec2(eps, 0.0), u1, u2) - surfaceHeight(pos.xz - vec2(eps, 0.0), u1, u2);
  float hz = surfaceHeight(pos.xz + vec2(0.0, eps), u1, u2) - surfaceHeight(pos.xz - vec2(0.0, eps), u1, u2);
  vec3 rawN = vec3(-hx / (2.0 * eps), 1.0, -hz / (2.0 * eps));
  vec3 nLocal = rawN / max(length(rawN), 0.0001);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * nLocal;
  vApproxNormal = wn / max(length(wn), 0.0001);
  vTroughMask = trough;
  vPlateTilt = tilt;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
