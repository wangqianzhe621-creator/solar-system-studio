uniform sampler2D tDiffuse;
uniform float uActive;
uniform float uAspect;
uniform float uTime;
uniform float uVignette;
uniform float uAberration;
uniform float uUnderwaterTint;
uniform float uShockwaveProgress;
uniform float uShockwaveStrength;
uniform float uSpeedLines;
uniform float uHeatFlash;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 baseSample = texture2D(tDiffuse, vUv);
  if (uActive < 0.5) {
    gl_FragColor = baseSample;
    return;
  }

  vec2 centered = vUv - vec2(0.5);
  vec2 aspectVec = vec2(centered.x * uAspect, centered.y);
  float dist = length(aspectVec);
  vec2 dir = dist > 0.0005 ? aspectVec / dist : vec2(0.0, 1.0);
  vec2 uvDir = vec2(dir.x / max(uAspect, 0.1), dir.y);

  vec2 sampleUv = vUv;

  // Expanding underwater shockwave refraction ring (Stage 2 -> 3 breach climax)
  if (uShockwaveStrength > 0.001 && uShockwaveProgress > 0.001 && uShockwaveProgress < 1.0) {
    float waveRadius = uShockwaveProgress * 1.15;
    float ringDelta = dist - waveRadius;
    float band = exp(-ringDelta * ringDelta * 135.0);
    float fade = 1.0 - smoothstep(0.65, 1.0, uShockwaveProgress);
    sampleUv -= uvDir * band * uShockwaveStrength * fade * 0.042;
  }

  // Subtle radial chromatic dispersion toward peripheral optics
  float edgeAmount = smoothstep(0.18, 0.88, dist);
  vec2 dispOffset = uvDir * (uAberration * edgeAmount + uSpeedLines * edgeAmount * 0.0045);

  vec2 uvR = clamp(sampleUv + dispOffset, vec2(0.001), vec2(0.999));
  vec2 uvG = clamp(sampleUv, vec2(0.001), vec2(0.999));
  vec2 uvB = clamp(sampleUv - dispOffset, vec2(0.001), vec2(0.999));

  vec3 col = vec3(
    texture2D(tDiffuse, uvR).r,
    texture2D(tDiffuse, uvG).g,
    texture2D(tDiffuse, uvB).b
  );
  col = clamp(col, vec3(0.0), vec3(12.0));

  // Stage 2 vertical drilling radial speed lines
  if (uSpeedLines > 0.01 && dist > 0.001) {
    float angle = atan(aspectVec.y, aspectVec.x);
    float rayNoise = sin(angle * 46.0 + uTime * 3.0) * 0.5 + 0.5;
    float streakSeed = hash12(vec2(floor((angle + 3.14159) * 28.0), floor(uTime * 18.0)));
    float streak = pow(max(rayNoise, 0.0001), 4.0) * smoothstep(0.28, 0.84, dist) * (0.45 + 0.55 * streakSeed);
    col += vec3(0.35, 0.72, 1.0) * streak * uSpeedLines * 0.24;
  }

  // Deep-ocean peripheral color grading & subtle caustic absorption
  if (uUnderwaterTint > 0.001) {
    vec3 abyssEdge = vec3(0.008, 0.045, 0.11);
    col = mix(col, col * vec3(0.86, 0.98, 1.06) + abyssEdge * 0.3, edgeAmount * uUnderwaterTint * 0.32);
  }

  // Luminous ice-cyan burst at the exact ice-breach moment
  if (uHeatFlash > 0.001) {
    col += vec3(0.28, 0.75, 1.05) * uHeatFlash * 0.45;
  }

  // Soft submarine visor vignette
  float vig = 1.0 - smoothstep(0.36, 0.96, dist) * uVignette * 0.48;
  col *= clamp(vig, 0.38, 1.0);

  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(12.0)), 1.0);
}
