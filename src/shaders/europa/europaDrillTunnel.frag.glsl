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
  float ang = vUv.x * 6.2831853;
  vec2 cylP = vec2(cos(ang) * 2.2, sin(ang) * 2.2);
  float scroll = uTime * uSpeed * 3.8;

  // Deep glacial indigo-sapphire walls with multi-layer fractures
  float f1 = fbm(vec2(cylP.x * 2.3 + cylP.y * 1.1, vUv.y * 12.0 - scroll));
  float crackLine = max(1.0 - abs(sin((vUv.x * 9.0 + f1 * 2.9) * 3.14159)), 0.0);
  float crackA = pow(max(crackLine, 0.0001), 7.5);

  float f2 = fbm(vec2(cylP.y * 3.4 - cylP.x * 1.9, vUv.y * 19.0 - scroll * 1.45));
  float bubbles = smoothstep(0.68, 0.88, noise2(vec2(vUv.x * 46.0, vUv.y * 50.0 - scroll * 1.65)));

  vec3 deepGlacier = vec3(0.008, 0.045, 0.125);
  vec3 brightIce = vec3(0.09, 0.36, 0.64);
  vec3 wallCol = mix(deepGlacier, brightIce, f1 * 0.58 + crackA * 0.62);
  wallCol += vec3(0.04, 0.22, 0.42) * f2 * 0.55;
  wallCol += vec3(0.48, 0.82, 1.08) * bubbles * 0.48;

  // Focused thermal amber glow only along melt zone near Cryobot nose
  float noseDist = abs(vWorldPos.y + 3.2);
  float moltenGlow = exp(-noseDist * 0.24) * (1.0 - uBreachGlow * 0.72);
  wallCol += vec3(0.95, 0.32, 0.06) * moltenGlow * (0.35 + 0.55 * f1);

  // Abyssal cyan breach portal light from deep below
  float bottomFactor = smoothstep(-6.0, -34.0, vWorldPos.y);
  vec3 breachLight = vec3(0.18, 0.72, 1.15) * bottomFactor * (0.28 + uBreachGlow * 1.15);
  wallCol += breachLight;

  float topDark = smoothstep(24.0, 3.0, vWorldPos.y);
  wallCol *= 0.18 + 0.82 * topDark;

  gl_FragColor = vec4(clamp(wallCol, vec3(0.0), vec3(3.5)), 1.0);
}
