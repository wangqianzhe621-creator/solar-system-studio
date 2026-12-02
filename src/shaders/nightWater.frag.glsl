uniform float uTime;
uniform sampler2D uReflectionMap;
uniform float uHasReflection;
uniform vec3 uBodyDir;
uniform vec3 uBodyTint;
uniform float uReflectionStrength;
uniform float uReflectionSpread;

varying vec3 vWorldPos;
varying vec4 vReflClip;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// 7-octave rotated multi-directional swells & FBM ocean chop (zero grid artifacts)
float seaHeight(vec2 pos, float t) {
  float h = 0.0;
  // 3 long directional Gerstner-like swells at irrational azimuths
  float p1 = dot(pos, vec2(0.14, 0.23)) + t * 1.15;
  h += sin(p1 + sin(p1 * 0.5) * 0.4) * 0.42;

  float p2 = dot(pos, vec2(-0.27, 0.19)) - t * 1.48;
  h += sin(p2 + cos(p2 * 0.5) * 0.35) * 0.28;

  float p3 = dot(pos, vec2(0.08, -0.44)) + t * 1.92;
  h += sin(p3) * 0.18;

  // 4 octaves rotated domain-warped FBM wind chop
  vec2 q = pos * 0.16;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float amp = 0.34;
  for (int i = 0; i < 4; i++) {
    vec2 flow = vec2(t * (0.28 + float(i) * 0.14), -t * (0.19 + float(i) * 0.11));
    h += (noise2(q + flow) - 0.5) * amp;
    q = rot * q * 2.13 + vec2(4.3, -2.7);
    amp *= 0.52;
  }
  return h;
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(0.0001, dist);

  // Finite-difference wave normal attenuated gradually toward horizon to prevent sub-pixel aliasing
  float distAtten = 1.0 / (1.0 + dist * 0.0045);
  float eps = mix(0.28, 1.6, clamp(dist / 600.0, 0.0, 1.0));
  float hC = seaHeight(vWorldPos.xz, uTime);
  float hX = seaHeight(vWorldPos.xz + vec2(eps, 0.0), uTime);
  float hZ = seaHeight(vWorldPos.xz + vec2(0.0, eps), uTime);

  float chopSlope = 0.36 * distAtten;
  vec3 N = normalize(vec3((hC - hX) / eps * chopSlope, 1.0, (hC - hZ) / eps * chopSlope));

  // Schlick Fresnel (water F0 = 0.02)
  float cosTheta = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);

  // Sample real-time Planar Reflection FBO distorted by physical ocean wave slopes
  vec3 reflSample = vec3(0.012, 0.026, 0.056);
  if (uHasReflection > 0.5 && vReflClip.w > 0.001) {
    vec2 baseUv = (vReflClip.xy / vReflClip.w) * 0.5 + 0.5;
    vec2 distort = vec2(N.x * 0.24, N.z * 0.14 + N.x * 0.05) * (0.45 + 0.55 * distAtten);
    vec2 reflUv = clamp(baseUv + distort, vec2(0.004), vec2(0.996));
    reflSample = texture2D(uReflectionMap, reflUv).rgb;
  }

  vec3 abyssWater = vec3(0.002, 0.006, 0.015);
  vec3 col = mix(abyssWater, reflSample, clamp(0.14 + fresnel * 0.84, 0.0, 1.0));

  // Crisp wave-crest planet-shine glints along broken swells
  vec3 R = reflect(-V, N);
  R.y = max(0.004, R.y);
  vec3 bDir = normalize(uBodyDir);
  if (bDir.y > -0.06) {
    vec3 targetDir = normalize(vec3(bDir.x, max(0.045, bDir.y), bDir.z));
    float specAlign = max(dot(R, targetDir), 0.0);
    float specPower = mix(360.0, 48.0, clamp(uReflectionSpread, 0.0, 1.0));
    float crestGlint = pow(specAlign, specPower) * 1.10;
    float softGlitter = pow(specAlign, specPower * 0.28) * 0.14;
    col += uBodyTint * (softGlitter + crestGlint) * uReflectionStrength;
  }

  // Subtle shoreline sea-foam shimmer near cliff headlands
  float absX = abs(vWorldPos.x);
  float headlandContour = smoothstep(52.0, 115.0, absX) * smoothstep(-25.0, -110.0, vWorldPos.z);
  float shoreBand = smoothstep(0.15, 0.72, headlandContour) * (1.0 - smoothstep(0.72, 0.96, headlandContour));
  float foamNoise = noise2(vWorldPos.xz * 0.35 + vec2(uTime * 0.2, -uTime * 0.15));
  col += vec3(0.06, 0.10, 0.15) * shoreBand * smoothstep(0.45, 0.85, foamNoise) * (0.35 + 0.65 * uReflectionStrength);

  // Seamless fade into coastal atmospheric horizon mist
  float farFade = smoothstep(420.0, 1380.0, dist);
  vec3 horizonMist = vec3(0.024, 0.052, 0.106) + uBodyTint * uReflectionStrength * 0.035;
  col = mix(col, horizonMist, farFade);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
