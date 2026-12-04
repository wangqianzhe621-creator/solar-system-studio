varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalDir;

void main() {
  vUv = uv;
  vec3 pos = position;

  // Organic melted shaft wall undulations
  float wallNoise =
    sin(pos.y * 0.28 + vUv.x * 12.566) * 0.35 +
    cos(pos.y * 0.65 - vUv.x * 18.849) * 0.18;
  pos.xz *= 1.0 + wallNoise * 0.11;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vNormalDir = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
