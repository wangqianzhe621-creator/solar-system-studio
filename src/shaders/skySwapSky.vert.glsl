varying vec2 vUv;
varying vec3 vWorldDir;

void main() {
  vUv = uv;
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
