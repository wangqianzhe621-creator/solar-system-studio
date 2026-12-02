varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vLocalPosition;
varying vec3 vWorldPosition;

void main() {
  vUv = uv;
  vLocalPosition = position;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
