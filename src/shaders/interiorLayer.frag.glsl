uniform int uClipMode;
uniform float uCutAngle;
uniform int uStyle;
uniform float uInnerRadius;
uniform float uOuterRadius;
uniform float uUseSurfaceMap;
uniform sampler2D uSurfaceMap;
uniform vec3 uColorInner;
uniform vec3 uColorOuter;
uniform float uEmissiveStrength;
uniform float uHighlight;
uniform float uTime;

varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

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
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.06 + vec3(0.31, -0.27, 0.19);
    a *= 0.5;
  }
  return v;
}

void main() {
  if (uClipMode == 1) {
    float az = atan(vLocalPos.x, vLocalPos.z);
    if (uCutAngle > 0.002 && vLocalPos.y > 0.0 && az > 0.0 && az < uCutAngle) {
      discard;
    }
  } else if (uClipMode == 2) {
    float az = atan(vLocalPos.x, vLocalPos.z);
    if (uCutAngle <= 0.002 || az < -0.001 || az > uCutAngle + 0.001) {
      discard;
    }
  }

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);

  float r = length(vLocalPos);
  float span = max(uOuterRadius - uInnerRadius, 0.001);
  float radialT = clamp((r - uInnerRadius) / span, 0.0, 1.0);

  vec3 baseColor = mix(uColorInner, uColorOuter, radialT);
  float specPower = 24.0;
  float specStrength = 0.12;
  float emissiveBoost = uEmissiveStrength;

  if (uUseSurfaceMap > 0.5) {
    vec3 mapCol = texture2D(uSurfaceMap, vUv).rgb;
    baseColor = mapCol;
    if (uStyle == 0 && uEmissiveStrength > 0.5) {
      specStrength = 0.04;
    } else {
      specStrength = 0.22;
      specPower = 32.0;
    }
  } else if (uStyle == 1) {
    // Mantle convection plumes
    vec3 p = vLocalPos * 1.45 + vec3(0.0, -uTime * 0.06, 0.0);
    float plumes = fbm(p + fbm(p * 1.8) * 0.8);
    float veins = smoothstep(0.38, 0.72, plumes);
    baseColor = mix(uColorOuter, uColorInner, veins * 0.85 + (1.0 - radialT) * 0.28);
    specStrength = 0.10;
  } else if (uStyle == 2) {
    // Molten incandescent fluid core
    vec3 p = vLocalPos * 1.9 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.07);
    float n = fbm(p);
    float hotVeins = pow(1.0 - abs(n * 2.0 - 1.0), 1.8);
    baseColor = mix(uColorOuter, uColorInner, clamp(hotVeins * 0.8 + (1.0 - radialT) * 0.3, 0.0, 1.0));
    emissiveBoost += hotVeins * 0.45;
    specStrength = 0.28;
    specPower = 40.0;
  } else if (uStyle == 3) {
    // Liquid metallic hydrogen sheen & dynamo bands
    vec3 p = vec3(vLocalPos.x * 1.4, vLocalPos.y * 2.6, vLocalPos.z * 1.4) + vec3(uTime * 0.04, 0.0, -uTime * 0.03);
    float shimmer = fbm(p * 1.6);
    float bands = sin(r * 7.5 + shimmer * 3.8) * 0.5 + 0.5;
    baseColor = mix(uColorOuter, uColorInner, bands * 0.65 + shimmer * 0.35);
    specStrength = 0.82;
    specPower = 68.0;
  } else if (uStyle == 4) {
    // Stratified supercritical gas / liquid hydrogen
    float strata = sin(r * 9.0 + fbm(vLocalPos * 1.5) * 2.2) * 0.5 + 0.5;
    baseColor = mix(uColorOuter, uColorInner, strata * 0.55 + (1.0 - radialT) * 0.35);
    specStrength = 0.16;
  } else if (uStyle == 5) {
    // Solar radiative / fusion plasma
    vec3 p = vLocalPos * 2.1 + vec3(uTime * 0.10, -uTime * 0.08, uTime * 0.06);
    float n = fbm(p);
    float ray = 0.5 + 0.5 * sin(atan(vLocalPos.x, vLocalPos.z) * 14.0 + n * 4.0);
    baseColor = mix(uColorOuter, uColorInner, clamp(n * 0.65 + ray * 0.35, 0.0, 1.0));
    emissiveBoost += n * 0.4;
    specStrength = 0.08;
  } else {
    // Rocky crust edge grain on cutaway walls
    float grain = fbm(vLocalPos * 3.2);
    baseColor = mix(uColorOuter * 0.8, uColorInner, grain * 0.6);
    specStrength = 0.14;
  }

  // Crisp subtle boundary ring along cutaway cross-section seams
  if (uUseSurfaceMap < 0.5 && uInnerRadius > 0.01) {
    float edgeMask = smoothstep(0.0, 0.07, radialT) * smoothstep(1.0, 0.93, radialT);
    baseColor *= mix(0.76, 1.04, edgeMask);
  }

  // Studio 3-point lighting (Key, Cool Fill, Rim)
  vec3 keyDir = normalize(vec3(0.62, 0.58, 0.54));
  vec3 fillDir = normalize(vec3(-0.72, 0.25, 0.50));
  vec3 rimDir = normalize(vec3(-0.35, 0.52, -0.78));

  float diffKey = max(dot(N, keyDir), 0.0);
  float diffFill = max(dot(N, fillDir), 0.0);
  float diffRim = max(dot(N, rimDir), 0.0);

  vec3 H = normalize(keyDir + V);
  float spec = pow(max(dot(N, H), 0.0), specPower) * specStrength;

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  vec3 lit =
    baseColor * (0.20 + diffKey * 0.92 + diffFill * 0.32 + diffRim * 0.22) +
    vec3(1.0, 0.97, 0.92) * spec +
    vec3(0.45, 0.68, 1.0) * fresnel * 0.14;

  // Emissive internal thermal/solar glow
  vec3 finalCol = mix(lit, baseColor * (1.0 + emissiveBoost), clamp(emissiveBoost * 0.55, 0.0, 0.85));
  finalCol += baseColor * emissiveBoost * 0.28;

  // Interactive hover/select glow rim
  if (uHighlight > 0.01) {
    vec3 highlightTint = vec3(0.35, 0.82, 1.0);
    finalCol += highlightTint * (0.14 + fresnel * 0.68) * uHighlight;
    finalCol *= (1.0 + 0.12 * uHighlight);
  }

  gl_FragColor = vec4(finalCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
