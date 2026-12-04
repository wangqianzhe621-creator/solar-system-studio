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
  float cycleSpeed = aKind > 0.5 ? (0.35 + uMeltIntensity * 0.35) : 0.18;
  float age = fract(uTime * cycleSpeed + aSeed);
  vLife = age;
  vKind = aKind;
  vSeed = aSeed;

  float t = age * (aKind > 0.5 ? 2.2 : 5.2);
  float gravity = aKind > 0.5 ? 0.45 : 0.95;

  // Vacuum ballistic plume fountain spreading in thin icy wisps
  vec3 pos = aOrigin + aVelocity * t + vec3(0.0, -0.5 * gravity * t * t, 0.0);
  if (aKind > 0.5) {
    pos.x += sin(t * 2.2 + aSeed * 19.0) * 0.16 * age;
    pos.z += cos(t * 1.9 + aSeed * 13.0) * 0.16 * age;
  }

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float lifeSize = sin(age * 3.14159);
  float distAtten = clamp(160.0 / max(-mvPos.z, 2.0), 1.0, 14.0);
  gl_PointSize = clamp(aScale * (0.45 + lifeSize * 1.15) * distAtten * uPixelRatio, 1.0, 22.0);
}
