attribute float aAngle;
attribute float aRadius;
attribute float aHeightSeed;
attribute float aSpeed;
attribute float aScale;
attribute float aKind;

uniform float uTime;
uniform float uPixelRatio;

varying float vLife;
varying float vKind;

void main() {
  float t = fract(uTime * aSpeed + aHeightSeed);
  vLife = t;
  vKind = aKind;

  float y = mix(-14.0, 18.0, t);
  float spiralAngle = aAngle + t * 2.2 * (aKind > 0.5 ? 1.0 : -0.6);
  float r = aRadius + sin(t * 9.0 + aHeightSeed * 15.0) * 0.35;

  vec3 pos = vec3(cos(spiralAngle) * r, y, sin(spiralAngle) * r);
  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float distAtten = clamp(95.0 / max(-mvPos.z, 1.0), 1.0, 28.0);
  gl_PointSize = aScale * distAtten * uPixelRatio;
}
