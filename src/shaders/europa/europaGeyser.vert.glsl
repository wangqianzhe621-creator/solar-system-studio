attribute vec3 aOrigin;
attribute vec3 aVelocity;
attribute float aSeed;
attribute float aScale;
attribute float aKind;

uniform float uTime;
uniform float uPixelRatio;
uniform float uMeltIntensity;

varying float vLife;
varying float vKind;
varying float vSeed;

void main() {
  float cycleSpeed = aKind > 0.5 ? (0.42 + uMeltIntensity * 0.45) : 0.22;
  float age = fract(uTime * cycleSpeed + aSeed);
  vLife = age;
  vKind = aKind;
  vSeed = aSeed;

  float t = age * (aKind > 0.5 ? 2.4 : 4.2);
  float gravity = aKind > 0.5 ? 0.55 : 0.95;

  // Vacuum ballistic plume fountain spreading softly at altitude
  vec3 pos = aOrigin + aVelocity * t + vec3(0.0, -0.5 * gravity * t * t, 0.0);
  if (aKind > 0.5) {
    pos.x += sin(t * 2.5 + aSeed * 19.0) * 0.22 * age;
    pos.z += cos(t * 2.1 + aSeed * 13.0) * 0.22 * age;
  }

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float lifeSize = sin(age * 3.14159);
  float distAtten = clamp(180.0 / max(-mvPos.z, 1.0), 1.0, 34.0);
  gl_PointSize = aScale * (0.55 + lifeSize * 1.15) * distAtten * uPixelRatio;
}
