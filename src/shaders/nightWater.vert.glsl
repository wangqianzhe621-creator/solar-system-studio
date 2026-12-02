uniform mat4 uReflectMatrix;

varying vec3 vWorldPos;
varying vec4 vReflClip;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vReflClip = uReflectMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
