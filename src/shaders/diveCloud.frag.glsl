uniform float uTime;
uniform vec2 uWindOffset;
uniform float uNoiseScale;
uniform float uLayerSeed;
uniform float uIsWall;
uniform float uCloudOpacity;
uniform float uSunStrength;

uniform vec3 uCloudColorA;
uniform vec3 uCloudColorB;
uniform vec3 uFogColor;
uniform float uFogDensity;

uniform vec3 uHeadlightDir;
uniform float uHeadlightStrength;

uniform vec3 uLightningPos;
uniform float uLightningFlash;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash(i + vec3(0.0, 0.0, 0.0)), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 2.08 + vec3(0.31, -0.19, 0.27);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 sampleCoord;
  float mask = 1.0;

  if (uIsWall > 0.5) {
    float ang = atan(vLocalPos.x, vLocalPos.z);
    sampleCoord = vec3(
      cos(ang) * 2.4 + uWindOffset.x * 0.75,
      vWorldPos.y * 0.045 + uLayerSeed,
      sin(ang) * 2.4 + uWindOffset.y * 0.75
    );
    mask = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.74, vUv.y);
  } else {
    sampleCoord = vec3(
      vWorldPos.x * uNoiseScale + uWindOffset.x + uLayerSeed,
      uLayerSeed * 3.1 + uTime * 0.025,
      vWorldPos.z * uNoiseScale + uWindOffset.y - uLayerSeed
    );
    float radialDist = length(vWorldPos.xz);
    float radialFade = 1.0 - smoothstep(42.0, 82.0, radialDist);
    // Softly fade out cloud deck right around camera elevation y=0 to avoid popping
    float cameraProxFade = smoothstep(1.0, 6.2, abs(vWorldPos.y));
    mask = radialFade * cameraProxFade;
  }

  if (mask < 0.01) discard;

  float n1 = fbm(sampleCoord);
  float n2 = fbm(sampleCoord * 2.1 + vec3(n1 * 1.4, 0.0, -n1 * 1.1));
  float density = smoothstep(0.34, 0.78, n1 * 0.65 + n2 * 0.35);
  float alpha = density * mask * uCloudOpacity;
  if (alpha < 0.015) discard;

  vec3 col = mix(uCloudColorB, uCloudColorA, clamp(n2 * 0.85 + 0.15, 0.0, 1.0));

  // Soft sunlit tops in upper layers
  col *= (0.48 + 0.58 * uSunStrength + n1 * 0.22);

  // Probe searchlight spotlight cone illuminating dark abyssal clouds
  vec3 toFrag = vWorldPos - cameraPosition;
  float dist = length(toFrag);
  if (uHeadlightStrength > 0.01 && dist > 0.2) {
    vec3 fragDir = toFrag / dist;
    float cone = smoothstep(0.72, 0.96, dot(fragDir, normalize(uHeadlightDir)));
    float atten = 1.0 / (1.0 + dist * dist * 0.0022);
    col += vec3(0.86, 0.94, 1.0) * cone * atten * uHeadlightStrength * (1.25 + n2 * 0.5);
  }

  // Mega-lightning scatter from nearest storm flash
  if (uLightningFlash > 0.005) {
    float lDist = length(vWorldPos - uLightningPos);
    float lGlow = exp(-lDist * 0.021) * uLightningFlash;
    col += vec3(0.74, 0.86, 1.0) * lGlow * (1.5 + n2 * 0.9);
  }

  // Exponential atmospheric depth fog
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
