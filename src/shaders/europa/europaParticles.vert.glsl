attribute vec3 aAnchor;
attribute float aSeed;
attribute float aScale;
attribute float aKind;

uniform float uTime;
uniform float uPixelRatio;
uniform float uBreachBurstAge;
uniform float uFlashlightOn;
uniform vec3 uFlashlightPos;
uniform vec3 uFlashlightDir;

varying float vKind;
varying float vAlpha;
varying float vSpotLit;

void main() {
  vKind = aKind;
  vSpotLit = 0.0;
  vec3 pos = aAnchor;
  float sizeScale = aScale;
  vAlpha = 1.0;

  if (aKind < 0.5) {
    // Kind 0: Marine Snow suspended throughout abyss
    pos.x = mod(aAnchor.x + sin(uTime * 0.16 + aSeed * 19.0) * 2.2 + 90.0, 180.0) - 90.0;
    pos.y = mod(aAnchor.y - uTime * (0.28 + fract(aSeed * 7.3) * 0.25) + 25.0, 56.0) - 25.0;
    pos.z = mod(aAnchor.z + cos(uTime * 0.14 + aSeed * 23.0) * 2.2 + 90.0, 180.0) - 90.0;
    vAlpha = 0.35 + 0.35 * sin(uTime * 1.4 + aSeed * 31.0);
  } else if (aKind < 1.5) {
    // Kind 1: Hydrothermal plume smoke rising from chimney vents
    float age = fract(uTime * (0.14 + fract(aSeed * 3.7) * 0.12) + aSeed);
    float rise = age * 30.0;
    float swirl = age * 4.5 + aSeed * 12.56;
    float spread = (0.35 + age * 4.4);
    pos = aAnchor + vec3(cos(swirl) * spread, rise, sin(swirl) * spread);
    sizeScale = aScale * (0.65 + age * 2.6);
    vAlpha = smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.55, 1.0, age));
  } else if (aKind < 2.5) {
    // Kind 2: Glowing hydrothermal embers & hot bubbles
    float age = fract(uTime * (0.24 + fract(aSeed * 5.1) * 0.18) + aSeed);
    float rise = age * 26.0;
    pos = aAnchor + vec3(
      sin(uTime * 1.8 + aSeed * 21.0) * (0.35 + age * 2.2),
      rise,
      cos(uTime * 1.6 + aSeed * 17.0) * (0.35 + age * 2.2)
    );
    vAlpha = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.65, 1.0, age));
  } else if (aKind < 3.5) {
    // Kind 3: Bioluminescent cyan/violet microbial spores drifting near warm vents
    pos = aAnchor + vec3(
      sin(uTime * 0.75 + aSeed * 17.0) * 1.65,
      sin(uTime * 0.9 + aSeed * 29.0) * 1.15,
      cos(uTime * 0.68 + aSeed * 13.0) * 1.65
    );
    vAlpha = 0.45 + 0.55 * sin(uTime * 2.2 + aSeed * 41.0);
  } else {
    // Kind 4: Ice-breach exploding bubble curtain
    float t = max(uBreachBurstAge, 0.0);
    float fade = (uBreachBurstAge >= 0.0 && t < 8.5) ? (1.0 - smoothstep(4.2, 8.5, t)) : 0.0;
    vec3 dir = aAnchor / max(length(aAnchor), 0.001);
    pos = dir * (2.5 + t * (4.2 + fract(aSeed * 9.7) * 5.0)) + vec3(0.0, t * t * 0.45 + 2.0, 0.0);
    vAlpha = fade;
  }

  if (vAlpha <= 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }

  if (uFlashlightOn > 0.5) {
    vec3 toP = pos - uFlashlightPos;
    float dSpot = length(toP);
    if (dSpot < 70.0) {
      vec3 fDir = uFlashlightDir / max(length(uFlashlightDir), 0.0001);
      float cosT = dot(toP / max(dSpot, 0.001), fDir);
      vSpotLit = smoothstep(0.80, 0.96, cosT) / (1.0 + 0.003 * dSpot * dSpot);
    }
  }

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float distAtten = clamp(150.0 / max(-mvPos.z, 1.5), 1.0, 22.0);
  gl_PointSize = clamp(sizeScale * distAtten * uPixelRatio, 1.0, 96.0);
}
