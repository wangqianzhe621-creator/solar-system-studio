uniform float uTime;

varying vec2 vUv;
varying float vAngle;
varying float vWave;
varying float vViewGrazing;

const float TWO_PI = 6.2831853;

void main() {
  vUv = uv;
  float angle = uv.x * TWO_PI;
  vAngle = angle;

  // Seamless traveling curtain folds that intensify with altitude (uv.y)
  float ripple1 = sin(angle * 5.0 + uTime * 1.65);
  float ripple2 = sin(angle * 11.0 - uTime * 2.35 + 1.2);
  float ripple3 = cos(angle * 3.0 + uTime * 0.9);
  float wave = ripple1 * 0.52 + ripple2 * 0.30 + ripple3 * 0.18;
  vWave = wave;

  vec3 radialXz = normalize(vec3(position.x, 0.0, position.z) + vec3(1e-4, 0.0, 0.0));
  vec3 tangentXz = vec3(-radialXz.z, 0.0, radialXz.x);
  float altFactor = pow(uv.y, 0.85);

  vec3 displaced = position;
  displaced += radialXz * (wave * 0.085 * altFactor);
  displaced += tangentXz * (ripple2 * 0.045 * altFactor);
  displaced.y += sign(position.y) * (ripple1 * 0.025 * uv.y);

  vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
  vec3 vNorm = normalize(normalMatrix * normal);
  vec3 vDir = normalize(-mvPos.xyz);
  vViewGrazing = 0.45 + 0.55 * (1.0 - abs(dot(vNorm, vDir)));

  gl_Position = projectionMatrix * mvPos;
}
