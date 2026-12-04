uniform float uTime;
uniform float uSpeed;
uniform float uBreachGlow;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.07;
    a *= 0.5;
  }
  return v;
}

void main() {
  // Seamless cylindrical angle tiling + rapid upward scroll (diving downwards)
  float ang = vUv.x * 6.2831853;
  vec2 cylP = vec2(cos(ang) * 2.2, sin(ang) * 2.2);
  float scroll = uTime * uSpeed * 3.8;

  // Parallax Layer A (near translucent wall + fractures)
  float f1 = fbm(vec2(cylP.x * 2.1 + cylP.y * 1.1, vUv.y * 11.0 - scroll));
  float crackLine = max(1.0 - abs(sin((vUv.x * 8.0 + f1 * 2.8) * 3.14159)), 0.0);
  float crackA = pow(max(crackLine, 0.0001), 6.0);

  // Parallax Layer B (deeper glacial bubbles & sapphire veining)
  float f2 = fbm(vec2(cylP.y * 3.2 - cylP.x * 1.8, vUv.y * 18.0 - scroll * 1.42));
  float bubbles = smoothstep(0.68, 0.88, noise2(vec2(vUv.x * 42.0, vUv.y * 46.0 - scroll * 1.6)));

  vec3 deepGlacier = vec3(0.015, 0.085, 0.21);
  vec3 brightIce = vec3(0.14, 0.48, 0.78);
  vec3 wallCol = mix(deepGlacier, brightIce, f1 * 0.6 + crackA * 0.55);
  wallCol += vec3(0.08, 0.28, 0.48) * f2 * 0.55;
  wallCol += vec3(0.55, 0.86, 1.08) * bubbles * 0.52;

  // Cryobot molten orange core illuminating melt rim ahead/below
  float noseDist = abs(vWorldPos.y + 4.5);
  float moltenGlow = exp(-noseDist * 0.16) * (1.0 - uBreachGlow * 0.65);
  wallCol += vec3(1.15, 0.36, 0.08) * moltenGlow * (0.42 + 0.58 * f1);

  // Lower breach portal light bursting bright cyan from underneath as we near breakthrough
  float bottomFactor = smoothstep(-4.0, -34.0, vWorldPos.y);
  vec3 breachLight = vec3(0.32, 0.92, 1.35) * bottomFactor * (0.3 + uBreachGlow * 1.2);
  wallCol += breachLight;

  // Top shaft fades cleanly into darkness
  float topDark = smoothstep(24.0, 4.0, vWorldPos.y);
  wallCol *= 0.22 + 0.78 * topDark;

  gl_FragColor = vec4(clamp(wallCol, vec3(0.0), vec3(4.5)), 1.0);
}
