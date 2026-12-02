uniform vec3 uSunDir;
uniform float uDayFactor;
uniform float uSunsetFactor;
uniform float uNightFactor;

varying vec3 vWorldDir;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.13, 0.19, 0.27));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);
  float h = clamp(dir.y, -0.25, 1.0);
  float horizonMask = pow(1.0 - clamp(abs(h), 0.0, 1.0), 2.4);

  // Daytime rusty butterscotch dust sky
  vec3 dayZenith = vec3(0.46, 0.25, 0.16);
  vec3 dayHorizon = vec3(0.84, 0.56, 0.36);
  vec3 daySky = mix(dayZenith, dayHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 1.45));

  // Sunset / sunrise dusty plum-terracotta base sky
  vec3 sunsetZenith = vec3(0.11, 0.09, 0.14);
  vec3 sunsetHorizon = vec3(0.38, 0.22, 0.19);
  vec3 sunsetSky = mix(sunsetZenith, sunsetHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 1.6));

  // Cold deep Martian night sky
  vec3 nightZenith = vec3(0.012, 0.020, 0.045);
  vec3 nightHorizon = vec3(0.035, 0.042, 0.075);
  vec3 nightSky = mix(nightZenith, nightHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 1.9));

  vec3 col = daySky * uDayFactor + sunsetSky * uSunsetFactor + nightSky * uNightFactor;

  // Martian dust forward Mie scattering: iconic slate-blue / ice-blue sunset aureole!
  float sunDot = max(dot(dir, sunDir), 0.0);
  vec3 daySunGlow = vec3(1.0, 0.86, 0.68) * (pow(sunDot, 10.0) * 0.22 + pow(sunDot, 220.0) * 1.4);
  vec3 blueSunsetHalo =
    vec3(0.34, 0.58, 0.90) * pow(sunDot, 4.5) * 0.92 +
    vec3(0.68, 0.88, 1.00) * pow(sunDot, 28.0) * 0.85 +
    vec3(0.92, 0.97, 1.00) * pow(sunDot, 260.0) * 1.35;

  float sunAboveHorizon = smoothstep(-0.12, 0.04, sunDir.y);
  col += daySunGlow * uDayFactor * sunAboveHorizon;
  col += blueSunsetHalo * uSunsetFactor * (0.35 + 0.65 * horizonMask) * sunAboveHorizon;

  // Crisp stars emerging in the thin Martian night/twilight sky
  float starFade = clamp(uNightFactor + uSunsetFactor * 0.38, 0.0, 1.0);
  if (starFade > 0.02 && dir.y > 0.04) {
    vec3 starCell = floor(dir * 210.0);
    float rnd = hash3(starCell);
    float star = smoothstep(0.992, 0.9996, rnd) * smoothstep(0.04, 0.45, dir.y);
    col += vec3(0.86, 0.92, 1.0) * star * starFade * 1.1;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
