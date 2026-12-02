uniform vec3 uSunDir;
uniform float uDayFactor;
uniform float uSunsetFactor;
uniform float uNightFactor;
uniform float uTime;

varying vec3 vWorldDir;

const float PI = 3.14159265;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.13, 0.19, 0.27));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
    mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);
  float h = clamp(dir.y, -0.25, 1.0);
  float elevGrad = pow(1.0 - clamp(h, 0.0, 1.0), 1.55);
  float horizonBand = pow(1.0 - clamp(abs(h), 0.0, 1.0), 2.6);

  // Daytime rusty butterscotch dust sky (linear HDR space)
  vec3 dayZenith = vec3(0.32, 0.16, 0.10);
  vec3 dayHorizon = vec3(0.76, 0.44, 0.24);
  vec3 daySky = mix(dayZenith, dayHorizon, elevGrad);

  // Sunset / twilight sky: dusky charcoal-plum zenith & iron-terracotta horizon shifting icy steel-blue toward solar azimuth
  vec3 dirFlat = normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0, 0.0, 1e-4));
  vec3 sunFlat = normalize(vec3(sunDir.x, 0.0, sunDir.z) + vec3(0.0, 0.0, 1e-4));
  float azimuthAlign = pow(max(dot(dirFlat, sunFlat), 0.0), 2.2);

  vec3 sunsetZenith = vec3(0.065, 0.062, 0.105);
  vec3 sunsetFarHorizon = vec3(0.30, 0.15, 0.13);
  vec3 sunsetBlueHorizon = vec3(0.24, 0.40, 0.66);
  vec3 sunsetHorizon = mix(sunsetFarHorizon, sunsetBlueHorizon, azimuthAlign * 0.85);
  vec3 sunsetSky = mix(sunsetZenith, sunsetHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 1.65));

  // Cold thin Martian night sky
  vec3 nightZenith = vec3(0.008, 0.014, 0.032);
  vec3 nightHorizon = vec3(0.024, 0.030, 0.056);
  vec3 nightSky = mix(nightZenith, nightHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 1.9));

  vec3 col = daySky * uDayFactor + sunsetSky * uSunsetFactor + nightSky * uNightFactor;

  // Physically inspired Henyey-Greenstein forward Mie dust scattering & iconic Martian blue sunset aureole
  float sunDot = max(dot(dir, sunDir), 0.0);
  float sunVisible = smoothstep(-0.08, 0.025, sunDir.y);

  // Apparent Martian sun disk (~2/3 Earth apparent diameter -> crisp photographic disk)
  float sunDisk = smoothstep(0.99980, 0.99992, sunDot);
  float sunCorona = pow(sunDot, 160.0);

  // Daytime warm dusty scattering + crisp white-gold disk
  float mieDayBroad = hgPhase(sunDot, 0.56) * 0.24;
  vec3 daySolar =
    vec3(0.98, 0.78, 0.54) * mieDayBroad +
    vec3(1.0, 0.90, 0.76) * sunCorona * 0.45 +
    vec3(2.2, 1.95, 1.65) * sunDisk;

  // Sunset blue aureole: broad slate-blue + tight pale glacial cyan-white + HDR disk core (<0.92 aureole, ~2.6 disk)
  float mieBlueBroad = clamp(hgPhase(sunDot, 0.62) * 0.36, 0.0, 0.78);
  float mieBlueInner = clamp(hgPhase(sunDot, 0.88) * 0.065, 0.0, 0.82);
  vec3 blueSunsetHalo =
    vec3(0.30, 0.56, 0.94) * mieBlueBroad * (0.42 + 0.58 * horizonBand) +
    vec3(0.70, 0.89, 1.00) * mieBlueInner * (0.50 + 0.50 * horizonBand) +
    vec3(0.84, 0.94, 1.00) * sunCorona * 0.35 +
    vec3(2.25, 2.48, 2.70) * sunDisk;

  col += daySolar * uDayFactor * sunVisible;
  col += blueSunsetHalo * uSunsetFactor * sunVisible;

  // Subtle high-altitude Martian water-ice cirrus wisps
  if (dir.y > 0.02 && (uDayFactor + uSunsetFactor) > 0.05) {
    vec2 cloudUv = (dir.xz / max(0.14, dir.y + 0.06)) * vec2(1.4, 2.2);
    cloudUv += vec2(uTime * 0.004, uTime * 0.0018);
    float c1 = valueNoise2(cloudUv * 1.15);
    float c2 = valueNoise2(cloudUv * 2.75 + vec2(3.1, -1.7));
    float wisp = smoothstep(0.56, 0.86, c1 * 0.68 + c2 * 0.32);
    float bandFade = smoothstep(0.03, 0.22, dir.y) * smoothstep(0.78, 0.25, dir.y);
    float forwardLit = 0.35 + 0.65 * pow(sunDot, 2.5);
    vec3 cirrusCol = mix(vec3(0.85, 0.58, 0.42), vec3(0.64, 0.78, 0.96), uSunsetFactor);
    col += cirrusCol * wisp * bandFade * forwardLit * (0.11 * uDayFactor + 0.16 * uSunsetFactor);
  }

  // Crisp stars emerging in the thin Martian night/twilight sky
  float starFade = clamp(uNightFactor + uSunsetFactor * 0.35, 0.0, 1.0);
  if (starFade > 0.02 && dir.y > 0.04) {
    vec3 starCell = floor(dir * 220.0);
    float rnd = hash3(starCell);
    float star = smoothstep(0.992, 0.9996, rnd) * smoothstep(0.04, 0.45, dir.y);
    col += vec3(0.86, 0.92, 1.0) * star * starFade * 1.05;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
