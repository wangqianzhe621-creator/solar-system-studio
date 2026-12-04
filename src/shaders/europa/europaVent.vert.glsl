varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vHeightFrac;

void main() {
  vUv = uv;
  vHeightFrac = clamp(uv.y, 0.0, 1.0);

  vec3 pos = position;
  float ang = (abs(pos.x) + abs(pos.z)) > 0.0001 ? atan(pos.z, pos.x) : 0.0;
  float crag = sin(pos.y * 1.1 + ang * 4.0) * 0.18 + cos(pos.y * 2.3 - ang * 7.0) * 0.1;
  float rimFlare = smoothstep(0.78, 1.0, vHeightFrac) * 0.16;
  pos.xz *= 1.0 + crag + rimFlare * sin(ang * 5.0);

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * normal;
  vWorldNormal = wn / max(length(wn), 0.0001);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
